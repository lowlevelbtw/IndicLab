#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  EXIT_CODES,
  IndicLabError,
  PROBE_CATEGORIES,
  OBSERVATION_CATEGORIES,
  SUPPORTED_PROFILES,
  computeCaseDigest,
  decodeScalars,
  loadCorpus,
  readRegularFileBounded,
  resolveSafePath,
  runCases,
  safeJsonParse,
  sanitizeTerminalText,
  TOOL_VERSION,
  validateRunReport,
  verifyManifestAssets,
  writeFileAtomic,
  type CorpusMode,
  type ObservationCase,
  type ProbeCategory,
  type ReportFormat,
  type RunReport,
} from '../core/index.js';
import { startBrowserLab, runBrowserLab, type BrowserEngine } from '../browser/index.js';
import { loadAndVerifyReviewLedger, makeMinimalReproduction } from '../review/index.js';
import { runHarfBuzzDiagnostic } from '../adapters/harfbuzz.js';
import { formatReport } from '../reporters/index.js';
import { runUnicodeDataSuite } from '../adapters/standards.js';
import { createNodeTextAdapter } from '../adapters/node.js';
import { createFoundationsStubAdapter } from '../adapters/inventory.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PACKAGE_ROOT = path.resolve(__dirname, '..', '..');
const DEFAULT_MANIFEST_PATH = path.join(PACKAGE_ROOT, 'corpus', 'manifest.json');
const DEFAULT_CANDIDATE_CORPUS_PATH = path.join(
  PACKAGE_ROOT,
  'corpus',
  'hi-Deva.candidate.json',
);

const VALID_CATEGORY_SET = new Set<string>(PROBE_CATEGORIES);
const VALID_PROFILE_SET = new Set<string>(SUPPORTED_PROFILES);

function printHelp(): void {
  const help = `IndicLab ${TOOL_VERSION} — Packet 05 (Candidate and Release-Gate Preview)
Status: Unreviewed candidate draft only. No reviewed stable corpus or Unicode conformance claim.

Usage:
  indiclab <command> [options]

Commands:
  list           List sorted corpus cases with digests and encoding lengths
  validate       Validate corpus schema, semantics, and review-mode gate
  run            Execute candidate cases via native Node text probes
  review verify  Check detached review records and evidence integrity (no approval)
  repro          Export one exact candidate reproduction (not a test verdict)
  harfbuzz       Optional local trusted hb-shape diagnostic
  standards      Run pinned Unicode17/18 published data rows (version-gated)
  report         Reformat a verified saved JSON report to cli, json, or junit
  assets verify  Verify corpus/manifest.json SHA-256 hashes and schema integrity
  lab            Start loopback lab or run optional browser-engine diagnostics
  help           Show this help message

Options by command:
  list:          [--allow-seed-draft] [--corpus <path>] [--profile <profile>]
                 [--category <cat>] [--case <id>] [--format cli|json]
  validate:      [--allow-seed-draft] [--corpus <path>] [--profile <profile>]
                 [--format cli|json]
  run:           [--allow-seed-draft] [--corpus <path>] [--profile <profile>]
                 [--category <cat>] [--case <id>] [--strict-profile <ver>]
                 [--suite text] [--adapter node|stub]
                 [--format cli|json|junit] [--out <path>] [--out-dir <dir>]
  lab:           --allow-seed-draft [--corpus <path>] [--profile hi-Deva]
                 [--case <id>] [--category observation-category]
                 [--engine chromium|firefox|webkit|all] [--screenshots] [--out <path>] [--out-dir <dir>]
  review verify: --allow-seed-draft [--ledger <path>] [--evidence-dir <dir>] [--corpus <path>]
  repro:         --allow-seed-draft --case <id> [--corpus <path>] [--out <path>]
  harfbuzz:      --allow-seed-draft --executable <absolute path> --font sans|serif|main-block-control
                 [--case <id>] [--category shaping|fallback] [--out <path>]
  standards:     --unicode 17.0.0|18.0.0
  report:        --input <report.json> [--format cli|json|junit]
                 [--out <path>] [--out-dir <dir>]
  assets verify: [--manifest <path>] [--format cli|json]
  global:        -h, --help | -v, --version

Exit codes:
  0    All required checks passed (or command succeeded)
  1    One or more required assertions failed
  2    Invalid config/data/schema, stable mode refusal, zero required cases,
       incomplete required checks (unsupported/version-mismatch/needs-review), or error
  130  Interrupted (SIGINT)
`;
  process.stdout.write(help);
}

