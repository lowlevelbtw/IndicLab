import fs from 'node:fs';
import os from 'node:os';
import { createRequire } from 'node:module';
import {
  EXIT_CODES, IndicLabError, TOOL_VERSION, type ExitCode,
} from '../core/index.js';
import { FONT_ASSETS, selectLabCases, startBrowserLab, verifyBrowserAssets, type BrowserLabOptions, type LabCase } from './server.js';
export {startBrowserLab, type BrowserLabOptions, type BrowserLabSession} from './server.js';

export type BrowserEngine = 'chromium' | 'firefox' | 'webkit';
const PLAYWRIGHT_VERSION='1.62.1';
const ENGINE_NAMES: readonly BrowserEngine[] = ['chromium', 'firefox', 'webkit'];
const VIEWPORT = {width: 900, height: 700};
const DEVICE_SCALE_FACTOR = 1;
const ENGINE_DEADLINE_MS = 60_000;
const CLEANUP_WAIT_MS = 3000;
const CASE_MAX_BYTES = 64 * 1024;
const ENGINE_MAX_BYTES = 4 * 1024 * 1024;

export interface BrowserObservation {
  readonly id: string;
  readonly category: LabCase['category'];
  readonly caseDigest: string;
  readonly status: 'observation' | 'error';
  readonly diagnostic?: unknown;
  readonly message?: string;
}
export interface BrowserEngineReport {
  readonly engine: BrowserEngine;
  readonly status: 'observation' | 'unavailable' | 'error';
  readonly version: string | null;
  readonly observations: readonly BrowserObservation[];
  readonly message?: string;
}
export interface BrowserLabReport {
  readonly reportVersion: 1;
  readonly kind: 'browser-lab';
  readonly toolVersion: string;
  readonly corpusDigest: string;
  readonly profile: string;
  readonly engineViewport: typeof VIEWPORT;
  readonly deviceScaleFactor: number;
  readonly platform: string;
  readonly osRelease: string;
  readonly architecture: string;
  readonly nodeVersion: string;
  readonly fonts: typeof FONT_ASSETS;
  readonly selectedCases: number;
  readonly playwrightVersion: string|null;
  readonly expectedPlaywrightVersion: string;
  readonly engines: readonly BrowserEngineReport[];
  readonly physicalImeVerified: false;
  readonly disclaimer: string;
  readonly exitCode: ExitCode;
}

// Structural types for this optional trusted library. No core dependency,
// executable path, remote module specifier or arbitrary browser flag from data.
interface Route {
  request(): {url(): string};
  abort(): Promise<void>;
  continue(): Promise<void>;
}
interface Page {
  keyboard: {press(key: string): Promise<void>; insertText(text: string): Promise<void>};
  goto(url: string, options: {waitUntil: 'load'; timeout: number}): Promise<unknown>;
  waitForFunction(fn: () => boolean, arg: undefined, options: {timeout: number}): Promise<unknown>;
  evaluate<T>(fn: (arg: {method: string; args: unknown[]}) => T, arg: {method: string; args: unknown[]}): Promise<Awaited<T>>;
}
interface Context {
  route(pattern: string, handler: (route: Route) => Promise<void>): Promise<void>;
  newPage(): Promise<Page>;
  setDefaultTimeout(timeout: number): void;
  close(): Promise<void>;
}
interface Browser {
  newContext(options: {viewport: typeof VIEWPORT; deviceScaleFactor: number; serviceWorkers: 'block'; acceptDownloads: false}): Promise<Context>;
  version(): string;
  close(): Promise<void>;
}
interface BrowserType {
  executablePath(): string;
  launch(options: {headless: true; timeout: number}): Promise<Browser>;
}
type Playwright = Record<BrowserEngine, BrowserType>;

function clientCall(page: Page, method: string, ...args: unknown[]): Promise<unknown> {
  return page.evaluate(({method,args})=>{
    const api = (globalThis as unknown as {indicLab: Record<string, (...a: unknown[])=>unknown>}).indicLab;
    return api[method]!(...args);
  }, {method,args});
}
function messageFor(error: unknown): string {
  if (error instanceof IndicLabError) return error.message;
  return 'Browser diagnostic could not complete; no assertion or physical IME evidence.';
}
function caseEntry(fixture: LabCase, diagnostic: unknown): BrowserObservation {
  const entry: BrowserObservation = {id:fixture.id,category:fixture.category,caseDigest:fixture.caseDigest,status:'observation',diagnostic};
  if (Buffer.byteLength(JSON.stringify(entry),'utf8') > CASE_MAX_BYTES) {
    return {...entry, status:'error', diagnostic:undefined, message:'Browser observation exceeded the per-case output limit.'};
  }
  return entry;
}

