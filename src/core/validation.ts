import {
  ALL_VERDICTS,
  DEFAULT_SECURITY_LIMITS,
  EXIT_CODES,
  OBSERVATION_CATEGORIES,
  ORACLE_KINDS,
  PROBE_CATEGORIES,
  PROFILE_METADATA,
  SUPPORTED_MANIFEST_VERSION,
  SUPPORTED_PROFILES,
  SUPPORTED_SCHEMA_VERSION,
  VALID_VERDICTS,
  type CaseResult,
  type CorpusCase,
  type CorpusManifest,
  type ExitCode,
  type ProbeCategory,
  type RunReport,
  type SecurityLimits,
  type SupportedProfile,
  type ValidatedCorpus,
  type ValidationIssue,
  type ValidationResult,
  type Verdict,
} from './types.js';
import { assertNoForbiddenKeys, hasUnpairedSurrogate } from './security.js';
import { canonicalJsonStringify, sha256Hex } from './canonical.js';
import { decodeScalars, parseScalarHex } from './scalars.js';

const CASE_ID_PATTERN = /^[A-Z]{3}-[0-9]{3}$/;
const HTTPS_URL_PATTERN = /^https:\/\//;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;
const ISO_8601_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const UNICODE_VERSION_PATTERN = /^(\d+)\.(\d+)(?:\.(\d+))?$/;

const ROOT_ALLOWED_KEYS = new Set([
  'schemaVersion',
  'profile',
  'status',
  'cases',
]);

const CASE_ALLOWED_KEYS = new Set([
  'id',
  'revision',
  'category',
  'scalars',
  'purpose',
  'source',
  'oracle',
  'expected',
  'review',
  'requiresNativeReview',
  'license',
]);

const MANIFEST_ROOT_ALLOWED_KEYS = new Set([
  'manifestVersion',
  'corpusRelease',
  'schemaVersion',
  'mode',
  'reviewed',
  'packs',
]);

const MANIFEST_PACK_ALLOWED_KEYS = new Set([
  'profile',
  'language',
  'script',
  'status',
  'file',
  'sha256',
  'caseCount',
  'reviewedCaseCount',
  'nativeReviewerApprovals',
  'unicodeProfile',
  'license',
  'upstreamSources',
]);

const VALID_CATEGORIES = new Set<string>(PROBE_CATEGORIES);
const VALID_ORACLES = new Set<string>(ORACLE_KINDS);
const VALID_PROFILES = new Set<string>(SUPPORTED_PROFILES);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Counts Unicode code points (matching JSON Schema Draft 2020-12 minLength/maxLength),
 * rather than UTF-16 code units (ILAB-09).
 */
export function codePointLength(str: string): number {
  let count = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (
      code >= 0xd800 &&
      code <= 0xdbff &&
      i + 1 < str.length
    ) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        i++;
      }
    }
    count++;
  }
  return count;
}

/**
 * Normalizes a Unicode version string (e.g. "18.0" -> "18.0.0", "18.0.0" -> "18.0.0").
 * Returns null if invalid.
 */
export function normalizeUnicodeVersion(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const m = UNICODE_VERSION_PATTERN.exec(raw.trim());
  if (!m) return null;
  const major = Number.parseInt(m[1]!, 10);
  const minor = Number.parseInt(m[2]!, 10);
  const patch = m[3] !== undefined ? Number.parseInt(m[3], 10) : 0;
  if (
    !Number.isInteger(major) ||
    !Number.isInteger(minor) ||
    !Number.isInteger(patch) ||
    major < 0 ||
    minor < 0 ||
    patch < 0
  ) {
    return null;
  }
  return `${major}.${minor}.${patch}`;
}

function checkExtraKeys(
  obj: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  basePath: string,
  errors: ValidationIssue[],
): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      errors.push({
        code: 'ADDITIONAL_PROPERTY',
        path: `${basePath}.${key}`,
        message: `Unexpected property "${key}".`,
      });
    }
  }
}

function validateScalarsArray(
  val: unknown,
  fieldPath: string,
  maxScalars: number,
  errors: ValidationIssue[],
): string[] | null {
  if (!Array.isArray(val)) {
    errors.push({
      code: 'INVALID_TYPE',
      path: fieldPath,
      message: 'Expected an array of scalar hex strings.',
    });
    return null;
  }
  if (val.length > maxScalars) {
    errors.push({
      code: 'MAX_SCALARS_EXCEEDED',
      path: fieldPath,
      message: `Scalar array length (${val.length}) exceeds maximum (${maxScalars}).`,
    });
    return null;
  }

  let ok = true;
  const out: string[] = [];
  for (let i = 0; i < val.length; i++) {
    const item: unknown = val[i];
    if (typeof item !== 'string') {
      errors.push({
        code: 'INVALID_SCALAR_HEX',
        path: `${fieldPath}[${i}]`,
        message: 'Scalar entry must be a string.',
      });
      ok = false;
      continue;
    }
    try {
      parseScalarHex(item);
      out.push(item);
    } catch (err) {
      const code =
        err instanceof Error && 'code' in err && typeof err.code === 'string'
          ? err.code
          : 'INVALID_SCALAR_HEX';
      errors.push({
        code,
        path: `${fieldPath}[${i}]`,
        message: err instanceof Error ? err.message : String(err),
      });
      ok = false;
    }
  }
  return ok ? out : null;
}

/**
 * Validates a single CorpusCase entry (used by both validateCorpus and runCases
 * to enforce runtime boundaries against JS callers, ILAB-01).
 */