function assertAllowedOptions(
  command: string,
  values: Record<string, unknown>,
  allowed: readonly string[],
): void {
  const allowedSet = new Set(allowed);
  for (const [key, val] of Object.entries(values)) {
    if (key === 'help' || key === 'version') continue;
    const isSet =
      val !== undefined &&
      val !== false &&
      (!Array.isArray(val) || val.length > 0);
    if (isSet && !allowedSet.has(key)) {
      throw new IndicLabError(
        'UNSUPPORTED_OPTION',
        `Option "--${key}" is not valid for command "${command}".`,
        EXIT_CODES.ERROR,
      );
    }
  }
}

function parseCategories(raw: readonly string[] | undefined): ProbeCategory[] | undefined {
  if (!raw || raw.length === 0) return undefined;
  const out: ProbeCategory[] = [];
  for (const item of raw) {
    if (!VALID_CATEGORY_SET.has(item)) {
      throw new IndicLabError(
        'INVALID_CATEGORY_FILTER',
        `Unknown category "${sanitizeTerminalText(item)}". Valid categories: ${PROBE_CATEGORIES.join(', ')}.`,
        EXIT_CODES.ERROR,
      );
    }
    out.push(item as ProbeCategory);
  }
  return out;
}

function validateRequestedProfile(rawProfile: unknown, corpusProfile?: string): void {
  if (rawProfile === undefined) return;
  if (typeof rawProfile !== 'string' || !VALID_PROFILE_SET.has(rawProfile)) {
    throw new IndicLabError(
      'UNSUPPORTED_PROFILE',
      `Unsupported profile "${sanitizeTerminalText(String(rawProfile))}"; supported: ${SUPPORTED_PROFILES.join(', ')}.`,
      EXIT_CODES.ERROR,
    );
  }
  if (corpusProfile !== undefined && rawProfile !== corpusProfile) {
    throw new IndicLabError(
      'PROFILE_MISMATCH',
      `Requested profile "${sanitizeTerminalText(rawProfile)}" does not match corpus profile "${corpusProfile}".`,
      EXIT_CODES.ERROR,
    );
  }
}

function parseReportFormat(raw: string | undefined, allowJunit: boolean): ReportFormat {
  const fmt = raw ?? 'cli';
  if (fmt === 'cli' || fmt === 'json' || (allowJunit && fmt === 'junit')) {
    return fmt;
  }
  throw new IndicLabError(
    'UNSUPPORTED_REPORT_FORMAT',
    `Unsupported format "${sanitizeTerminalText(fmt)}".`,
    EXIT_CODES.ERROR,
  );
}

