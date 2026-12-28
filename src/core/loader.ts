import path from 'node:path';
import {
  DEFAULT_SECURITY_LIMITS,
  EXIT_CODES,
  IndicLabError,
  VALID_CORPUS_MODES,
  type CorpusManifest,
  type CorpusMode,
  type SecurityLimits,
  type SupportedProfile,
  type ValidatedCorpus,
} from './types.js';
import { readRegularFileBounded, safeJsonParse } from './security.js';
import { canonicalJsonStringify, sha256Hex, sortCasesDeterministically } from './canonical.js';
import { validateCorpus, validateManifest } from './validation.js';

export interface LoadCorpusOptions {
  /** Default is 'stable', which unconditionally refuses execution in Packet 01. */
  readonly mode?: CorpusMode;
  /** Optional base directory to enforce path traversal & symlink containment. */
  readonly baseDir?: string;
  /** Optional security ceilings override. */
  readonly limits?: Partial<SecurityLimits>;
  /** Optional expected SHA-256 hex digest of raw file bytes. */
  readonly expectedSha256?: string;
}

export interface LoadedCorpus {
  readonly corpus: ValidatedCorpus;
  readonly mode: CorpusMode;
  readonly sourcePath: string | null;
  readonly fileSha256: string;
}

function readJsonFileBounded(
  filePath: string,
  limits: Partial<SecurityLimits>,
  baseDir?: string,
): { rawBytes: Buffer; parsed: unknown; resolvedPath: string } {
  const effectiveLimits = { ...DEFAULT_SECURITY_LIMITS, ...limits };
  const { rawBytes, resolvedPath } = readRegularFileBounded(filePath, {
    baseDir,
    maxBytes: effectiveLimits.maxJsonBytes,
    rejectSymlinks: true,
  });
  const parsed = safeJsonParse(rawBytes, effectiveLimits);
  return { rawBytes, parsed, resolvedPath };
}

/**
 * Loads and validates a corpus from a file path or in-memory object.
 * Default mode is 'stable', which unconditionally refuses unreviewed candidate
 * corpora in Packet 01 (ILAB-01).
 */
export function loadCorpus(
  input: string | Record<string, unknown>,
  options: LoadCorpusOptions = {},
): LoadedCorpus {
  const rawMode: unknown = options.mode === undefined ? 'stable' : options.mode;
  if (typeof rawMode !== 'string' || !VALID_CORPUS_MODES.has(rawMode)) {
    throw new IndicLabError(
      'INVALID_MODE',
      `Invalid corpus mode "${String(rawMode)}"; expected "stable" or "seed-draft".`,
      EXIT_CODES.ERROR,
    );
  }
  const mode = rawMode as CorpusMode;
  const limits = options.limits ?? {};

  // Packet 01 has no reviewed stable schema or human review attestations;
  // default stable mode unconditionally refuses execution (ILAB-01).
  if (mode === 'stable') {
    throw new IndicLabError(
      'STABLE_CORPUS_UNAVAILABLE',
      'Default stable mode refused to load corpus: no reviewed stable corpus or review attestation pipeline exists in this candidate preview. Pass --allow-seed-draft (mode: "seed-draft") explicitly for unreviewed candidate fixtures.',
      EXIT_CODES.ERROR,
    );
  }

  let parsed: unknown;
  let sourcePath: string | null = null;
  let fileSha256: string;

  if (typeof input === 'string') {
    const read = readJsonFileBounded(input, limits, options.baseDir);
    parsed = read.parsed;
    sourcePath = read.resolvedPath;
    fileSha256 = sha256Hex(read.rawBytes);
    if (options.expectedSha256 && fileSha256 !== options.expectedSha256) {
      throw new IndicLabError(
        'CORPUS_HASH_MISMATCH',
        `Corpus SHA-256 mismatch: expected ${options.expectedSha256}, got ${fileSha256}.`,
        EXIT_CODES.ERROR,
      );
    }
  } else if (input !== null && typeof input === 'object' && !Array.isArray(input)) {
    parsed = input;
    fileSha256 = sha256Hex(canonicalJsonStringify(input));
  } else {
    throw new IndicLabError(
      'INVALID_INPUT',
      'loadCorpus input must be a file path string or plain object.',
      EXIT_CODES.ERROR,
    );
  }

  const validation = validateCorpus(parsed, limits);
  if (!validation.valid || !validation.corpus) {
    throw new IndicLabError(
      'CORPUS_VALIDATION_FAILED',
      `Corpus validation failed with ${validation.errors.length} error(s): ${validation.errors[0]?.message ?? 'unknown error'}`,
      EXIT_CODES.ERROR,
      validation.errors,
    );
  }

  const sortedCorpus: ValidatedCorpus = {
    ...validation.corpus,
    cases: sortCasesDeterministically(validation.corpus.cases),
  };

  return {
    corpus: sortedCorpus,
    mode,
    sourcePath,
    fileSha256,
  };
}