export function validateCaseEntry(
  c: unknown,
  basePath: string,
  seenIds: Set<string>,
  effectiveLimits: SecurityLimits,
  errors: ValidationIssue[],
): void {
  if (!isPlainObject(c)) {
    errors.push({
      code: 'INVALID_TYPE',
      path: basePath,
      message: 'Case entry must be an object.',
    });
    return;
  }

  checkExtraKeys(c, CASE_ALLOWED_KEYS, basePath, errors);

  // id
  if (typeof c.id !== 'string' || !CASE_ID_PATTERN.test(c.id)) {
    errors.push({
      code: 'INVALID_CASE_ID',
      path: `${basePath}.id`,
      message: `Invalid case id "${String(c.id)}"; expected pattern ^[A-Z]{3}-[0-9]{3}$.`,
    });
  } else if (seenIds.has(c.id)) {
    errors.push({
      code: 'DUPLICATE_CASE_ID',
      path: `${basePath}.id`,
      message: `Duplicate case id "${c.id}".`,
    });
  } else {
    seenIds.add(c.id);
  }

  // revision
  if (c.revision !== 1) {
    errors.push({
      code: 'UNSUPPORTED_REVISION',
      path: `${basePath}.revision`,
      message: `Unsupported case revision "${String(c.revision)}"; expected 1.`,
    });
  }

  // category
  const categoryValid =
    typeof c.category === 'string' && VALID_CATEGORIES.has(c.category);
  if (!categoryValid) {
    errors.push({
      code: 'INVALID_CATEGORY',
      path: `${basePath}.category`,
      message: `Invalid category "${String(c.category)}".`,
    });
  }

  // scalars
  const validatedScalars = validateScalarsArray(
    c.scalars,
    `${basePath}.scalars`,
    effectiveLimits.maxScalarsPerCase,
    errors,
  );

  // purpose (Unicode code point length per JSON Schema Draft 2020-12, ILAB-09)
  if (typeof c.purpose !== 'string') {
    errors.push({
      code: 'INVALID_PURPOSE',
      path: `${basePath}.purpose`,
      message: 'Case "purpose" must be a string.',
    });
  } else if (hasUnpairedSurrogate(c.purpose)) {
    errors.push({
      code: 'INVALID_UTF8',
      path: `${basePath}.purpose`,
      message: 'Case "purpose" contains an unpaired UTF-16 surrogate.',
    });
  } else {
    const cpLen = codePointLength(c.purpose);
    if (cpLen < 1 || cpLen > 512) {
      errors.push({
        code: 'INVALID_PURPOSE',
        path: `${basePath}.purpose`,
        message: `Case "purpose" code point length (${cpLen}) must be in [1, 512].`,
      });
    }
  }

  // source (Unicode code point length <= 1024, ILAB-09)
  if (typeof c.source !== 'string') {
    errors.push({
      code: 'INVALID_SOURCE',
      path: `${basePath}.source`,
      message: 'Case "source" must be an https:// URL string.',
    });
  } else if (hasUnpairedSurrogate(c.source)) {
    errors.push({
      code: 'INVALID_UTF8',
      path: `${basePath}.source`,
      message: 'Case "source" contains an unpaired UTF-16 surrogate.',
    });
  } else if (!HTTPS_URL_PATTERN.test(c.source) || codePointLength(c.source) > 1024) {
    errors.push({
      code: 'INVALID_SOURCE',
      path: `${basePath}.source`,
      message: 'Case "source" must be an https:// URL of code point length <= 1024.',
    });
  } else {
    try {
      const u = new URL(c.source);
      if (u.protocol !== 'https:' || u.hostname.length === 0) {
        throw new Error('Missing hostname');
      }
    } catch {
      errors.push({
        code: 'INVALID_SOURCE',
        path: `${basePath}.source`,
        message: 'Case "source" must be a syntactically valid https:// URL with a hostname.',
      });
    }
  }

  // oracle
  if (typeof c.oracle !== 'string' || !VALID_ORACLES.has(c.oracle)) {
    errors.push({
      code: 'INVALID_ORACLE',
      path: `${basePath}.oracle`,
      message: `Invalid oracle "${String(c.oracle)}".`,
    });
  }

  // review (Packet 01 candidate-only schema; never accept caller-supplied 'approved')
  if (c.review !== 'candidate') {
    errors.push({
      code: 'INVALID_REVIEW_STATUS',
      path: `${basePath}.review`,
      message: `Invalid review status "${String(c.review)}"; schema v1 candidate seed requires "candidate".`,
    });
  }

  // requiresNativeReview
  if (typeof c.requiresNativeReview !== 'boolean') {
    errors.push({
      code: 'INVALID_TYPE',
      path: `${basePath}.requiresNativeReview`,
      message: '"requiresNativeReview" must be a boolean.',
    });
  }

  // license
  if (c.license !== 'CC0-1.0-proposed') {
    errors.push({
      code: 'INVALID_LICENSE',
      path: `${basePath}.license`,
      message: `Invalid license "${String(c.license)}"; expected "CC0-1.0-proposed".`,
    });
  }

  // expected type check
  if (c.expected !== null && !isPlainObject(c.expected)) {
    errors.push({
      code: 'INVALID_EXPECTED',
      path: `${basePath}.expected`,
      message: '"expected" must be an object or null.',
    });
    return;
  }

  if (!categoryValid) return;
  const cat = c.category as ProbeCategory;

  if (cat === 'normalization') {
    if (c.oracle !== 'standard-candidate') {
      errors.push({
        code: 'ORACLE_CATEGORY_MISMATCH',
        path: `${basePath}.oracle`,
        message: 'Normalization cases require oracle "standard-candidate".',
      });
    }
    if (!isPlainObject(c.expected)) {
      errors.push({
        code: 'INVALID_EXPECTED',
        path: `${basePath}.expected`,
        message: 'Normalization cases require an expected object.',
      });
    } else {
      checkExtraKeys(
        c.expected,
        new Set(['form', 'scalars']),
        `${basePath}.expected`,
        errors,
      );
      if (c.expected.form !== 'NFC') {
        errors.push({
          code: 'UNSUPPORTED_NORMALIZATION_FORM',
          path: `${basePath}.expected.form`,
          message: `Unsupported normalization form "${String(c.expected.form)}"; schema v1 expects "NFC".`,
        });
      }
      validateScalarsArray(
        c.expected.scalars,
        `${basePath}.expected.scalars`,
        effectiveLimits.maxScalarsPerCase,
        errors,
      );
    }
  } else if (cat === 'grapheme') {
    if (c.oracle !== 'standard-candidate') {
      errors.push({
        code: 'ORACLE_CATEGORY_MISMATCH',
        path: `${basePath}.oracle`,
        message: 'Grapheme cases require oracle "standard-candidate".',
      });
    }
    if (!isPlainObject(c.expected)) {
      errors.push({
        code: 'INVALID_EXPECTED',
        path: `${basePath}.expected`,
        message: 'Grapheme cases require an expected object.',
      });
    } else {
      checkExtraKeys(
        c.expected,
        new Set(['unicode', 'scalarBoundaries']),
        `${basePath}.expected`,
        errors,
      );
      if (c.expected.unicode !== '18.0.0') {
        errors.push({
          code: 'UNSUPPORTED_UNICODE_VERSION',
          path: `${basePath}.expected.unicode`,
          message: `Unsupported grapheme expected unicode "${String(c.expected.unicode)}"; expected "18.0.0".`,
        });
      }
      const bounds = c.expected.scalarBoundaries;
      if (
        !Array.isArray(bounds) ||
        bounds.length < 1 ||
        bounds.length > effectiveLimits.maxScalarsPerCase + 1
      ) {
        errors.push({
          code: 'INVALID_BOUNDARIES',
          path: `${basePath}.expected.scalarBoundaries`,
          message: 'scalarBoundaries must be a non-empty array of integers.',
        });
      } else {
        let prev = -1;
        let boundsOk = true;
        for (let j = 0; j < bounds.length; j++) {
          const b: unknown = bounds[j];
          if (
            typeof b !== 'number' ||
            !Number.isInteger(b) ||
            b < 0 ||
            b > effectiveLimits.maxScalarsPerCase
          ) {
            errors.push({
              code: 'INVALID_BOUNDARY_VALUE',
              path: `${basePath}.expected.scalarBoundaries[${j}]`,
              message: `Boundary "${String(b)}" must be an integer in [0, ${effectiveLimits.maxScalarsPerCase}].`,
            });
            boundsOk = false;
            continue;
          }
          if (b <= prev) {
            errors.push({
              code: 'NON_ASCENDING_BOUNDARIES',
              path: `${basePath}.expected.scalarBoundaries[${j}]`,
              message: `Boundaries must be strictly ascending without duplicates (got ${b} after ${prev}).`,
            });
            boundsOk = false;
          }
          prev = b;
        }
        if (boundsOk && validatedScalars !== null) {
          if (bounds[0] !== 0) {
            errors.push({
              code: 'INVALID_BOUNDARY_START',
              path: `${basePath}.expected.scalarBoundaries[0]`,
              message: `scalarBoundaries must start at 0 (got ${String(bounds[0])}).`,
            });
          }
          const last = bounds[bounds.length - 1];
          if (last !== validatedScalars.length) {
            errors.push({
              code: 'INVALID_BOUNDARY_END',
              path: `${basePath}.expected.scalarBoundaries`,
              message: `scalarBoundaries must end at scalar count ${validatedScalars.length} (got ${String(last)}).`,
            });
          }
        }
      }
    }
  } else if (cat === 'truncation') {
    if (c.oracle !== 'policy-candidate') {
      errors.push({
        code: 'ORACLE_CATEGORY_MISMATCH',
        path: `${basePath}.oracle`,
        message: 'Truncation cases require oracle "policy-candidate".',
      });
    }
    if (!isPlainObject(c.expected)) {
      errors.push({
        code: 'INVALID_EXPECTED',
        path: `${basePath}.expected`,
        message: 'Truncation cases require an expected object.',
      });
    } else {
      checkExtraKeys(
        c.expected,
        new Set(['unit', 'budget', 'scalars']),
        `${basePath}.expected`,
        errors,
      );
      if (c.expected.unit !== 'utf8') {
        errors.push({
          code: 'UNSUPPORTED_TRUNCATION_UNIT',
          path: `${basePath}.expected.unit`,
          message: `Unsupported truncation unit "${String(c.expected.unit)}"; schema v1 expects "utf8".`,
        });
      }
      const budget = c.expected.budget;
      const budgetValid =
        typeof budget === 'number' && Number.isInteger(budget) && budget >= 0;
      if (!budgetValid) {
        errors.push({
          code: 'INVALID_TRUNCATION_BUDGET',
          path: `${basePath}.expected.budget`,
          message: 'Truncation budget must be a non-negative integer.',
        });
      }
      const expectedScalars = validateScalarsArray(
        c.expected.scalars,
        `${basePath}.expected.scalars`,
        effectiveLimits.maxScalarsPerCase,
        errors,
      );
      if (
        budgetValid &&
        validatedScalars !== null &&
        expectedScalars !== null
      ) {
        const isPrefix =
          expectedScalars.length <= validatedScalars.length &&
          expectedScalars.every((s, idx) => s === validatedScalars[idx]);
        if (!isPrefix) {
          errors.push({
            code: 'TRUNCATION_NOT_PREFIX',
            path: `${basePath}.expected.scalars`,
            message: 'Truncation expected.scalars must be a prefix of case.scalars.',
          });
        }
        const decodedOut = decodeScalars(expectedScalars);
        if (decodedOut.utf8ByteLength > budget) {
          errors.push({
            code: 'TRUNCATION_EXCEEDS_BUDGET',
            path: `${basePath}.expected.scalars`,
            message: `Truncation expected UTF-8 byte length (${decodedOut.utf8ByteLength}) exceeds budget (${budget}).`,
          });
        }
      }
    }
  } else if (OBSERVATION_CATEGORIES.has(cat)) {
    if (c.oracle !== 'observation') {
      errors.push({
        code: 'ORACLE_CATEGORY_MISMATCH',
        path: `${basePath}.oracle`,
        message: `Category "${cat}" requires oracle "observation".`,
      });
    }
    if (c.expected !== null) {
      errors.push({
        code: 'INVALID_EXPECTED',
        path: `${basePath}.expected`,
        message: `Category "${cat}" requires expected to be null.`,
      });
    }
    if (c.requiresNativeReview !== true) {
      errors.push({
        code: 'NATIVE_REVIEW_REQUIRED',
        path: `${basePath}.requiresNativeReview`,
        message: `Category "${cat}" requires requiresNativeReview to be true.`,
      });
    }
  }
}