export async function runCli(argv: readonly string[]): Promise<number> {
  if (argv.length === 0) {
    printHelp();
    return EXIT_CODES.PASS;
  }

  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: {
        help: { type: 'boolean', short: 'h', default: false },
        version: { type: 'boolean', short: 'v', default: false },
        'allow-seed-draft': { type: 'boolean', default: false },
        corpus: { type: 'string' },
        manifest: { type: 'string' },
        profile: { type: 'string' },
        category: { type: 'string', multiple: true },
        case: { type: 'string', multiple: true },
        'strict-profile': { type: 'string' },
        format: { type: 'string' },
        out: { type: 'string' },
        'out-dir': { type: 'string' },
        input: { type: 'string' },
        adapter: { type: 'string' },
        suite: { type: 'string' },
        unicode: { type: 'string' },
        engine: { type: 'string' },
        screenshots: { type: 'boolean' },
        ledger: { type: 'string' },
        'evidence-dir': { type: 'string' },
        executable: { type: 'string' },
        font: { type: 'string' },
      },
    });
  } catch (err) {
    process.stderr.write(
      `Error [INVALID_ARGS]: ${sanitizeTerminalText(err instanceof Error ? err.message : String(err))}\n`,
    );
    return EXIT_CODES.ERROR;
  }

  const { values, positionals } = parsed;

  if (values.help || positionals[0] === 'help') {
    printHelp();
    return EXIT_CODES.PASS;
  }
  if (values.version) {
    process.stdout.write(`indiclab ${TOOL_VERSION}\n`);
    return EXIT_CODES.PASS;
  }

  const command = positionals[0];
  const mode: CorpusMode = values['allow-seed-draft'] ? 'seed-draft' : 'stable';
  const corpusPath =
    typeof values.corpus === 'string' ? values.corpus : DEFAULT_CANDIDATE_CORPUS_PATH;
  const manifestPath =
    typeof values.manifest === 'string' ? values.manifest : DEFAULT_MANIFEST_PATH;
  const loadSelectedCorpus = () => {
    // Custom paths are explicitly user-provided candidate corpora; the installed
    // default pack must match its pinned manifest before any assertion or lab run.
    // Keep the default stable-refusal behavior, before accessing assets.
    const loaded=loadCorpus(corpusPath,{mode});
    if (mode === 'seed-draft' && values.corpus === undefined) {
      const assets=verifyManifestAssets(DEFAULT_MANIFEST_PATH);
      const matchesLoaded=assets.checks.some(c=>c.profile===loaded.corpus.profile &&
        c.file===path.basename(corpusPath) && c.expectedSha256===loaded.fileSha256);
      if (!assets.valid || !matchesLoaded) throw new IndicLabError('CANDIDATE_ASSET_INTEGRITY','Default candidate corpus did not match its manifest. Run assets verify.',EXIT_CODES.ERROR);
    }
    return loaded;
  };
  const emitNewJson=(report:unknown,inputPaths:readonly string[]=[])=>{
    const rendered=JSON.stringify(report,null,2)+'\n';
    if(typeof values.out==='string'){
      writeFileAtomic(values.out,rendered,{baseDir:typeof values['out-dir']==='string'?values['out-dir']:process.cwd(),exclusive:true,inputPaths});
    }else{
      if(values['out-dir']!==undefined) throw new IndicLabError('INVALID_OUTPUT','--out-dir requires --out.',EXIT_CODES.ERROR);
      process.stdout.write(rendered);
    }
  };

  try {
    if (command === 'assets') {
      const sub = positionals[1];
      if (sub !== 'verify' || positionals.length > 2) {
        throw new IndicLabError(
          'UNKNOWN_SUBCOMMAND',
          `Unknown assets subcommand "${sanitizeTerminalText(String(sub ?? ''))}". Only "assets verify" is supported.`,
          EXIT_CODES.ERROR,
        );
      }
      assertAllowedOptions('assets verify', values, ['manifest', 'format']);
      const fmt = parseReportFormat(
        typeof values.format === 'string' ? values.format : undefined,
        false,
      );
      const res = verifyManifestAssets(manifestPath);
      if (fmt === 'json') {
        process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
      } else {
        for (const chk of res.checks) {
          const status =
            chk.hashMatch && chk.schemaValid && chk.caseCountMatch && chk.reviewMetadataMatch
              ? 'OK'
              : 'FAIL';
          process.stdout.write(
            `[${status}] ${chk.profile} ${chk.file} sha256=${chk.actualSha256 ?? 'missing'} schemaValid=${chk.schemaValid} caseCountMatch=${chk.caseCountMatch} reviewMetadataMatch=${chk.reviewMetadataMatch}${chk.error ? ` (${sanitizeTerminalText(chk.error)})` : ''}\n`,
          );
        }
      }
      return res.valid ? EXIT_CODES.PASS : EXIT_CODES.ERROR;
    }

    if(command==='review'){
      if(positionals.length!==2||positionals[1]!=='verify') throw new IndicLabError('UNKNOWN_SUBCOMMAND','Only review verify is supported.',EXIT_CODES.ERROR);
      assertAllowedOptions('review verify',values,['allow-seed-draft','corpus','profile','ledger','evidence-dir']);
      const loaded=loadSelectedCorpus();validateRequestedProfile(values.profile,loaded.corpus.profile);
      const ledger=typeof values.ledger==='string'?values.ledger:path.join(PACKAGE_ROOT,'reviews','ledger.json');
      const result=loadAndVerifyReviewLedger(ledger,loaded.corpus,typeof values['evidence-dir']==='string'?values['evidence-dir']:undefined);
      process.stdout.write(JSON.stringify(result,null,2)+'\n');return EXIT_CODES.PASS;
    }

    if (positionals.length > 1) {
      throw new IndicLabError(
        'UNEXPECTED_POSITIONAL',
        `Unexpected positional argument "${sanitizeTerminalText(positionals[1]!)}".`,
        EXIT_CODES.ERROR,
      );
    }

    if (command === 'validate') {
      assertAllowedOptions('validate', values, [
        'allow-seed-draft',
        'corpus',
        'profile',
        'format',
      ]);
      validateRequestedProfile(values.profile);
      const fmt = parseReportFormat(
        typeof values.format === 'string' ? values.format : undefined,
        false,
      );
      const loaded = loadSelectedCorpus();
      validateRequestedProfile(values.profile, loaded.corpus.profile);
      const summary = {
        valid: true,
        mode: loaded.mode,
        profile: loaded.corpus.profile,
        status: loaded.corpus.status,
        caseCount: loaded.corpus.cases.length,
        uniqueScalarSequences: new Set(loaded.corpus.cases.map(c=>JSON.stringify(c.scalars))).size,
        fileSha256: loaded.fileSha256,
        reviewedCaseCount: loaded.corpus.cases.filter(
          (c) => c.review === ('approved' as string),
        ).length,
      };
      if (fmt === 'json') {
        process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
      } else {
        process.stdout.write(
          `Valid corpus (${summary.profile}, mode=${summary.mode}, status=${summary.status}, cases=${summary.caseCount}, uniqueSequences=${summary.uniqueScalarSequences}, reviewed=${summary.reviewedCaseCount}, sha256=${summary.fileSha256})\n`,
        );
      }
      return EXIT_CODES.PASS;
    }

    if (command === 'list') {
      assertAllowedOptions('list', values, [
        'allow-seed-draft',
        'corpus',
        'profile',
        'category',
        'case',
        'format',
      ]);
      validateRequestedProfile(values.profile);
      const fmt = parseReportFormat(
        typeof values.format === 'string' ? values.format : undefined,
        false,
      );
      const loaded = loadSelectedCorpus();
      validateRequestedProfile(values.profile, loaded.corpus.profile);
      const categories = parseCategories(
        Array.isArray(values.category) ? (values.category as string[]) : undefined,
      );
      const caseIds = Array.isArray(values.case)
        ? (values.case as string[])
        : undefined;

      let cases = loaded.corpus.cases;
      if (caseIds && caseIds.length > 0) {
        const allIds = new Set(cases.map((c) => c.id));
        for (const id of caseIds) {
          if (!allIds.has(id)) {
            throw new IndicLabError(
              'UNKNOWN_CASE_ID',
              `Requested case ID "${sanitizeTerminalText(id)}" does not exist in corpus.`,
              EXIT_CODES.ERROR,
            );
          }
        }
        const idSet = new Set(caseIds);
        cases = cases.filter((c) => idSet.has(c.id));
      }
      if (categories && categories.length > 0) {
        const catSet = new Set(categories);
        cases = cases.filter((c) => catSet.has(c.category));
      }

      const rows = cases.map((c) => {
        const d = decodeScalars(c.scalars);
        return {
          id: c.id,
          revision: c.revision,
          category: c.category,
          oracle: c.oracle,
          review: c.review,
          requiresNativeReview: c.requiresNativeReview,
          scalarCount: d.scalarCount,
          utf16Length: d.utf16Length,
          utf8ByteLength: d.utf8ByteLength,
          caseDigest: computeCaseDigest(c),
        };
      });
      if (fmt === 'json') {
        process.stdout.write(
          `${JSON.stringify({ mode: loaded.mode, profile: loaded.corpus.profile, count: rows.length, uniqueScalarSequences: new Set(cases.map(c=>JSON.stringify(c.scalars))).size, cases: rows }, null, 2)}\n`,
        );
      } else {
        process.stdout.write(
          `Profile: ${loaded.corpus.profile} | Mode: ${loaded.mode} | Cases: ${rows.length} | Unique scalar sequences: ${new Set(cases.map(c=>JSON.stringify(c.scalars))).size}\n`,
        );
        for (const r of rows) {
          process.stdout.write(
            `  ${r.id}  ${r.category.padEnd(13)} ${r.oracle.padEnd(18)} scalars=${r.scalarCount} utf16=${r.utf16Length} utf8=${r.utf8ByteLength} digest=${r.caseDigest.slice(0, 12)}\n`,
          );
        }
      }
      return EXIT_CODES.PASS;
    }

    if (command === 'run') {
      assertAllowedOptions('run', values, [
        'allow-seed-draft',
        'corpus',
        'profile',
        'category',
        'case',
        'strict-profile',
        'adapter',
        'suite',
        'format',
        'out',
        'out-dir',
      ]);
      validateRequestedProfile(values.profile);
      const fmt = parseReportFormat(
        typeof values.format === 'string' ? values.format : undefined,
        true,
      );
      const loaded = loadSelectedCorpus();
      validateRequestedProfile(values.profile, loaded.corpus.profile);
      if (values.suite !== undefined && values.suite !== 'text') {
        throw new IndicLabError('UNSUPPORTED_SUITE', 'Only the text suite is implemented.', EXIT_CODES.ERROR);
      }
      if (values.adapter !== undefined && values.adapter !== 'node' && values.adapter !== 'stub') {
        throw new IndicLabError('UNSUPPORTED_ADAPTER', 'Select node or stub.', EXIT_CODES.ERROR);
      }
      if (values.suite !== undefined && Array.isArray(values.category) && values.category.length > 0) {
        throw new IndicLabError('CONFLICTING_FILTERS', 'Select --suite or --category, not both.', EXIT_CODES.ERROR);
      }
      const categories = values.suite === 'text' ? ['normalization', 'grapheme', 'truncation'] as ProbeCategory[] : parseCategories(
        Array.isArray(values.category) ? (values.category as string[]) : undefined,
      );
      const caseIds = Array.isArray(values.case)
        ? (values.case as string[])
        : undefined;
      const strictProfile =
        typeof values['strict-profile'] === 'string'
          ? values['strict-profile']
          : null;

      const controller = new AbortController();
      const onSigInt = () => controller.abort();
      process.once('SIGINT', onSigInt);

      let report: RunReport;
      try {
        const adapter = values.adapter === 'stub' ? createFoundationsStubAdapter() : createNodeTextAdapter();
        report = await runCases(loaded.corpus.cases, adapter, {
          mode: loaded.mode,
          profile: loaded.corpus.profile,
          corpusDigest: loaded.fileSha256,
          strictProfile,
          categories,
          caseIds,
          signal: controller.signal,
        });
      } finally {
        process.off('SIGINT', onSigInt);
      }

      const rendered = formatReport(report, fmt);
      if (typeof values.out === 'string') {
        const baseDir =
          typeof values['out-dir'] === 'string'
            ? values['out-dir']
            : process.cwd();
        writeFileAtomic(values.out, rendered, {
          baseDir,
          inputPaths: loaded.sourcePath ? [loaded.sourcePath] : [],
        });
      } else {
        process.stdout.write(rendered);
      }
      return report.body.exitCode;
    }

    if(command==='repro'){
      assertAllowedOptions('repro',values,['allow-seed-draft','corpus','profile','case','out','out-dir']);
      const loaded=loadSelectedCorpus();validateRequestedProfile(values.profile,loaded.corpus.profile);
      if(!Array.isArray(values.case)||values.case.length!==1) throw new IndicLabError('REPRO_CASE_REQUIRED','Select exactly one candidate --case ID.',EXIT_CODES.ERROR);
      emitNewJson(makeMinimalReproduction(loaded.corpus,values.case[0] as string,loaded.fileSha256),loaded.sourcePath?[loaded.sourcePath]:[]);
      return EXIT_CODES.PASS;
    }
    if(command==='harfbuzz'){
      assertAllowedOptions('harfbuzz',values,['allow-seed-draft','corpus','profile','case','category','executable','font','out','out-dir']);
      const loaded=loadSelectedCorpus();validateRequestedProfile(values.profile,loaded.corpus.profile);
      const executable=values.executable,font=values.font;
      if(typeof executable!=='string'||!path.isAbsolute(executable)||typeof font!=='string'||!['sans','serif','main-block-control'].includes(font))
        throw new IndicLabError('INVALID_HARFBUZZ_OPTIONS','Specify absolute trusted --executable and --font sans|serif|main-block-control.',EXIT_CODES.ERROR);
      const cats=parseCategories(Array.isArray(values.category)?values.category as string[]:undefined);
      if(cats?.some(c=>c!=='shaping'&&c!=='fallback')) throw new IndicLabError('INVALID_HARFBUZZ_CATEGORY','Only shaping/fallback observation categories are supported.',EXIT_CODES.ERROR);
      const ids=Array.isArray(values.case)&&values.case.length?new Set(values.case as string[]):null;
      const cases=loaded.corpus.cases.filter((c): c is ObservationCase =>
        c.oracle==='observation'&&(c.category==='shaping'||c.category==='fallback')&&(!cats||cats.includes(c.category))&&(!ids||ids.has(c.id)));
      if(!cases.length||(ids&&cases.length!==ids.size)) throw new IndicLabError('INVALID_HARFBUZZ_CASE','Select matching shaping/fallback observation fixtures.',EXIT_CODES.ERROR);
      const controller=new AbortController();const stop=()=>controller.abort();process.once('SIGINT',stop);process.once('SIGTERM',stop);
      try{
        const result=await runHarfBuzzDiagnostic({packageRoot:PACKAGE_ROOT,executable,font:font as 'sans'|'serif'|'main-block-control',cases,corpusDigest:loaded.fileSha256,profile:loaded.corpus.profile,signal:controller.signal});
        emitNewJson(result,loaded.sourcePath?[loaded.sourcePath]:[]);return result.exitCode;
      }finally{process.off('SIGINT',stop);process.off('SIGTERM',stop);}
    }

    if (command === 'standards') {
      assertAllowedOptions('standards', values, ['unicode']);
      if (typeof values.unicode !== 'string') {
        throw new IndicLabError('MISSING_UNICODE_PROFILE', 'Use --unicode 17.0.0 or 18.0.0.', EXIT_CODES.ERROR);
      }
      const report = runUnicodeDataSuite(path.join(PACKAGE_ROOT, 'vendor', 'unicode'), values.unicode);
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      return report.exitCode;
    }

    if (command === 'report') {
      assertAllowedOptions('report', values, ['input', 'format', 'out', 'out-dir']);
      if (typeof values.input !== 'string' || values.input.length === 0) {
        throw new IndicLabError(
          'MISSING_INPUT',
          'The "report" command requires --input <report.json>.',
          EXIT_CODES.ERROR,
        );
      }
      const fmt = parseReportFormat(
        typeof values.format === 'string' ? values.format : undefined,
        true,
      );
      // Unified bounded regular-file reader (rejects FIFOs, symlinks, oversize, invalid UTF-8) (ILAB-06, ILAB-08)
      const { rawBytes, resolvedPath } = readRegularFileBounded(values.input, {
        rejectSymlinks: true,
      });
      const parsedRaw = safeJsonParse(rawBytes);
      // Strict schema + semantic consistency + canonical bodyDigest check (ILAB-05)
      const check = validateRunReport(parsedRaw);
      if (!check.valid || !check.report) {
        throw new IndicLabError(
          'INVALID_REPORT',
          `Report validation failed (${check.errors.length} error(s)): ${check.errors[0]?.message ?? 'unknown error'}`,
          EXIT_CODES.ERROR,
          check.errors,
        );
      }

      const rendered = formatReport(check.report, fmt);
      if (typeof values.out === 'string') {
        const baseDir =
          typeof values['out-dir'] === 'string'
            ? values['out-dir']
            : process.cwd();
        writeFileAtomic(values.out, rendered, {
          baseDir,
          inputPaths: [resolvedPath],
        });
      } else {
        process.stdout.write(rendered);
      }
      return EXIT_CODES.PASS;
    }

    if (command === 'lab') {
      assertAllowedOptions('lab', values, ['allow-seed-draft', 'corpus', 'profile', 'case', 'category', 'engine', 'screenshots', 'out', 'out-dir']);
      validateRequestedProfile(values.profile);
      const loaded = loadSelectedCorpus();
      validateRequestedProfile(values.profile, loaded.corpus.profile);
      const cats = parseCategories(Array.isArray(values.category) ? values.category as string[] : undefined);
      if (cats?.some(c => !OBSERVATION_CATEGORIES.has(c))) {
        throw new IndicLabError('INVALID_LAB_CATEGORY', 'Lab categories must be shaping, editing, fallback, wrapping, or input.', EXIT_CODES.ERROR);
      }
      const idSet = Array.isArray(values.case) && values.case.length > 0 ? new Set(values.case as string[]) : null;
      const source = loaded.corpus.cases;
      if (idSet) {
        for (const id of idSet) {
          const c = source.find(x=>x.id===id);
          if (!c || c.oracle !== 'observation') throw new IndicLabError('INVALID_LAB_CASE', 'Lab case ID must identify an observation case.', EXIT_CODES.ERROR);
        }
      }
      const cases = source.filter((c): c is ObservationCase =>
        c.oracle === 'observation' && (!cats || cats.includes(c.category)) && (!idSet || idSet.has(c.id)));
      if (cases.length===0) throw new IndicLabError('ZERO_LAB_CASES_SELECTED','No observation cases match the lab filters.',EXIT_CODES.ERROR);
      const engine = values.engine;
      if(values.screenshots && (values.corpus!==undefined || engine===undefined)) {
        throw new IndicLabError('INVALID_LAB_SCREENSHOTS','--screenshots requires --engine and the default pinned synthetic corpus (no --corpus).',EXIT_CODES.ERROR);
      }
      if (engine !== undefined && !['chromium','firefox','webkit','all'].includes(String(engine))) {
        throw new IndicLabError('INVALID_BROWSER_ENGINE','Select chromium, firefox, webkit or all.',EXIT_CODES.ERROR);
      }
      if (engine === undefined && (values.out !== undefined || values['out-dir'] !== undefined)) {
        throw new IndicLabError('INVALID_LAB_OUTPUT','Output options require an automated --engine run.',EXIT_CODES.ERROR);
      }
      if (values['out-dir'] !== undefined && values.out === undefined) {
        throw new IndicLabError('INVALID_LAB_OUTPUT','--out-dir requires --out.',EXIT_CODES.ERROR);
      }
      const baseDir = typeof values['out-dir'] === 'string' ? values['out-dir'] : process.cwd();
      if (typeof values.out === 'string') {
        const destination=resolveSafePath(values.out,baseDir,{mustExist:false});
        if (fs.existsSync(destination)) {
          throw new IndicLabError('OUTPUT_EXISTS','Output destination already exists; choose a new file.',EXIT_CODES.ERROR);
        }
      }
      const controller=new AbortController();
      const stop=()=>controller.abort();
      process.once('SIGINT',stop);
      process.once('SIGTERM',stop);
      const options = { packageRoot: PACKAGE_ROOT, cases, corpusDigest:loaded.fileSha256, profile:loaded.corpus.profile, signal:controller.signal };
      try {
        if (engine !== undefined) {
          const engines: BrowserEngine[] = engine === 'all' ? ['chromium','firefox','webkit'] : [engine as BrowserEngine];
          const report = await runBrowserLab({...options,engines,captureScreenshots:values.screenshots===true});
          const rendered = JSON.stringify(report,null,2)+'\n';
          if (typeof values.out === 'string') {
            writeFileAtomic(values.out, rendered, {
              baseDir,
              exclusive:true,
              inputPaths: loaded.sourcePath ? [loaded.sourcePath] : [],
            });
          } else process.stdout.write(rendered);
          return report.exitCode;
        }
        const server=await startBrowserLab(options);
        try {
          process.stdout.write(`IndicLab candidate-only browser lab: ${server.url}\nPress Ctrl+C to stop.\n`);
          if (!controller.signal.aborted) await new Promise<void>(resolve=>controller.signal.addEventListener('abort',()=>resolve(),{once:true}));
          return EXIT_CODES.INTERRUPTED;
        } finally { await server.close(); }
      } finally {
        process.off('SIGINT',stop);
        process.off('SIGTERM',stop);
      }
    }

    throw new IndicLabError(
      'UNKNOWN_COMMAND',
      `Unknown command "${sanitizeTerminalText(String(command ?? ''))}". Run "indiclab --help" for usage.`,
      EXIT_CODES.ERROR,
    );
  } catch (err) {
    if (err instanceof IndicLabError) {
      process.stderr.write(
        `Error [${err.code}]: ${sanitizeTerminalText(err.message)}\n`,
      );
      return err.exitCode;
    }
    process.stderr.write(
      `Error [INTERNAL]: ${sanitizeTerminalText(err instanceof Error ? err.message : String(err))}\n`,
    );
    return EXIT_CODES.ERROR;
  }
}

// Direct invocation guard
let isMain = false;
try {
  isMain =
    process.argv[1] !== undefined &&
    fs.existsSync(process.argv[1]) &&
    fs.realpathSync(process.argv[1]) === fs.realpathSync(__filename);
} catch {
  isMain = false;
}

if (isMain) {
  runCli(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (err) => {
      process.stderr.write(
        `Error [FATAL]: ${sanitizeTerminalText(err instanceof Error ? err.message : String(err))}\n`,
      );
      process.exitCode = EXIT_CODES.ERROR;
    },
  );
}