async function probe(page: Page, fixture: LabCase): Promise<BrowserObservation> {
  try {
    await clientCall(page, 'setFixture', fixture.id);
    if (fixture.category === 'editing') {
      const targets = [];
      for (const target of ['input','textarea','editable']) {
        const steps = [{action:'initial', state:await clientCall(page,'prepare', target,'playwright-keyboard-actions')}];
        for (const action of ['ArrowLeft','Shift+ArrowLeft','ArrowRight','Backspace','Delete']) {
          await page.keyboard.press(action);
          steps.push({action,state:await clientCall(page,'capture',target)});
        }
        targets.push({target,steps,trace:await clientCall(page,'trace',target)});
      }
      return caseEntry(fixture,{source:'playwright-keyboard-actions',physicalImeVerified:false,targets,
        limitation:'Platform-specific selection and deletion observations; not a universal grapheme-deletion assertion.'});
    }
    if (fixture.category === 'input') {
      const synthetic=await clientCall(page,'synthetic','input');
      const targets=[];
      const text=await clientCall(page,'fixtureText');
      if (typeof text !== 'string') throw new Error('Fixture unavailable');
      for(const target of ['input','textarea','editable']) {
        const before=await clientCall(page,'prepare',target,'playwright-keyboard-insertion',true);
        await page.keyboard.insertText(text);
        targets.push({target,before,trace:await clientCall(page,'trace',target)});
      }
      return caseEntry(fixture,{synthetic,keyboardInsertion:targets,physicalImeVerified:false,
        physicalImeStatus:'manual-review-required',limitation:'Synthetic composition and Playwright insertText are distinct; neither proves physical IME behavior.'});
    }
    return caseEntry(fixture,await clientCall(page,'layout'));
  } catch(error) {
    return {id:fixture.id,category:fixture.category,caseDigest:fixture.caseDigest,status:'error',message:messageFor(error)};
  }
}

async function closeBounded(resource: {close(): Promise<void>}): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout=new Promise<boolean>(resolve=>{timer=setTimeout(()=>resolve(false),CLEANUP_WAIT_MS);});
    return await Promise.race([resource.close().then(()=>true,()=>false),timeout]);
  } catch { return false; }
  finally { if(timer) clearTimeout(timer); }
}

async function observeEngine(engine: BrowserEngine, playwright: Playwright, origin: string,
  fixtures: readonly LabCase[], signal?: AbortSignal): Promise<BrowserEngineReport> {
  const base = {engine,version:null,observations:[] as BrowserObservation[]};
  const browserType = playwright[engine];
  if (!browserType || typeof browserType.executablePath !== 'function' || typeof browserType.launch !== 'function') {
    return {...base,status:'unavailable',message:'Pinned optional browser type unavailable.'};
  }
  try {
    if (!fs.existsSync(browserType.executablePath())) {
      return {...base,status:'unavailable',message:'Pinned Playwright browser executable is not installed; no browser observation.'};
    }
  } catch {
    return {...base,status:'error',message:'Unable to determine installed browser executable.'};
  }
  let browser: Browser | undefined;
  let context: Context | undefined;
  let version: string | null = null;
  let stopped=false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const observations: BrowserObservation[]=[];
  let bytes=0;
  const run=async (): Promise<BrowserEngineReport>=>{
    browser=await browserType.launch({headless:true,timeout:8000});
    if(stopped) {await browser.close(); throw new Error('Browser operation stopped.');}
    version=browser.version();
    context=await browser.newContext({viewport:VIEWPORT,deviceScaleFactor:DEVICE_SCALE_FACTOR,serviceWorkers:'block',acceptDownloads:false});
    context.setDefaultTimeout(5000);
    await context.route('**/*',async route=>{
      let allowed=false;
      try { allowed=new URL(route.request().url()).origin===new URL(origin).origin; } catch { /* blocked */ }
      if(allowed) await route.continue(); else await route.abort();
    });
    const page=await context.newPage();
    await page.goto(origin,{waitUntil:'load',timeout:5000});
    await page.waitForFunction(()=>Boolean((globalThis as unknown as {indicLab?:unknown}).indicLab),undefined,{timeout:5000});
    for(const fixture of fixtures) {
      if(stopped || signal?.aborted) break;
      const result=await probe(page,fixture);
      const len=Buffer.byteLength(JSON.stringify(result),'utf8');
      if(bytes+len>ENGINE_MAX_BYTES) return {engine,version,status:'error',observations,message:'Browser diagnostic output budget exceeded; partial observations.'};
      bytes+=len;
      observations.push(result);
    }
    const incomplete=observations.length!==fixtures.length || observations.some(x=>x.status==='error');
    return {engine,version,status:incomplete?'error':'observation',observations,
      ...(incomplete?{message:'One or more diagnostics were incomplete; no conformance conclusion.'}:{})};
  };
  const deadline=new Promise<BrowserEngineReport>(resolve=>{
    timer=setTimeout(()=>{stopped=true;resolve({engine,version,status:'error',observations:[...observations],message:'Browser diagnostic deadline exceeded.'});},ENGINE_DEADLINE_MS);
  });
  let onAbort: (()=>void) | undefined;
  const aborted=new Promise<BrowserEngineReport>(resolve=>{
    onAbort=()=>{stopped=true;resolve({engine,version,status:'error',observations:[...observations],message:'Browser diagnostic interrupted.'});};
    signal?.addEventListener('abort',onAbort,{once:true});
    if(signal?.aborted) onAbort();
  });
  try { return await Promise.race([run(),deadline,aborted]); }
  catch(error) { return {engine,version,status:'error',observations:[...observations],message:messageFor(error)}; }
  finally {
    stopped=true;
    if(timer) clearTimeout(timer);
    if(onAbort) signal?.removeEventListener('abort',onAbort);
    // Bound cleanup waits separately from diagnostics. The external browser
    // process itself may fail to terminate; do not claim successful cleanup.
    const contextClosed=context ? await closeBounded(context) : true;
    const browserClosed=browser ? await closeBounded(browser) : true;
    if(!contextClosed || !browserClosed) {
      return {engine,version,status:'error',observations:[...observations],
        message:'Browser cleanup failed or exceeded its deadline. External process termination is unverified.'};
    }
  }
}