/**
 * Validates a corpus object against schemas/fixture.schema.json (Draft 2020-12)
 * AND enforces semantic invariants.
 */
export function validateCorpus(
  raw: unknown,
  limits: Partial<SecurityLimits> = {},
): ValidationResult {
  const effectiveLimits: SecurityLimits = {
    ...DEFAULT_SECURITY_LIMITS,
    ...limits,
  };
  const errors: ValidationIssue[] = [];

  try {
    assertNoForbiddenKeys(raw, effectiveLimits.maxJsonDepth);
  } catch (err) {
    const code =
      err instanceof Error && 'code' in err && typeof err.code === 'string'
        ? err.code
        : 'SECURITY_VIOLATION';
    return {
      valid: false,
      errors: [
        {
          code,
          path: '$',
          message: err instanceof Error ? err.message : String(err),
        },
      ],
    };
  }

  if (!isPlainObject(raw)) {
    return {
      valid: false,
      errors: [
        {
          code: 'INVALID_TYPE',
          path: '$',
          message: 'Corpus root must be a JSON object.',
        },
      ],
    };
  }

  checkExtraKeys(raw, ROOT_ALLOWED_KEYS, '$', errors);

  if (raw.schemaVersion !== SUPPORTED_SCHEMA_VERSION) {
    errors.push({
      code: 'UNSUPPORTED_SCHEMA_VERSION',
      path: '$.schemaVersion',
      message: `Unsupported schemaVersion "${String(raw.schemaVersion)}"; expected ${SUPPORTED_SCHEMA_VERSION}.`,
    });
  }

  if (typeof raw.profile !== 'string' || !VALID_PROFILES.has(raw.profile)) {
    errors.push({
      code: 'UNSUPPORTED_PROFILE',
      path: '$.profile',
      message: `Unsupported profile "${String(raw.profile)}"; supported: ${SUPPORTED_PROFILES.join(', ')}.`,
    });
  }

  if (raw.status !== 'candidate') {
    errors.push({
      code: 'UNSUPPORTED_CORPUS_STATUS',
      path: '$.status',
      message: `Invalid corpus status "${String(raw.status)}"; schema v1 candidate seed requires "candidate" (no reviewed stable corpus exists yet).`,
    });
  }

  if (!Array.isArray(raw.cases)) {
    errors.push({
      code: 'INVALID_TYPE',
      path: '$.cases',
      message: 'Corpus "cases" must be an array.',
    });
    return { valid: false, errors };
  }

  if (raw.cases.length < 1) {
    errors.push({
      code: 'EMPTY_CORPUS',
      path: '$.cases',
      message: 'Corpus must contain at least 1 case.',
    });
  }

  if (raw.cases.length > effectiveLimits.maxCases) {
    errors.push({
      code: 'MAX_CASES_EXCEEDED',
      path: '$.cases',
      message: `Case count (${raw.cases.length}) exceeds maximum (${effectiveLimits.maxCases}).`,
    });
    return { valid: false, errors };
  }

  const seenIds = new Set<string>();
  for (let i = 0; i < raw.cases.length; i++) {
    validateCaseEntry(raw.cases[i], `$.cases[${i}]`, seenIds, effectiveLimits, errors);
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    corpus: raw as unknown as ValidatedCorpus,
  };
}

