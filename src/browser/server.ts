import { createServer, type Server } from 'node:http';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import {
  computeCaseDigest, DEFAULT_SECURITY_LIMITS, EXIT_CODES, IndicLabError,
  OBSERVATION_CATEGORIES, readRegularFileBounded, sortCasesDeterministically, validateCaseEntry,
  type ObservationCase, type SupportedProfile, type ValidationIssue,
} from '../core/index.js';

export interface BrowserLabOptions {
  readonly packageRoot: string;
  readonly cases: readonly ObservationCase[];
  readonly corpusDigest: string;
  readonly profile: SupportedProfile;
  readonly signal?: AbortSignal;
}

export interface LabCase {
  readonly id: string;
  readonly category: ObservationCase['category'];
  readonly scalars: readonly string[];
  readonly purpose: string;
  readonly caseDigest: string;
}

export const FONT_ASSETS = Object.freeze([
  Object.freeze({file: 'NotoSansDevanagari-Regular.ttf', family: 'IndicLab Sans Devanagari', version: '2.001', devanagariMainBlockCmapCount: 128, sha256: '79a470365ccb210fa3c7d8d8ff2e005ef9d983cfd067f735a0caf7e15070ca9f'}),
  Object.freeze({file: 'NotoSerifDevanagari-Regular.ttf', family: 'IndicLab Serif Devanagari', version: '2.001', devanagariMainBlockCmapCount: 128, sha256: '662c3cd6e17dd0561f53fe28ce6c32d7d64e650119f4bb0428fc50206bbc46fe'}),
  Object.freeze({file: 'NotoSans-Regular.ttf', family: 'IndicLab Main Block Control', version: '2.004', devanagariMainBlockCmapCount: 0, sha256: '89c3c497f618fdaa0b2d1e98fef93582f28c71debd2c4a8cdf41f190ced2909d'}),
  Object.freeze({file: 'IndicLabLatinControl-Regular.ttf', family: 'IndicLab Latin Control', version: '1.000', devanagariMainBlockCmapCount: 0, sha256: '1c4a79b9a1e8619ca040ed552e3c14af533a6a851dca721e3956c24a4b5b78fd'}),
] as const);

export const LAB_MAX_CASES = 128;
export const LAB_MAX_SCALARS = 256;
export const LAB_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'";

export interface BrowserLabSession {
  readonly url: string;
  close(): Promise<void>;
}

interface Asset { readonly bytes: Buffer; readonly contentType: string }

function invalid(message: string): never {
  throw new IndicLabError('BROWSER_LAB_INVALID', message, EXIT_CODES.ERROR);
}

export function selectLabCases(options: BrowserLabOptions): readonly LabCase[] {
  if (options.profile !== 'hi-Deva' || !/^[a-f0-9]{64}$/.test(options.corpusDigest)) {
    invalid('Browser Lab requires a supported candidate corpus profile and SHA-256 digest.');
  }
  if (!Array.isArray(options.cases) || options.cases.length === 0 || options.cases.length > LAB_MAX_CASES) {
    invalid('Browser Lab requires 1–128 supported observation cases.');
  }
  const seen = new Set<string>();
  const errors: ValidationIssue[] = [];
  const limits = {...DEFAULT_SECURITY_LIMITS, maxScalarsPerCase: LAB_MAX_SCALARS};
  for (const [i, fixture] of options.cases.entries()) {
    validateCaseEntry(fixture, `cases[${i}]`, seen, limits, errors);
    if (errors.length !== 0 || !OBSERVATION_CATEGORIES.has(fixture.category) ||
        fixture.oracle !== 'observation' || fixture.review !== 'candidate') {
      invalid('Browser Lab accepts only validated candidate observation fixtures.');
    }
  }
  return sortCasesDeterministically(options.cases).map(c => ({
    id: c.id, category: c.category, scalars: [...c.scalars], purpose: c.purpose,
    caseDigest: computeCaseDigest(c),
  }));
}