export async function runBrowserLab(options: BrowserLabOptions & {readonly engines: readonly BrowserEngine[]}): Promise<BrowserLabReport> {
  const fixtures=selectLabCases(options);
  if(!Array.isArray(options.engines)||options.engines.length<1||options.engines.length>3||
    new Set(options.engines).size!==options.engines.length||
    options.engines.some(e=>!ENGINE_NAMES.includes(e))) {
    throw new IndicLabError('BROWSER_LAB_INVALID','Select one or more distinct supported browser engines.',EXIT_CODES.ERROR);
  }
  const engines: BrowserEngineReport[]=[];
  let playwrightVersion: string|null=null;
  const report=():BrowserLabReport=>({
    reportVersion:1,kind:'browser-lab',toolVersion:TOOL_VERSION,corpusDigest:options.corpusDigest,profile:options.profile,
    engineViewport:VIEWPORT,deviceScaleFactor:DEVICE_SCALE_FACTOR,platform:os.platform(),osRelease:os.release(),
    architecture:os.arch(),nodeVersion:process.version,fonts:FONT_ASSETS,selectedCases:fixtures.length,engines,
    playwrightVersion,expectedPlaywrightVersion:PLAYWRIGHT_VERSION,
    physicalImeVerified:false,
    disclaimer:'Candidate-only diagnostics. No required assertions, physical IME, linguistic visual review, per-glyph fallback or conformance claim.',
    exitCode:options.signal?.aborted?EXIT_CODES.INTERRUPTED:engines.length===options.engines.length&&engines.every(e=>e.status==='observation')?EXIT_CODES.PASS:EXIT_CODES.ERROR,
  });
  if(options.signal?.aborted) return report();
  verifyBrowserAssets(options);
  let playwright: Playwright;
  try {
    const require=createRequire(import.meta.url);
    const installed=require('playwright/package.json') as {version?:unknown};
    playwrightVersion=typeof installed.version==='string'?installed.version:null;
    if(playwrightVersion!==PLAYWRIGHT_VERSION) {
      for(const engine of options.engines) engines.push({engine,status:'unavailable',version:null,observations:[],
        message:'Installed Playwright version does not match the pinned optional diagnostic version.'});
      return report();
    }
    playwright=require('playwright') as Playwright;
  } catch {
    for(const engine of options.engines) engines.push({engine,status:'unavailable',version:null,observations:[],
      message:'Optional pinned Playwright package is unavailable; install it explicitly to enable engine diagnostics.'});
    return report();
  }
  // Abort before binding returns the interrupted report, not a success.
  if(options.signal?.aborted) return report();
  const session=await startBrowserLab(options);
  try {
    for(const engine of options.engines) {
      if(options.signal?.aborted) break;
      engines.push(await observeEngine(engine,playwright,session.url,fixtures,options.signal));
    }
  } finally { await session.close(); }
  return report();
}