/**
 * Strictly validates candidate-only corpus/manifest.json (ILAB-04).
 * Rejects extra/missing keys, contradictory review/stable claims,
 * language/script/profile mismatches, and duplicate pack entries.
 */
export function validateManifest(
  raw: unknown,
  limits: Partial<SecurityLimits> = {},
): { valid: boolean; errors: readonly ValidationIssue[]; manifest?: CorpusManifest } {
  const effectiveLimits: SecurityLimits = {
    ...DEFAULT_SECURITY_LIMITS,
    ...limits,
  };
  const errors: ValidationIssue[] = [];

  try {
    assertNoForbiddenKeys(raw, effectiveLimits.maxJsonDepth);
  } catch (err) {
    return {
      valid: false,
      errors: [
        {
          code: 'PROTOTYPE_POLLUTION_KEY',
          path: '$',
          message: err instanceof Error ? err.message : String(err),
        },
      ],
    };
  }

  if (!isPlainObject(raw)) {
    return {
      valid: false,
      errors: [{ code: 'INVALID_TYPE', path: '$', message: 'Manifest must be an object.' }],
    };
  }

  checkExtraKeys(raw, MANIFEST_ROOT_ALLOWED_KEYS, '$', errors);

  if (raw.manifestVersion !== SUPPORTED_MANIFEST_VERSION) {
    errors.push({
      code: 'UNSUPPORTED_MANIFEST_VERSION',
      path: '$.manifestVersion',
      message: `Unsupported manifestVersion "${String(raw.manifestVersion)}".`,
    });
  }
  if (raw.schemaVersion !== SUPPORTED_SCHEMA_VERSION) {
    errors.push({
      code: 'UNSUPPORTED_SCHEMA_VERSION',
      path: '$.schemaVersion',
      message: `Unsupported schemaVersion "${String(raw.schemaVersion)}".`,
    });
  }
  if (
    typeof raw.corpusRelease !== 'string' ||
    codePointLength(raw.corpusRelease) < 1 ||
    codePointLength(raw.corpusRelease) > 128
  ) {
    errors.push({
      code: 'INVALID_MANIFEST',
      path: '$.corpusRelease',
      message: 'corpusRelease must be a non-empty string (<= 128 code points).',
    });
  }
  if (raw.mode !== 'candidate') {
    errors.push({
      code: 'INVALID_MANIFEST_MODE',
      path: '$.mode',
      message: `Candidate manifest mode must be "candidate" (got "${String(raw.mode)}").`,
    });
  }
  if (raw.reviewed !== false) {
    errors.push({
      code: 'INVALID_MANIFEST_REVIEW',
      path: '$.reviewed',
      message: `Candidate manifest reviewed flag must be false (got "${String(raw.reviewed)}").`,
    });
  }

  if (!Array.isArray(raw.packs) || raw.packs.length < 1 || raw.packs.length > 100) {
    errors.push({
      code: 'INVALID_MANIFEST',
      path: '$.packs',
      message: 'packs must be a non-empty array (1..100 entries).',
    });
  } else {
    const seenProfiles = new Set<string>();
    const seenFiles = new Set<string>();

    for (let i = 0; i < raw.packs.length; i++) {
      const p: unknown = raw.packs[i];
      const base = `$.packs[${i}]`;
      if (!isPlainObject(p)) {
        errors.push({ code: 'INVALID_TYPE', path: base, message: 'Pack entry must be an object.' });
        continue;
      }

      checkExtraKeys(p, MANIFEST_PACK_ALLOWED_KEYS, base, errors);

      const profileValid =
        typeof p.profile === 'string' && VALID_PROFILES.has(p.profile);
      if (!profileValid) {
        errors.push({
          code: 'UNSUPPORTED_PROFILE',
          path: `${base}.profile`,
          message: `Unsupported profile "${String(p.profile)}".`,
        });
      } else {
        if (seenProfiles.has(p.profile as string)) {
          errors.push({
            code: 'DUPLICATE_PACK_PROFILE',
            path: `${base}.profile`,
            message: `Duplicate pack profile "${p.profile as string}".`,
          });
        } else {
          seenProfiles.add(p.profile as string);
        }
        const meta = PROFILE_METADATA[p.profile as SupportedProfile];
        if (p.language !== meta.language) {
          errors.push({
            code: 'MANIFEST_LANGUAGE_MISMATCH',
            path: `${base}.language`,
            message: `Pack language "${String(p.language)}" does not match profile "${p.profile as string}" (expected "${meta.language}").`,
          });
        }
        if (p.script !== meta.script) {
          errors.push({
            code: 'MANIFEST_SCRIPT_MISMATCH',
            path: `${base}.script`,
            message: `Pack script "${String(p.script)}" does not match profile "${p.profile as string}" (expected "${meta.script}").`,
          });
        }
      }

      if (p.status !== 'candidate') {
        errors.push({
          code: 'INVALID_PACK_STATUS',
          path: `${base}.status`,
          message: `Candidate pack status must be "candidate" (got "${String(p.status)}").`,
        });
      }

      if (
        typeof p.file !== 'string' ||
        p.file.length === 0 ||
        p.file.length > 255 ||
        p.file.includes('..') ||
        p.file.includes('/') ||
        p.file.includes('\\') ||
        p.file.includes('\0')
      ) {
        errors.push({
          code: 'INVALID_PACK_FILE',
          path: `${base}.file`,
          message: 'Pack file must be a safe basename without path separators.',
        });
      } else if (seenFiles.has(p.file)) {
        errors.push({
          code: 'DUPLICATE_PACK_FILE',
          path: `${base}.file`,
          message: `Duplicate pack file "${p.file}".`,
        });
      } else {
        seenFiles.add(p.file);
      }

      if (typeof p.sha256 !== 'string' || !SHA256_HEX_PATTERN.test(p.sha256)) {
        errors.push({
          code: 'INVALID_SHA256',
          path: `${base}.sha256`,
          message: 'Pack sha256 must be a 64-character lowercase hex digest.',
        });
      }

      if (
        typeof p.caseCount !== 'number' ||
        !Number.isInteger(p.caseCount) ||
        p.caseCount < 1 ||
        p.caseCount > effectiveLimits.maxCases
      ) {
        errors.push({
          code: 'INVALID_MANIFEST',
          path: `${base}.caseCount`,
          message: `caseCount must be an integer in [1, ${effectiveLimits.maxCases}].`,
        });
      }

      if (p.reviewedCaseCount !== 0) {
        errors.push({
          code: 'INVALID_MANIFEST_REVIEW',
          path: `${base}.reviewedCaseCount`,
          message: `Candidate reviewedCaseCount must be 0 (got "${String(p.reviewedCaseCount)}").`,
        });
      }

      if (p.nativeReviewerApprovals !== 0) {
        errors.push({
          code: 'INVALID_MANIFEST_REVIEW',
          path: `${base}.nativeReviewerApprovals`,
          message: `Candidate nativeReviewerApprovals must be 0 (got "${String(p.nativeReviewerApprovals)}").`,
        });
      }

      if (p.unicodeProfile !== '18.0.0') {
        errors.push({
          code: 'UNSUPPORTED_UNICODE_VERSION',
          path: `${base}.unicodeProfile`,
          message: `Unsupported unicodeProfile "${String(p.unicodeProfile)}"; expected "18.0.0".`,
        });
      }

      if (p.license !== 'CC0-1.0-proposed') {
        errors.push({
          code: 'INVALID_LICENSE',
          path: `${base}.license`,
          message: `Invalid pack license "${String(p.license)}"; expected "CC0-1.0-proposed".`,
        });
      }

      if (!Array.isArray(p.upstreamSources) || p.upstreamSources.length !== 0) {
        errors.push({
          code: 'INVALID_UPSTREAM_SOURCES',
          path: `${base}.upstreamSources`,
          message: 'Candidate upstreamSources must be an empty array [].',
        });
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }
  return { valid: true, errors: [], manifest: raw as unknown as CorpusManifest };
}

const REPORT_ROOT_KEYS = new Set(['generatedAt', 'bodyDigest', 'body']);
const REPORT_BODY_KEYS = new Set([
  'reportVersion',
  'toolVersion',
  'mode',
  'profile',
  'corpusDigest',
  'reviewDisclaimer',
  'adapter',
  'strictProfile',
  'summary',
  'exitCode',
  'results',
]);
const REPORT_ADAPTER_KEYS = new Set([
  'id',
  'version',
  'capabilities',
  'unicodeVersion',
  'environment',
]);
const REPORT_SUMMARY_KEYS = new Set([
  'totalCases',
  'requiredCases',
  'optionalCases',
  'requiredPassed',
  'requiredFailed',
  'requiredIncomplete',
  'countsByVerdict',
]);
const REPORT_RESULT_KEYS = new Set([
  'id',
  'revision',
  'category',
  'oracle',
  'required',
  'review',
  'requiresNativeReview',
  'caseDigest',
  'verdict',
  'scalarCount',
  'utf16Length',
  'utf8ByteLength',
  'message',
  'expected',
  'actual',
  'observations',
]);

/**
 * Strictly validates a saved RunReport (schema + semantic summary consistency +
 * canonical bodyDigest integrity check, ILAB-05).
 * Note: bodyDigest verifies accidental/tampered drift of the body JSON, not
 * cryptographic provenance or a digital signature.
 */
export function validateRunReport(
  raw: unknown,
  limits: Partial<SecurityLimits> = {},
): { valid: boolean; errors: readonly ValidationIssue[]; report?: RunReport } {
  const effectiveLimits: SecurityLimits = {
    ...DEFAULT_SECURITY_LIMITS,
    ...limits,
  };
  const errors: ValidationIssue[] = [];

  try {
    assertNoForbiddenKeys(raw, effectiveLimits.maxJsonDepth);
  } catch (err) {
    return {
      valid: false,
      errors: [
        {
          code: 'SECURITY_VIOLATION',
          path: '$',
          message: err instanceof Error ? err.message : String(err),
        },
      ],
    };
  }

  if (!isPlainObject(raw)) {
    return {
      valid: false,
      errors: [{ code: 'INVALID_REPORT', path: '$', message: 'Report root must be an object.' }],
    };
  }

  checkExtraKeys(raw, REPORT_ROOT_KEYS, '$', errors);

  if (
    typeof raw.generatedAt !== 'string' ||
    !ISO_8601_PATTERN.test(raw.generatedAt) ||
    Number.isNaN(Date.parse(raw.generatedAt))
  ) {
    errors.push({
      code: 'INVALID_REPORT',
      path: '$.generatedAt',
      message: 'generatedAt must be a strict ISO-8601 timestamp string (YYYY-MM-DDTHH:mm:ss[.sss]Z).',
    });
  }

  if (typeof raw.bodyDigest !== 'string' || !SHA256_HEX_PATTERN.test(raw.bodyDigest)) {
    errors.push({
      code: 'INVALID_REPORT',
      path: '$.bodyDigest',
      message: 'bodyDigest must be a 64-character lowercase hex SHA-256 digest.',
    });
  }

  if (!isPlainObject(raw.body)) {
    errors.push({
      code: 'INVALID_REPORT',
      path: '$.body',
      message: 'Report body must be an object.',
    });
    return { valid: false, errors };
  }

  const body = raw.body;
  checkExtraKeys(body, REPORT_BODY_KEYS, '$.body', errors);

  if (body.reportVersion !== 1) {
    errors.push({
      code: 'UNSUPPORTED_REPORT_VERSION',
      path: '$.body.reportVersion',
      message: `Unsupported reportVersion "${String(body.reportVersion)}"; expected 1.`,
    });
  }
  if (typeof body.toolVersion !== 'string' || body.toolVersion.length === 0 || body.toolVersion.length > 64) {
    errors.push({
      code: 'INVALID_REPORT',
      path: '$.body.toolVersion',
      message: 'toolVersion must be a non-empty string (<= 64 chars).',
    });
  }
  if (body.mode !== 'seed-draft') {
    errors.push({
      code: 'INVALID_REPORT_MODE',
      path: '$.body.mode',
      message: `Candidate report mode must be "seed-draft" (got "${String(body.mode)}").`,
    });
  }
  if (typeof body.profile !== 'string' || !VALID_PROFILES.has(body.profile)) {
    errors.push({
      code: 'UNSUPPORTED_PROFILE',
      path: '$.body.profile',
      message: `Unsupported report profile "${String(body.profile)}".`,
    });
  }
  if (typeof body.corpusDigest !== 'string' || !SHA256_HEX_PATTERN.test(body.corpusDigest)) {
    errors.push({
      code: 'INVALID_REPORT',
      path: '$.body.corpusDigest',
      message: 'corpusDigest must be a 64-character lowercase hex SHA-256 digest.',
    });
  }
  if (typeof body.reviewDisclaimer !== 'string' || body.reviewDisclaimer.length === 0) {
    errors.push({
      code: 'INVALID_REPORT',
      path: '$.body.reviewDisclaimer',
      message: 'reviewDisclaimer must be a non-empty string.',
    });
  }
  if (
    body.strictProfile !== null &&
    normalizeUnicodeVersion(body.strictProfile) === null
  ) {
    errors.push({
      code: 'INVALID_REPORT',
      path: '$.body.strictProfile',
      message: 'strictProfile must be null or a valid Unicode version string.',
    });
  }

  // adapter
  if (!isPlainObject(body.adapter)) {
    errors.push({ code: 'INVALID_REPORT', path: '$.body.adapter', message: 'adapter must be an object.' });
  } else {
    checkExtraKeys(body.adapter, REPORT_ADAPTER_KEYS, '$.body.adapter', errors);
    if (typeof body.adapter.id !== 'string' || body.adapter.id.length === 0) {
      errors.push({ code: 'INVALID_REPORT', path: '$.body.adapter.id', message: 'adapter.id must be a non-empty string.' });
    }
    if (typeof body.adapter.version !== 'string') {
      errors.push({ code: 'INVALID_REPORT', path: '$.body.adapter.version', message: 'adapter.version must be a string.' });
    }
    if (
      !Array.isArray(body.adapter.capabilities) ||
      body.adapter.capabilities.some((c) => typeof c !== 'string' || !VALID_CATEGORIES.has(c))
    ) {
      errors.push({ code: 'INVALID_REPORT', path: '$.body.adapter.capabilities', message: 'adapter.capabilities must be an array of valid categories.' });
    }
    if (
      body.adapter.unicodeVersion !== null &&
      normalizeUnicodeVersion(body.adapter.unicodeVersion) === null
    ) {
      errors.push({ code: 'INVALID_REPORT', path: '$.body.adapter.unicodeVersion', message: 'adapter.unicodeVersion must be null or a valid Unicode version string.' });
    }
    if (!isPlainObject(body.adapter.environment)) {
      errors.push({ code: 'INVALID_REPORT', path: '$.body.adapter.environment', message: 'adapter.environment must be an object.' });
    } else {
      for (const [ek, ev] of Object.entries(body.adapter.environment)) {
        if (hasUnpairedSurrogate(ek)) {
          errors.push({ code: 'INVALID_REPORT', path: `$.body.adapter.environment.${ek}`, message: 'Environment key contains unpaired surrogate.' });
        }
        const okType =
          ev === null ||
          typeof ev === 'boolean' ||
          (typeof ev === 'string' && !hasUnpairedSurrogate(ev)) ||
          (typeof ev === 'number' && Number.isFinite(ev));
        if (!okType) {
          errors.push({
            code: 'INVALID_REPORT',
            path: `$.body.adapter.environment.${ek}`,
            message: 'adapter.environment values must be string, finite number, boolean, or null.',
          });
        }
      }
    }
  }

  // results
  const recomputedCounts: Record<Verdict, number> = {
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

  if (!Array.isArray(body.results) || body.results.length > effectiveLimits.maxCases) {
    errors.push({
      code: 'INVALID_REPORT',
      path: '$.body.results',
      message: 'results must be an array within maxCases.',
    });
  } else {
    const seenIds = new Set<string>();
    let prevId = '';
    for (let i = 0; i < body.results.length; i++) {
      const r: unknown = body.results[i];
      const rp = `$.body.results[${i}]`;
      if (!isPlainObject(r)) {
        errors.push({ code: 'INVALID_REPORT', path: rp, message: 'Result entry must be an object.' });
        continue;
      }
      checkExtraKeys(r, REPORT_RESULT_KEYS, rp, errors);

      if (typeof r.id !== 'string' || !CASE_ID_PATTERN.test(r.id)) {
        errors.push({ code: 'INVALID_REPORT', path: `${rp}.id`, message: 'Invalid result id.' });
      } else {
        if (seenIds.has(r.id)) {
          errors.push({ code: 'DUPLICATE_CASE_ID', path: `${rp}.id`, message: `Duplicate result id "${r.id}".` });
        }
        if (prevId !== '' && r.id < prevId) {
          errors.push({ code: 'UNSORTED_RESULTS', path: `${rp}.id`, message: 'Results must be deterministically sorted by id.' });
        }
        seenIds.add(r.id);
        prevId = r.id;
      }

      if (r.revision !== 1) {
        errors.push({ code: 'INVALID_REPORT', path: `${rp}.revision`, message: 'Invalid revision.' });
      }
      if (typeof r.category !== 'string' || !VALID_CATEGORIES.has(r.category)) {
        errors.push({ code: 'INVALID_REPORT', path: `${rp}.category`, message: 'Invalid category.' });
      }
      if (typeof r.oracle !== 'string' || !VALID_ORACLES.has(r.oracle)) {
        errors.push({ code: 'INVALID_REPORT', path: `${rp}.oracle`, message: 'Invalid oracle.' });
      }
      const expectedRequired = r.oracle !== 'observation';
      if (typeof r.required !== 'boolean' || r.required !== expectedRequired) {
        errors.push({ code: 'INVALID_REPORT', path: `${rp}.required`, message: 'Result required flag contradicts oracle.' });
      }
      if (r.review !== 'candidate') {
        errors.push({ code: 'INVALID_REVIEW_STATUS', path: `${rp}.review`, message: 'Candidate result review must be "candidate".' });
      }
      if (typeof r.requiresNativeReview !== 'boolean') {
        errors.push({ code: 'INVALID_REPORT', path: `${rp}.requiresNativeReview`, message: 'requiresNativeReview must be boolean.' });
      }
      if (typeof r.caseDigest !== 'string' || !SHA256_HEX_PATTERN.test(r.caseDigest)) {
        errors.push({ code: 'INVALID_REPORT', path: `${rp}.caseDigest`, message: 'Invalid caseDigest.' });
      }
      if (typeof r.verdict !== 'string' || !VALID_VERDICTS.has(r.verdict)) {
        errors.push({ code: 'INVALID_VERDICT', path: `${rp}.verdict`, message: `Invalid verdict "${String(r.verdict)}".` });
      } else {
        const v = r.verdict as Verdict;
        recomputedCounts[v]++;
        if (v === 'error') anyError = true;
        if (expectedRequired) {
          requiredCases++;
          if (v === 'pass') requiredPassed++;
          else if (v === 'fail') requiredFailed++;
          else requiredIncomplete++;
        } else {
          optionalCases++;
          if (v === 'pass' || v === 'fail') {
            errors.push({
              code: 'INVALID_OBSERVATION_VERDICT',
              path: `${rp}.verdict`,
              message: `Optional observation case cannot have verdict "${v}".`,
            });
          }
        }
      }
      for (const numKey of ['scalarCount', 'utf16Length', 'utf8ByteLength'] as const) {
        const nv = r[numKey];
        if (typeof nv !== 'number' || !Number.isInteger(nv) || nv < 0) {
          errors.push({ code: 'INVALID_REPORT', path: `${rp}.${numKey}`, message: `${numKey} must be a non-negative integer.` });
        }
      }
      if (typeof r.category === 'string' && typeof r.oracle === 'string') {
        const cat = r.category as ProbeCategory;
        if (cat === 'normalization' || cat === 'grapheme') {
          if (r.oracle !== 'standard-candidate') {
            errors.push({
              code: 'ORACLE_CATEGORY_MISMATCH',
              path: `${rp}.oracle`,
              message: `Result category "${cat}" requires oracle "standard-candidate".`,
            });
          }
        } else if (cat === 'truncation') {
          if (r.oracle !== 'policy-candidate') {
            errors.push({
              code: 'ORACLE_CATEGORY_MISMATCH',
              path: `${rp}.oracle`,
              message: 'Result category "truncation" requires oracle "policy-candidate".',
            });
          }
        } else if (OBSERVATION_CATEGORIES.has(cat)) {
          if (r.oracle !== 'observation') {
            errors.push({
              code: 'ORACLE_CATEGORY_MISMATCH',
              path: `${rp}.oracle`,
              message: `Result category "${cat}" requires oracle "observation".`,
            });
          }
          if (r.requiresNativeReview !== true) {
            errors.push({
              code: 'NATIVE_REVIEW_REQUIRED',
              path: `${rp}.requiresNativeReview`,
              message: `Result category "${cat}" requires requiresNativeReview to be true.`,
            });
          }
        }
      }
      if (r.message !== undefined) {
        if (typeof r.message !== 'string') {
          errors.push({ code: 'INVALID_REPORT', path: `${rp}.message`, message: 'message must be a string.' });
        } else if (hasUnpairedSurrogate(r.message)) {
          errors.push({ code: 'INVALID_UTF8', path: `${rp}.message`, message: 'message contains an unpaired UTF-16 surrogate.' });
        } else if (r.message.length > effectiveLimits.maxMessageLength) {
          errors.push({ code: 'INVALID_REPORT', path: `${rp}.message`, message: `message exceeds maxMessageLength (${effectiveLimits.maxMessageLength}).` });
        }
      }
      if (r.expected !== undefined && r.expected !== null && !isPlainObject(r.expected)) {
        errors.push({ code: 'INVALID_REPORT', path: `${rp}.expected`, message: 'result.expected must be an object or null.' });
      }
      if (r.actual !== undefined && !isPlainObject(r.actual)) {
        errors.push({ code: 'INVALID_REPORT', path: `${rp}.actual`, message: 'result.actual must be a plain object.' });
      }
      if (r.observations !== undefined) {
        if (!isPlainObject(r.observations)) {
          errors.push({ code: 'INVALID_REPORT', path: `${rp}.observations`, message: 'result.observations must be a plain object.' });
        } else {
          try {
            const obsStr = canonicalJsonStringify(r.observations);
            if (Buffer.byteLength(obsStr, 'utf8') > effectiveLimits.maxObservationBytes) {
              errors.push({
                code: 'INVALID_REPORT',
                path: `${rp}.observations`,
                message: `result.observations exceeds maxObservationBytes (${effectiveLimits.maxObservationBytes}).`,
              });
            }
          } catch (err) {
            errors.push({
              code: 'INVALID_REPORT',
              path: `${rp}.observations`,
              message: `result.observations is not valid JSON data: ${err instanceof Error ? err.message : String(err)}`,
            });
          }
        }
      }
    }
  }

  // summary consistency
  if (!isPlainObject(body.summary)) {
    errors.push({ code: 'INVALID_REPORT', path: '$.body.summary', message: 'summary must be an object.' });
  } else {
    checkExtraKeys(body.summary, REPORT_SUMMARY_KEYS, '$.body.summary', errors);
    const totalCases = Array.isArray(body.results) ? body.results.length : -1;
    const checks: [string, unknown, number][] = [
      ['totalCases', body.summary.totalCases, totalCases],
      ['requiredCases', body.summary.requiredCases, requiredCases],
      ['optionalCases', body.summary.optionalCases, optionalCases],
      ['requiredPassed', body.summary.requiredPassed, requiredPassed],
      ['requiredFailed', body.summary.requiredFailed, requiredFailed],
      ['requiredIncomplete', body.summary.requiredIncomplete, requiredIncomplete],
    ];
    for (const [k, actual, expected] of checks) {
      if (actual !== expected) {
        errors.push({
          code: 'REPORT_SUMMARY_MISMATCH',
          path: `$.body.summary.${k}`,
          message: `summary.${k} (${String(actual)}) does not match results (${expected}).`,
        });
      }
    }
    if (!isPlainObject(body.summary.countsByVerdict)) {
      errors.push({ code: 'INVALID_REPORT', path: '$.body.summary.countsByVerdict', message: 'countsByVerdict must be an object.' });
    } else {
      checkExtraKeys(body.summary.countsByVerdict, VALID_VERDICTS, '$.body.summary.countsByVerdict', errors);
      for (const v of ALL_VERDICTS) {
        if (body.summary.countsByVerdict[v] !== recomputedCounts[v]) {
          errors.push({
            code: 'REPORT_SUMMARY_MISMATCH',
            path: `$.body.summary.countsByVerdict.${v}`,
            message: `countsByVerdict.${v} (${String(body.summary.countsByVerdict[v])}) does not match results (${recomputedCounts[v]}).`,
          });
        }
      }
    }
  }

  // exitCode consistency
  const expectedExitCode: ExitCode =
    anyError || requiredIncomplete > 0 || requiredCases === 0
      ? EXIT_CODES.ERROR
      : requiredFailed > 0
        ? EXIT_CODES.FAIL
        : EXIT_CODES.PASS;

  if (body.exitCode !== expectedExitCode) {
    errors.push({
      code: 'REPORT_EXIT_CODE_MISMATCH',
      path: '$.body.exitCode',
      message: `Report exitCode (${String(body.exitCode)}) contradicts recomputed exitCode (${expectedExitCode}).`,
    });
  }

  // Canonical bodyDigest integrity verification
  if (typeof raw.bodyDigest === 'string' && SHA256_HEX_PATTERN.test(raw.bodyDigest)) {
    const computedDigest = sha256Hex(canonicalJsonStringify(body));
    if (computedDigest !== raw.bodyDigest) {
      errors.push({
        code: 'REPORT_DIGEST_MISMATCH',
        path: '$.bodyDigest',
        message: `Report bodyDigest mismatch: expected ${computedDigest}, found ${raw.bodyDigest}.`,
      });
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, errors: [], report: raw as unknown as RunReport };
}

export type { CaseResult, CorpusCase };