function makeAssets(options: BrowserLabOptions): Map<string, Asset> {
  const cases = selectLabCases(options);
  const assets = new Map<string, Asset>();
  const read = (file: string, maxBytes: number) => readRegularFileBounded(file, {
    baseDir: options.packageRoot, maxBytes, rejectSymlinks: true,
  }).rawBytes;
  for (const [url, file, contentType] of [
    ['/', 'web/index.html', 'text/html; charset=utf-8'],
    ['/lab.js', 'web/lab.js', 'text/javascript; charset=utf-8'],
    ['/lab.css', 'web/lab.css', 'text/css; charset=utf-8'],
    ['/fonts/manifest.json', 'web/fonts/manifest.json', 'application/json; charset=utf-8'],
    ['/fonts/OFL-and-copyright.txt', 'web/fonts/OFL-and-copyright.txt', 'text/plain; charset=utf-8'],
  ] as const) assets.set(url, {bytes: read(file, 256 * 1024), contentType});
  for (const font of FONT_ASSETS) {
    const bytes = read(`web/fonts/${font.file}`, 1024 * 1024);
    if (createHash('sha256').update(bytes).digest('hex') !== font.sha256) {
      invalid('A pinned browser lab font failed SHA-256 verification.');
    }
    assets.set(`/fonts/${font.file}`, {bytes, contentType: 'font/ttf'});
  }
  const fontManifest = JSON.parse(assets.get('/fonts/manifest.json')!.bytes.toString('utf8')) as {
    fonts?: Array<{file?: string; sha256?: string; family?: string; version?: string; devanagariMainBlockCmapCount?: number}>;
  };
  if (!Array.isArray(fontManifest.fonts) || fontManifest.fonts.length !== FONT_ASSETS.length ||
      FONT_ASSETS.some((f, i) => {
        const m = fontManifest.fonts![i];
        return !m || m.file !== f.file || m.sha256 !== f.sha256 || m.family !== f.family ||
          m.version !== f.version || m.devanagariMainBlockCmapCount !== f.devanagariMainBlockCmapCount;
      })) invalid('Browser Lab font manifest does not match pinned metadata.');
  const payload = Buffer.from(JSON.stringify({
    profile: options.profile, corpusDigest: options.corpusDigest, cases, fonts: FONT_ASSETS,
  }), 'utf8');
  if (payload.length > 512 * 1024) invalid('Browser Lab data exceeds the local payload limit.');
  assets.set('/cases.json', {bytes: payload, contentType: 'application/json; charset=utf-8'});
  return assets;
}

function abortError(): IndicLabError {
  return new IndicLabError('INTERRUPTED', 'Browser Lab interrupted.', EXIT_CODES.INTERRUPTED);
}

export async function startBrowserLab(options: BrowserLabOptions): Promise<BrowserLabSession> {
  if (options.signal?.aborted) throw abortError();
  const assets = makeAssets(options);
  const server: Server = createServer({maxHeaderSize: 8192, requestTimeout: 5000, keepAliveTimeout: 1000},
    (req, res) => {
      const headers = {
        'Content-Security-Policy': LAB_CSP,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
        'Connection': 'close',
      };
      const reject = (status: number) => {res.writeHead(status, headers); res.end();};
      const address = server.address();
      if (address === null || typeof address === 'string' ||
          req.headers.host !== `127.0.0.1:${address.port}` ||
          req.socket.remoteAddress !== '127.0.0.1') return reject(403);
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, {...headers, Allow: 'GET, HEAD'}); res.end(); return;
      }
      if (req.headers['transfer-encoding'] !== undefined ||
          (req.headers['content-length'] !== undefined && req.headers['content-length'] !== '0')) return reject(400);
      const asset = assets.get(req.url ?? '');
      if (!asset) return reject(404);
      res.writeHead(200, {...headers, 'Content-Type': asset.contentType, 'Content-Length': asset.bytes.length});
      res.end(req.method === 'HEAD' ? undefined : asset.bytes);
    });
  server.headersTimeout = 3000;
  server.maxConnections = 16;
  server.maxRequestsPerSocket = 20;
  server.timeout = 5000;
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') { server.close(); invalid('Browser Lab failed to bind loopback.'); }
  let closing: Promise<void> | undefined;
  const onAbort = () => { void close().catch(()=>{}); };
  const close = () => {
    if (closing !== undefined) return closing;
    options.signal?.removeEventListener('abort', onAbort);
    closing = new Promise<void>((resolve, reject) => {
      server.close(err => { if (err && (err as NodeJS.ErrnoException).code !== 'ERR_SERVER_NOT_RUNNING') reject(err); else resolve(); });
      server.closeAllConnections();
    });
    return closing;
  };
  options.signal?.addEventListener('abort', onAbort, {once: true});
  if (options.signal?.aborted) { await close(); throw abortError(); }
  return { url: `http://127.0.0.1:${address.port}/`, close };
}

/** Verify explicit local asset bytes without binding a server or starting any browser. */
export function verifyBrowserAssets(options: BrowserLabOptions): void { makeAssets(options); }