export function loadManifest(
  manifestPath: string,
  options: { readonly baseDir?: string; readonly limits?: Partial<SecurityLimits> } = {},
): { manifest: CorpusManifest; resolvedPath: string; manifestDir: string } {
  const read = readJsonFileBounded(manifestPath, options.limits ?? {}, options.baseDir);
  const check = validateManifest(read.parsed, options.limits);
  if (!check.valid || !check.manifest) {
    throw new IndicLabError(
      'MANIFEST_VALIDATION_FAILED',
      `Manifest validation failed: ${check.errors[0]?.message ?? 'unknown error'}`,
      EXIT_CODES.ERROR,
      check.errors,
    );
  }
  return {
    manifest: check.manifest,
    resolvedPath: read.resolvedPath,
    manifestDir: path.dirname(read.resolvedPath),
  };
}

export interface ManifestAssetCheck {
  readonly profile: SupportedProfile;
  readonly file: string;
  readonly expectedSha256: string;
  readonly actualSha256: string | null;
  readonly hashMatch: boolean;
  readonly caseCountMatch: boolean;
  readonly reviewMetadataMatch: boolean;
  readonly schemaValid: boolean;
  readonly error?: string;
}

/**
 * Verifies manifest metadata and pinned pack SHA-256 hashes using the unified
 * bounded regular-file reader (ILAB-04 & ILAB-06).
 * Note: SHA-256 verifies file integrity against the manifest, not provenance.
 */
export function verifyManifestAssets(
  manifestPath: string,
  options: { readonly baseDir?: string; readonly limits?: Partial<SecurityLimits> } = {},
): { valid: boolean; checks: readonly ManifestAssetCheck[] } {
  const { manifest, manifestDir } = loadManifest(manifestPath, options);
  const effectiveLimits = { ...DEFAULT_SECURITY_LIMITS, ...(options.limits ?? {}) };
  const checks: ManifestAssetCheck[] = [];
  let allValid = true;

  for (const pack of manifest.packs) {
    try {
      const { rawBytes } = readRegularFileBounded(pack.file, {
        baseDir: manifestDir,
        maxBytes: effectiveLimits.maxJsonBytes,
        rejectSymlinks: true,
      });
      const actualSha256 = sha256Hex(rawBytes);
      const hashMatch = actualSha256 === pack.sha256;
      const parsed = safeJsonParse(rawBytes, effectiveLimits);
      const validation = validateCorpus(parsed, effectiveLimits);
      const corpus = validation.corpus;

      const caseCountMatch =
        validation.valid &&
        corpus !== undefined &&
        corpus.cases.length === pack.caseCount;

      const actualReviewedCount = corpus
        ? corpus.cases.filter((c) => c.review === ('approved' as string)).length
        : -1;

      const reviewMetadataMatch =
        validation.valid &&
        corpus !== undefined &&
        corpus.profile === pack.profile &&
        corpus.status === pack.status &&
        actualReviewedCount === pack.reviewedCaseCount &&
        actualReviewedCount === 0;

      const ok = hashMatch && validation.valid && caseCountMatch && reviewMetadataMatch;
      if (!ok) allValid = false;

      checks.push({
        profile: pack.profile,
        file: pack.file,
        expectedSha256: pack.sha256,
        actualSha256,
        hashMatch,
        caseCountMatch,
        reviewMetadataMatch,
        schemaValid: validation.valid,
        ...(ok
          ? {}
          : {
              error: !hashMatch
                ? 'SHA-256 digest mismatch'
                : !validation.valid
                  ? validation.errors[0]?.message ?? 'Schema validation failed'
                  : !caseCountMatch
                    ? 'Case count mismatch with manifest'
                    : 'Manifest metadata contradicts corpus status/profile/review counts',
            }),
      });
    } catch (err) {
      allValid = false;
      checks.push({
        profile: pack.profile,
        file: pack.file,
        expectedSha256: pack.sha256,
        actualSha256: null,
        hashMatch: false,
        caseCountMatch: false,
        reviewMetadataMatch: false,
        schemaValid: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { valid: allValid, checks };
}
