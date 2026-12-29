import {
  DEFAULT_SECURITY_LIMITS,
  EXIT_CODES,
  IndicLabError,
  PROBE_CATEGORIES,
  SUPPORTED_PROFILES,
  VALID_CORPUS_MODES,
  type Adapter,
  type CaseResult,
  type CorpusCase,
  type CorpusMode,
  type DecodedText,
  type ExitCode,
  type ProbeCategory,
  type ProbeResult,
  type ReportBody,
  type RunOptions,
  type RunReport,
  type SecurityLimits,
  type ValidationIssue,
  type Verdict,
  type VerdictCounts,
} from './types.js';
import {
  canonicalJsonStringify,
  computeCaseDigest,
  sha256Hex,
  sortCasesDeterministically,
} from './canonical.js';
import { decodeScalars, parseScalarHex } from './scalars.js';
import { assertNoForbiddenKeys, hasUnpairedSurrogate } from './security.js';
import {
  normalizeUnicodeVersion,
  validateCaseEntry,
} from './validation.js';

export const TOOL_VERSION = '0.1.0-alpha.12';

const VALID_CATEGORY_SET = new Set<string>(PROBE_CATEGORIES);
const VALID_PROFILE_SET = new Set<string>(SUPPORTED_PROFILES);
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;
const VALID_PROBE_KINDS = new Set([
  'assertion',
  'observation',
  'unsupported',
  'needs-review',
  'error',
]);

function isRequiredCase(c: CorpusCase): boolean {
  return c.oracle !== 'observation';
}

function arraysEqual<T>(a: readonly T[], b: readonly T[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Recursively freezes an object graph so an adapter cannot accidentally
 * mutate the case or decoded structure passed to it (ILAB-03).
 */
function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  Object.freeze(value);
  for (const key of Object.getOwnPropertyNames(value)) {
    deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

/**
 * Validates and bounds an adapter-supplied `observations` object to ensure it
 * is JSON-serializable, acyclic, free of prototype keys/NaN/Infinity/BigInt,
 * and within depth and byte ceilings (ILAB-03 & ILAB-12).
 */
function validateBoundedObservations(
  obs: unknown,
  limits: SecurityLimits,
): { ok: true; cloned: Record<string, unknown> } | { ok: false; message: string } {
  const isPlainObj = (v: unknown): v is Record<string, unknown> => {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
    const proto: unknown = Object.getPrototypeOf(v);
    return proto === Object.prototype || proto === null;
  };
  if (!isPlainObj(obs)) {
    return { ok: false, message: 'Adapter observations must be a plain object.' };
  }

  try {
    assertNoForbiddenKeys(obs, limits.maxObservationDepth);
  } catch (err) {
    return {
      ok: false,
      message: `Invalid adapter observations: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  // Check for unsupported JSON values (NaN, Infinity, BigInt, function, symbol, undefined)
  const checkJsonSafe = (val: unknown, depth: number): string | null => {
    if (depth > limits.maxObservationDepth) {
      return `Observation nesting exceeds max depth (${limits.maxObservationDepth}).`;
    }
    if (val === null || typeof val === 'boolean') return null;
    if (typeof val === 'string') {
      if (hasUnpairedSurrogate(val)) {
        return 'Observation string contains an unpaired UTF-16 surrogate.';
      }
      return null;
    }
    if (typeof val === 'number') {
      if (!Number.isFinite(val)) {
        return 'Observation contains non-finite number (NaN/Infinity).';
      }
      return null;
    }
    if (Array.isArray(val)) {
      for (let i = 0; i < val.length; i++) {
        const err = checkJsonSafe(val[i], depth + 1);
        if (err) return err;
      }
      return null;
    }
    if (typeof val === 'object') {
      if (!isPlainObj(val)) {
        return 'Observation contains non-plain object (e.g. Date, RegExp, Map, Set, or class instance).';
      }
      for (const k of Object.keys(val)) {
        if (hasUnpairedSurrogate(k)) {
          return 'Observation key contains an unpaired UTF-16 surrogate.';
        }
        const err = checkJsonSafe((val as Record<string, unknown>)[k], depth + 1);
        if (err) return err;
      }
      return null;
    }
    return `Observation contains unsupported value type "${typeof val}".`;
  };

  const jsonErr = checkJsonSafe(obs, 0);
  if (jsonErr) {
    return { ok: false, message: jsonErr };
  }

  let serialized: string;
  try {
    serialized = canonicalJsonStringify(obs);
  } catch (err) {
    return {
      ok: false,
      message: `Failed to serialize adapter observations: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const byteLen = Buffer.byteLength(serialized, 'utf8');
  if (byteLen > limits.maxObservationBytes) {
    return {
      ok: false,
      message: `Adapter observations size (${byteLen} bytes) exceeds limit (${limits.maxObservationBytes} bytes).`,
    };
  }

  return { ok: true, cloned: JSON.parse(serialized) as Record<string, unknown> };
}

function validateProbeResultShape(
  probeResult: unknown,
  limits: SecurityLimits,
): {
  ok: true;
  validated: ProbeResult;
} | {
  ok: false;
  message: string;
} {
  if (probeResult === null || typeof probeResult !== 'object' || Array.isArray(probeResult)) {
    return { ok: false, message: 'Adapter probe() must return an object.' };
  }
  const r = probeResult as Record<string, unknown>;
  if (typeof r.kind !== 'string' || !VALID_PROBE_KINDS.has(r.kind)) {
    return { ok: false, message: `Invalid probe result kind "${String(r.kind)}".` };
  }

  let message: string | undefined;
  if (r.message !== undefined) {
    if (typeof r.message !== 'string') {
      return { ok: false, message: 'Adapter probe message must be a string.' };
    }
    if (hasUnpairedSurrogate(r.message)) {
      return { ok: false, message: 'Adapter probe message contains an unpaired UTF-16 surrogate.' };
    }
    if (r.message.length > limits.maxMessageLength) {
      return {
        ok: false,
        message: `Adapter probe message exceeds limit (${limits.maxMessageLength} code units).`,
      };
    }
    message = r.message;
  }

  let actualScalars: string[] | undefined;
  if (r.actualScalars !== undefined) {
    if (!Array.isArray(r.actualScalars)) {
      return { ok: false, message: 'actualScalars must be an array of canonical scalar hex strings.' };
    }
    if (r.actualScalars.length > limits.maxScalarsPerCase) {
      return {
        ok: false,
        message: `actualScalars length (${r.actualScalars.length}) exceeds limit (${limits.maxScalarsPerCase}).`,
      };
    }
    actualScalars = [];
    for (let i = 0; i < r.actualScalars.length; i++) {
      const s: unknown = r.actualScalars[i];
      if (typeof s !== 'string') {
        return { ok: false, message: `actualScalars[${i}] must be a string.` };
      }
      try {
        parseScalarHex(s);
        actualScalars.push(s);
      } catch (err) {
        return {
          ok: false,
          message: `Invalid actualScalars[${i}]: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }
  }

  let actualScalarBoundaries: number[] | undefined;
  if (r.actualScalarBoundaries !== undefined) {
    if (!Array.isArray(r.actualScalarBoundaries)) {
      return { ok: false, message: 'actualScalarBoundaries must be an array of integers.' };
    }
    if (r.actualScalarBoundaries.length > limits.maxScalarsPerCase + 1) {
      return {
        ok: false,
        message: `actualScalarBoundaries length (${r.actualScalarBoundaries.length}) exceeds limit (${limits.maxScalarsPerCase + 1}).`,
      };
    }
    actualScalarBoundaries = [];
    let prevBoundary = -1;
    for (let i = 0; i < r.actualScalarBoundaries.length; i++) {
      const b: unknown = r.actualScalarBoundaries[i];
      if (typeof b !== 'number' || !Number.isInteger(b) || b < 0 || b > limits.maxScalarsPerCase) {
        return {
          ok: false,
          message: `Invalid boundary at actualScalarBoundaries[${i}]: ${String(b)}.`,
        };
      }
      if (b <= prevBoundary) {
        return {
          ok: false,
          message: `actualScalarBoundaries must be strictly ascending (got ${b} after ${prevBoundary}).`,
        };
      }
      prevBoundary = b;
      actualScalarBoundaries.push(b);
    }
  }

  let observations: Record<string, unknown> | undefined;
  if (r.observations !== undefined) {
    const obsCheck = validateBoundedObservations(r.observations, limits);
    if (!obsCheck.ok) {
      return { ok: false, message: obsCheck.message };
    }
    observations = obsCheck.cloned;
  }

  return {
    ok: true,
    validated: {
      kind: r.kind as ProbeResult['kind'],
      ...(actualScalars !== undefined ? { actualScalars } : {}),
      ...(actualScalarBoundaries !== undefined ? { actualScalarBoundaries } : {}),
      ...(observations !== undefined ? { observations } : {}),
      ...(message !== undefined ? { message } : {}),
    },
  };
}

function evaluateProbe(
  snapshotCase: CorpusCase,
  probeResult: ProbeResult,
): { verdict: Verdict; message?: string; actual?: Record<string, unknown> } {
  const required = isRequiredCase(snapshotCase);

  if (probeResult.kind === 'error') {
    return {
      verdict: 'error',
      message: probeResult.message ?? 'Adapter returned error.',
    };
  }
  if (probeResult.kind === 'unsupported') {
    return {
      verdict: 'unsupported',
      message:
        probeResult.message ??
        `Adapter does not support probe category "${snapshotCase.category}".`,
    };
  }
  if (probeResult.kind === 'needs-review') {
    return {
      verdict: 'needs-review',
      message: probeResult.message ?? 'Case requires human review.',
    };
  }

  // Optional observation cases NEVER produce pass or fail.
  if (!required) {
    return {
      verdict: 'observation',
      message: probeResult.message ?? 'Observation recorded (non-assertive).',
    };
  }

  if (probeResult.kind !== 'assertion') {
    return {
      verdict: 'error',
      message: `Required case "${snapshotCase.id}" received non-assertion probe result kind "${probeResult.kind}".`,
    };
  }

  if (snapshotCase.category === 'normalization') {
    if (!Array.isArray(probeResult.actualScalars)) {
      return {
        verdict: 'error',
        message: 'Normalization assertion missing actualScalars.',
      };
    }
    const ok = arraysEqual(probeResult.actualScalars, snapshotCase.expected.scalars);
    return {
      verdict: ok ? 'pass' : 'fail',
      message: ok
        ? 'Observed scalars match candidate expected NFC scalars.'
        : 'Observed scalars differ from candidate expected NFC scalars.',
      actual: { scalars: [...probeResult.actualScalars] },
    };
  }

  if (snapshotCase.category === 'grapheme') {
    if (!Array.isArray(probeResult.actualScalarBoundaries)) {
      return {
        verdict: 'error',
        message: 'Grapheme assertion missing actualScalarBoundaries.',
      };
    }
    const ok = arraysEqual(
      probeResult.actualScalarBoundaries,
      snapshotCase.expected.scalarBoundaries,
    );
    return {
      verdict: ok ? 'pass' : 'fail',
      message: ok
        ? 'Observed scalar boundaries match candidate expected boundaries.'
        : 'Observed scalar boundaries differ from candidate expected boundaries.',
      actual: { scalarBoundaries: [...probeResult.actualScalarBoundaries] },
    };
  }

  if (snapshotCase.category === 'truncation') {
    if (!Array.isArray(probeResult.actualScalars)) {
      return {
        verdict: 'error',
        message: 'Truncation assertion missing actualScalars.',
      };
    }
    const ok = arraysEqual(probeResult.actualScalars, snapshotCase.expected.scalars);
    return {
      verdict: ok ? 'pass' : 'fail',
      message: ok
        ? 'Observed truncated scalars match candidate policy expectation.'
        : 'Observed truncated scalars differ from candidate policy expectation.',
      actual: { scalars: [...probeResult.actualScalars] },
    };
  }

  return {
    verdict: 'error',
    message: `Unhandled required category "${snapshotCase.category}".`,
  };
}

function validateAdapterContract(adapter: unknown): Adapter {
  if (adapter === null || typeof adapter !== 'object' || Array.isArray(adapter)) {
    throw new IndicLabError('INVALID_ADAPTER', 'Adapter must be an object.', EXIT_CODES.ERROR);
  }
  const a = adapter as Record<string, unknown>;
  if (typeof a.id !== 'string' || a.id.trim().length === 0) {
    throw new IndicLabError('INVALID_ADAPTER', 'Adapter.id must be a non-empty string.', EXIT_CODES.ERROR);
  }
  if (typeof a.version !== 'string') {
    throw new IndicLabError('INVALID_ADAPTER', 'Adapter.version must be a string.', EXIT_CODES.ERROR);
  }
  if (
    !Array.isArray(a.capabilities) ||
    a.capabilities.some((c) => typeof c !== 'string' || !VALID_CATEGORY_SET.has(c))
  ) {
    throw new IndicLabError(
      'INVALID_ADAPTER',
      'Adapter.capabilities must be an array of valid ProbeCategory values.',
      EXIT_CODES.ERROR,
    );
  }
  if (
    a.unicodeVersion !== undefined &&
    a.unicodeVersion !== null &&
    normalizeUnicodeVersion(a.unicodeVersion) === null
  ) {
    throw new IndicLabError(
      'INVALID_ADAPTER',
      `Adapter.unicodeVersion "${String(a.unicodeVersion)}" is not a valid Unicode version string.`,
      EXIT_CODES.ERROR,
    );
  }
  if (
    a.environment === null ||
    typeof a.environment !== 'object' ||
    Array.isArray(a.environment) ||
    (Object.getPrototypeOf(a.environment) !== Object.prototype &&
      Object.getPrototypeOf(a.environment) !== null)
  ) {
    throw new IndicLabError('INVALID_ADAPTER', 'Adapter.environment must be a plain object.', EXIT_CODES.ERROR);
  }
  try {
    assertNoForbiddenKeys(a.environment, 4);
  } catch (err) {
    throw new IndicLabError(
      'INVALID_ADAPTER',
      `Invalid adapter.environment: ${err instanceof Error ? err.message : String(err)}`,
      EXIT_CODES.ERROR,
    );
  }
  for (const [ek, ev] of Object.entries(a.environment as Record<string, unknown>)) {
    if (hasUnpairedSurrogate(ek)) {
      throw new IndicLabError('INVALID_ADAPTER', 'Adapter.environment key contains unpaired surrogate.', EXIT_CODES.ERROR);
    }
    const ok =
      ev === null ||
      typeof ev === 'boolean' ||
      (typeof ev === 'string' && !hasUnpairedSurrogate(ev)) ||
      (typeof ev === 'number' && Number.isFinite(ev));
    if (!ok) {
      throw new IndicLabError(
        'INVALID_ADAPTER',
        `Adapter.environment["${ek}"] must be a string, finite number, boolean, or null.`,
        EXIT_CODES.ERROR,
      );
    }
  }
  if (typeof a.probe !== 'function') {
    throw new IndicLabError('INVALID_ADAPTER', 'Adapter.probe must be a function.', EXIT_CODES.ERROR);
  }
  return adapter as Adapter;
}

/**
 * Executes selected corpus cases against an Adapter and produces a
 * deterministic RunReport with strict runtime validation and exit-code semantics:
 *   0   = all required checks passed and no errors/incomplete required checks
 *   1   = at least one required assertion failed (no exit-code-2 condition)
 *   2   = invalid config/mode/cases, zero required selected cases, internal/adapter
 *         error, or any incomplete required check (takes precedence over 1)
 *   130 = interrupted via AbortSignal
 */
export async function runCases(
  cases: readonly CorpusCase[],
  adapter: Adapter,
  options: RunOptions = {},
): Promise<RunReport> {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new IndicLabError('INVALID_OPTIONS', 'options must be a plain object.', EXIT_CODES.ERROR);
  }

  const limits: SecurityLimits = {
    ...DEFAULT_SECURITY_LIMITS,
    ...(options.limits ?? {}),
  };

  if (options.signal?.aborted) {
    throw new IndicLabError(
      'INTERRUPTED',
      'Run was interrupted before execution started.',
      EXIT_CODES.INTERRUPTED,
    );
  }

  // Runtime-validate mode (ILAB-01)
  const rawMode: unknown = options.mode === undefined ? 'stable' : options.mode;
  if (typeof rawMode !== 'string' || !VALID_CORPUS_MODES.has(rawMode)) {
    throw new IndicLabError(
      'INVALID_MODE',
      `Invalid mode "${String(rawMode)}"; expected "stable" or "seed-draft".`,
      EXIT_CODES.ERROR,
    );
  }
  const mode = rawMode as CorpusMode;

  // Unconditional stable-mode refusal in Packet 01 regardless of caller-supplied review (ILAB-01)
  if (mode === 'stable') {
    throw new IndicLabError(
      'STABLE_CORPUS_UNAVAILABLE',
      'Stable mode unconditionally refuses execution: no reviewed stable schema or human review attestations exist yet.',
      EXIT_CODES.ERROR,
    );
  }

  // Runtime-validate adapter
  const validAdapter = validateAdapterContract(adapter);

  // Runtime-validate profile & strictProfile
  const profile = options.profile ?? 'hi-Deva';
  if (typeof profile !== 'string' || !VALID_PROFILE_SET.has(profile)) {
    throw new IndicLabError(
      'UNSUPPORTED_PROFILE',
      `Unsupported profile "${String(profile)}".`,
      EXIT_CODES.ERROR,
    );
  }

  let normalizedStrictProfile: string | null = null;
  if (options.strictProfile !== undefined && options.strictProfile !== null) {
    normalizedStrictProfile = normalizeUnicodeVersion(options.strictProfile);
    if (normalizedStrictProfile === null) {
      throw new IndicLabError(
        'INVALID_STRICT_PROFILE',
        `Invalid strictProfile "${String(options.strictProfile)}"; expected Unicode version such as "18.0.0".`,
        EXIT_CODES.ERROR,
      );
    }
  }

  // Validate caller-supplied corpusDigest if provided (ILAB-03)
  if (options.corpusDigest !== undefined) {
    if (
      typeof options.corpusDigest !== 'string' ||
      !SHA256_HEX_PATTERN.test(options.corpusDigest)
    ) {
      throw new IndicLabError(
        'INVALID_CORPUS_DIGEST',
        'corpusDigest must be a 64-character lowercase hex SHA-256 digest.',
        EXIT_CODES.ERROR,
      );
    }
  }

  // Runtime-validate cases array and every case structure (ILAB-01 & ILAB-03)
  if (!Array.isArray(cases) || cases.length === 0) {
    throw new IndicLabError(
      'EMPTY_CORPUS',
      'cases must be a non-empty array of valid CorpusCase objects.',
      EXIT_CODES.ERROR,
    );
  }
  if (cases.length > limits.maxCases) {
    throw new IndicLabError(
      'MAX_CASES_EXCEEDED',
      `Case count (${cases.length}) exceeds maximum (${limits.maxCases}).`,
      EXIT_CODES.ERROR,
    );
  }

  const caseErrors: ValidationIssue[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < cases.length; i++) {
    try {
      assertNoForbiddenKeys(cases[i], limits.maxJsonDepth);
    } catch (err) {
      throw new IndicLabError(
        'PROTOTYPE_POLLUTION_KEY',
        err instanceof Error ? err.message : String(err),
        EXIT_CODES.ERROR,
      );
    }
    validateCaseEntry(cases[i], `$.cases[${i}]`, seenIds, limits, caseErrors);
  }
  if (caseErrors.length > 0) {
    throw new IndicLabError(
      'CORPUS_VALIDATION_FAILED',
      `Invalid case input (${caseErrors.length} error(s)): ${caseErrors[0]?.message ?? 'unknown'}`,
      EXIT_CODES.ERROR,
      caseErrors,
    );
  }

  // Validate categories filter
  let categorySet: Set<ProbeCategory> | null = null;
  if (options.categories !== undefined) {
    if (!Array.isArray(options.categories) || options.categories.length === 0) {
      throw new IndicLabError('INVALID_CATEGORY_FILTER', 'categories must be a non-empty array when provided.', EXIT_CODES.ERROR);
    }
    categorySet = new Set();
    for (const cat of options.categories) {
      if (typeof cat !== 'string' || !VALID_CATEGORY_SET.has(cat)) {
        throw new IndicLabError(
          'INVALID_CATEGORY_FILTER',
          `Unknown category "${String(cat)}".`,
          EXIT_CODES.ERROR,
        );
      }
      categorySet.add(cat as ProbeCategory);
    }
  }

  // Validate caseIds filter (reject unknown IDs even when mixed with known IDs, ILAB-01)
  let idSet: Set<string> | null = null;
  if (options.caseIds !== undefined) {
    if (!Array.isArray(options.caseIds) || options.caseIds.length === 0) {
      throw new IndicLabError('INVALID_CASE_FILTER', 'caseIds must be a non-empty array when provided.', EXIT_CODES.ERROR);
    }
    idSet = new Set();
    for (const id of options.caseIds) {
      if (typeof id !== 'string' || !seenIds.has(id)) {
        throw new IndicLabError(
          'UNKNOWN_CASE_ID',
          `Requested case ID "${String(id)}" does not exist in the provided corpus.`,
          EXIT_CODES.ERROR,
        );
      }
      idSet.add(id);
    }
  }

  // Snapshot canonical immutable copies of all validated cases (ILAB-03)
  let selected: CorpusCase[] = sortCasesDeterministically(
    cases.map((c) => JSON.parse(canonicalJsonStringify(c)) as CorpusCase),
  );
  if (categorySet && categorySet.size > 0) {
    selected = selected.filter((c) => categorySet.has(c.category));
  }
  if (idSet && idSet.size > 0) {
    selected = selected.filter((c) => idSet.has(c.id));
  }

  // Unconditionally enforce zero-required-cases error in Packet 01 (ILAB-01)
  const requiredSelectedCount = selected.filter(isRequiredCase).length;
  if (requiredSelectedCount === 0) {
    throw new IndicLabError(
      'ZERO_REQUIRED_CASES_SELECTED',
      'Zero required cases were selected for execution.',
      EXIT_CODES.ERROR,
    );
  }

  const normalizedAdapterUnicode =
    validAdapter.unicodeVersion != null
      ? normalizeUnicodeVersion(validAdapter.unicodeVersion)
      : null;

  const capabilitySet = new Set(validAdapter.capabilities);
  const results: CaseResult[] = [];

  for (const snapshotCase of selected) {
    if (options.signal?.aborted) {
      throw new IndicLabError(
        'INTERRUPTED',
        'Run interrupted during case execution.',
        EXIT_CODES.INTERRUPTED,
      );
    }

    const decoded = decodeScalars(snapshotCase.scalars);
    const caseDigest = computeCaseDigest(snapshotCase);
    const required = isRequiredCase(snapshotCase);

    let verdict: Verdict;
    let message: string | undefined;
    let actual: Record<string, unknown> | undefined;
    let observations: Record<string, unknown> | undefined;

    if (!capabilitySet.has(snapshotCase.category)) {
      verdict = 'unsupported';
      message = `Adapter "${validAdapter.id}" does not declare capability "${snapshotCase.category}".`;
    } else if (required && snapshotCase.category === 'grapheme') {
      // ILAB-02: Bind required grapheme oracle version strictly to case.expected.unicode
      const oracleUnicode = normalizeUnicodeVersion(snapshotCase.expected.unicode)!;
      if (normalizedAdapterUnicode === null) {
        verdict = 'version-mismatch';
        message = `Grapheme fixture requires Unicode ${oracleUnicode}, but adapter declared unknown Unicode version.`;
      } else if (normalizedAdapterUnicode !== oracleUnicode) {
        verdict = 'version-mismatch';
        message = `Grapheme fixture requires Unicode ${oracleUnicode}, but adapter declared Unicode ${normalizedAdapterUnicode}.`;
      } else if (
        normalizedStrictProfile !== null &&
        normalizedStrictProfile !== oracleUnicode
      ) {
        verdict = 'version-mismatch';
        message = `Requested strictProfile ${normalizedStrictProfile} contradicts grapheme fixture oracle Unicode ${oracleUnicode}.`;
      } else {
        const res = await executeIsolatedProbe(
          validAdapter,
          snapshotCase,
          decoded,
          limits,
          options.signal,
        );
        verdict = res.verdict;
        message = res.message;
        actual = res.actual;
        observations = res.observations;
      }
    } else if (required && snapshotCase.oracle === 'standard-candidate') {
      // Standard-candidate normalization requires a declared Unicode version
      // and must match strictProfile if requested (ILAB-02).
      if (normalizedAdapterUnicode === null) {
        verdict = 'version-mismatch';
        message = `Standard-candidate "${snapshotCase.category}" fixture requires a declared adapter Unicode version (got unknown).`;
      } else if (
        normalizedStrictProfile !== null &&
        normalizedAdapterUnicode !== normalizedStrictProfile
      ) {
        verdict = 'version-mismatch';
        message = `Strict profile ${normalizedStrictProfile} required, but adapter declared Unicode ${normalizedAdapterUnicode}.`;
      } else {
        const res = await executeIsolatedProbe(
          validAdapter,
          snapshotCase,
          decoded,
          limits,
          options.signal,
        );
        verdict = res.verdict;
        message = res.message;
        actual = res.actual;
        observations = res.observations;
      }
    } else if (
      required &&
      normalizedStrictProfile !== null &&
      normalizedAdapterUnicode !== normalizedStrictProfile
    ) {
      // App-policy checks have no implicit Unicode version requirement, but
      // an explicitly requested strict profile must still match the adapter.
      verdict = 'version-mismatch';
      message = `Strict profile ${normalizedStrictProfile} required, but adapter declared Unicode ${normalizedAdapterUnicode ?? 'unknown'}.`;
    } else {
      const res = await executeIsolatedProbe(
        validAdapter,
        snapshotCase,
        decoded,
        limits,
        options.signal,
      );
      verdict = res.verdict;
      message = res.message;
      actual = res.actual;
      observations = res.observations;
    }

    // Re-check cancellation after every iteration (including final iteration, ILAB-12)
    if (options.signal?.aborted) {
      throw new IndicLabError(
        'INTERRUPTED',
        'Run interrupted during case execution.',
        EXIT_CODES.INTERRUPTED,
      );
    }

    results.push({
      id: snapshotCase.id,
      revision: snapshotCase.revision,
      category: snapshotCase.category,
      oracle: snapshotCase.oracle,
      required,
      review: snapshotCase.review,
      requiresNativeReview: snapshotCase.requiresNativeReview,
      caseDigest,
      verdict,
      scalarCount: decoded.scalarCount,
      utf16Length: decoded.utf16Length,
      utf8ByteLength: decoded.utf8ByteLength,
      ...(message !== undefined ? { message } : {}),
      ...(snapshotCase.expected !== null
        ? { expected: JSON.parse(canonicalJsonStringify(snapshotCase.expected)) as CorpusCase['expected'] }
        : {}),
      ...(actual !== undefined ? { actual } : {}),
      ...(observations !== undefined ? { observations } : {}),
    });
  }

  const counts: Record<Verdict, number> = {
    pass: 0,
    fail: 0,
    observation: 0,
    'needs-review': 0,
    unsupported: 0,
    'version-mismatch': 0,
    error: 0,
  };

  let requiredCases = 0;
  let optionalCases = 0;
  let requiredPassed = 0;
  let requiredFailed = 0;
  let requiredIncomplete = 0;
  let anyError = false;

  for (const r of results) {
    counts[r.verdict]++;
    if (r.verdict === 'error') anyError = true;
    if (r.required) {
      requiredCases++;
      if (r.verdict === 'pass') requiredPassed++;
      else if (r.verdict === 'fail') requiredFailed++;
      else requiredIncomplete++;
    } else {
      optionalCases++;
    }
  }

  // Exit code precedence: 2 > 1 > 0
  let exitCode: ExitCode;
  if (anyError || requiredIncomplete > 0) {
    exitCode = EXIT_CODES.ERROR;
  } else if (requiredFailed > 0) {
    exitCode = EXIT_CODES.FAIL;
  } else {
    exitCode = EXIT_CODES.PASS;
  }

  const corpusDigest =
    options.corpusDigest ?? sha256Hex(canonicalJsonStringify(selected));

  const body: ReportBody = {
    reportVersion: 1,
    toolVersion: TOOL_VERSION,
    mode,
    profile,
    corpusDigest,
    reviewDisclaimer:
      'SEED DRAFT MODE: Candidate fixtures are unreviewed (0 native-speaker approvals) and do not constitute standards conformance or production approval.',
    adapter: {
      id: validAdapter.id,
      version: validAdapter.version,
      capabilities: [...validAdapter.capabilities],
      unicodeVersion: normalizedAdapterUnicode,
      environment: { ...validAdapter.environment },
    },
    strictProfile: normalizedStrictProfile,
    summary: {
      totalCases: results.length,
      requiredCases,
      optionalCases,
      requiredPassed,
      requiredFailed,
      requiredIncomplete,
      countsByVerdict: counts as VerdictCounts,
    },
    exitCode,
    results,
  };

  const bodyDigest = sha256Hex(canonicalJsonStringify(body));

  return {
    generatedAt: new Date().toISOString(),
    body,
    bodyDigest,
  };
}

async function executeIsolatedProbe(
  adapter: Adapter,
  snapshotCase: CorpusCase,
  decoded: DecodedText,
  limits: SecurityLimits,
  signal?: AbortSignal,
): Promise<{
  verdict: Verdict;
  message?: string;
  actual?: Record<string, unknown>;
  observations?: Record<string, unknown>;
}> {
  // Pass deep-frozen independent clones to adapter so it cannot mutate the
  // evaluator's snapshot or expected oracle (ILAB-03).
  const frozenCase = deepFreeze(
    JSON.parse(canonicalJsonStringify(snapshotCase)) as CorpusCase,
  );
  const frozenDecoded = deepFreeze({
    scalars: [...decoded.scalars],
    codePoints: [...decoded.codePoints],
    text: decoded.text,
    scalarCount: decoded.scalarCount,
    utf16Length: decoded.utf16Length,
    utf8ByteLength: decoded.utf8ByteLength,
    scalarToUtf16: [...decoded.scalarToUtf16],
    scalarToUtf8: [...decoded.scalarToUtf8],
  });

  try {
    const rawResult = await adapter.probe(frozenCase, frozenDecoded, signal);
    if (signal?.aborted) {
      throw new IndicLabError(
        'INTERRUPTED',
        'Run interrupted during probe.',
        EXIT_CODES.INTERRUPTED,
      );
    }
    const shapeCheck = validateProbeResultShape(rawResult, limits);
    if (!shapeCheck.ok) {
      return { verdict: 'error', message: shapeCheck.message };
    }
    const evaluated = evaluateProbe(snapshotCase, shapeCheck.validated);
    return {
      verdict: evaluated.verdict,
      message: evaluated.message,
      actual: evaluated.actual,
      observations: shapeCheck.validated.observations,
    };
  } catch (err) {
    if (
      signal?.aborted ||
      (err instanceof IndicLabError && err.exitCode === EXIT_CODES.INTERRUPTED)
    ) {
      throw new IndicLabError(
        'INTERRUPTED',
        'Run interrupted during probe.',
        EXIT_CODES.INTERRUPTED,
      );
    }
    return {
      verdict: 'error',
      message: err instanceof Error ? err.message : String(err),
    };
  }
}
