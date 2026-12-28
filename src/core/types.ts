export const EXIT_CODES = {
  PASS: 0,
  FAIL: 1,
  ERROR: 2,
  INTERRUPTED: 130,
} as const;

export type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES];

export const SUPPORTED_SCHEMA_VERSION = 1 as const;
export const SUPPORTED_MANIFEST_VERSION = 1 as const;
export const SUPPORTED_PROFILES = ['hi-Deva'] as const;
export type SupportedProfile = (typeof SUPPORTED_PROFILES)[number];

export const PROFILE_METADATA: Readonly<
  Record<SupportedProfile, { readonly language: string; readonly script: string }>
> = Object.freeze({
  'hi-Deva': Object.freeze({ language: 'hi', script: 'Deva' }),
});

export const PROBE_CATEGORIES = [
  'normalization',
  'grapheme',
  'shaping',
  'editing',
  'truncation',
  'fallback',
  'wrapping',
  'input',
] as const;

export type ProbeCategory = (typeof PROBE_CATEGORIES)[number];

export const OBSERVATION_CATEGORIES: ReadonlySet<ProbeCategory> = new Set([
  'shaping',
  'editing',
  'fallback',
  'wrapping',
  'input',
]);

export const ORACLE_KINDS = [
  'standard-candidate',
  'policy-candidate',
  'observation',
] as const;

export type OracleKind = (typeof ORACLE_KINDS)[number];

export type CorpusStatus = 'candidate' | 'stable';
export type CorpusMode = 'stable' | 'seed-draft';
export type ReviewStatus = 'candidate' | 'approved';

export const VALID_CORPUS_MODES: ReadonlySet<string> = new Set([
  'stable',
  'seed-draft',
]);

export type Verdict =
  | 'pass'
  | 'fail'
  | 'observation'
  | 'needs-review'
  | 'unsupported'
  | 'version-mismatch'
  | 'error';

export const ALL_VERDICTS: readonly Verdict[] = [
  'pass',
  'fail',
  'observation',
  'needs-review',
  'unsupported',
  'version-mismatch',
  'error',
];

export const VALID_VERDICTS: ReadonlySet<string> = new Set(ALL_VERDICTS);

export interface SecurityLimits {
  readonly maxJsonBytes: number;
  readonly maxCases: number;
  readonly maxScalarsPerCase: number;
  readonly maxJsonDepth: number;
  readonly maxOutputBytes: number;
  readonly maxObservationBytes: number;
  readonly maxObservationDepth: number;
  readonly maxMessageLength: number;
}

export const DEFAULT_SECURITY_LIMITS: Readonly<SecurityLimits> = Object.freeze({
  maxJsonBytes: 10 * 1024 * 1024, // 10 MiB
  maxCases: 10_000,
  maxScalarsPerCase: 4_096,
  maxJsonDepth: 32,
  maxOutputBytes: 50 * 1024 * 1024, // 50 MiB
  maxObservationBytes: 64 * 1024, // 64 KiB per case
  maxObservationDepth: 8,
  maxMessageLength: 2_048,
});

export interface NormalizationExpected {
  readonly form: 'NFC';
  readonly scalars: readonly string[];
}

export interface GraphemeExpected {
  readonly unicode: '18.0.0';
  readonly scalarBoundaries: readonly number[];
}

export interface TruncationExpected {
  readonly unit: 'utf8';
  readonly budget: number;
  readonly scalars: readonly string[];
}

export type ExpectedValue =
  | NormalizationExpected
  | GraphemeExpected
  | TruncationExpected
  | null;

export interface BaseCorpusCase {
  readonly id: string;
  readonly revision: 1;
  readonly category: ProbeCategory;
  readonly scalars: readonly string[];
  readonly purpose: string;
  readonly source: string;
  readonly oracle: OracleKind;
  readonly expected: ExpectedValue;
  readonly review: ReviewStatus;
  readonly requiresNativeReview: boolean;
  readonly license: 'CC0-1.0-proposed';
}

export interface NormalizationCase extends BaseCorpusCase {
  readonly category: 'normalization';
  readonly oracle: 'standard-candidate';
  readonly expected: NormalizationExpected;
}

export interface GraphemeCase extends BaseCorpusCase {
  readonly category: 'grapheme';
  readonly oracle: 'standard-candidate';
  readonly expected: GraphemeExpected;
}

export interface TruncationCase extends BaseCorpusCase {
  readonly category: 'truncation';
  readonly oracle: 'policy-candidate';
  readonly expected: TruncationExpected;
}

export interface ObservationCase extends BaseCorpusCase {
  readonly category: 'shaping' | 'editing' | 'fallback' | 'wrapping' | 'input';
  readonly oracle: 'observation';
  readonly expected: null;
  readonly requiresNativeReview: true;
}

export type CorpusCase =
  | NormalizationCase
  | GraphemeCase
  | TruncationCase
  | ObservationCase;

export interface ValidatedCorpus {
  readonly schemaVersion: 1;
  readonly profile: SupportedProfile;
  readonly status: 'candidate';
  readonly cases: readonly CorpusCase[];
}

export interface CorpusManifestPack {
  readonly profile: SupportedProfile;
  readonly language: string;
  readonly script: string;
  readonly status: 'candidate';
  readonly file: string;
  readonly sha256: string;
  readonly caseCount: number;
  readonly reviewedCaseCount: 0;
  readonly nativeReviewerApprovals: 0;
  readonly unicodeProfile: '18.0.0';
  readonly license: 'CC0-1.0-proposed';
  readonly upstreamSources: readonly [];
}

export interface CorpusManifest {
  readonly manifestVersion: 1;
  readonly corpusRelease: string;
  readonly schemaVersion: 1;
  readonly mode: 'candidate';
  readonly reviewed: false;
  readonly packs: readonly CorpusManifestPack[];
}

export interface DecodedText {
  readonly scalars: readonly string[];
  readonly codePoints: readonly number[];
  readonly text: string;
  readonly scalarCount: number;
  readonly utf16Length: number;
  readonly utf8ByteLength: number;
  /** Maps scalar index i (0..scalarCount) -> UTF-16 code unit offset */
  readonly scalarToUtf16: readonly number[];
  /** Maps scalar index i (0..scalarCount) -> UTF-8 byte offset */
  readonly scalarToUtf8: readonly number[];
}

export interface ValidationIssue {
  readonly code: string;
  readonly path: string;
  readonly message: string;
}

export interface ValidationResult {
  readonly valid: boolean;
  readonly errors: readonly ValidationIssue[];
  readonly corpus?: ValidatedCorpus;
}

export interface ProbeResult {
  readonly kind: 'assertion' | 'observation' | 'unsupported' | 'needs-review' | 'error';
  /** For normalization or truncation assertions: observed scalar hex array */
  readonly actualScalars?: readonly string[];
  /** For grapheme assertions: observed scalar boundary array */
  readonly actualScalarBoundaries?: readonly number[];
  /** Bounded JSON-serializable observations (never used to silently pass required checks) */
  readonly observations?: Record<string, unknown>;
  readonly message?: string;
}

export interface Adapter {
  readonly id: string;
  readonly version: string;
  readonly capabilities: readonly ProbeCategory[];
  /** Declared Unicode version supported by the adapter, or null/undefined if unknown */
  readonly unicodeVersion?: string | null;
  readonly environment: Readonly<Record<string, string | number | boolean | null>>;
  probe(
    testCase: CorpusCase,
    decoded: DecodedText,
    signal?: AbortSignal,
  ): Promise<ProbeResult> | ProbeResult;
}

export interface RunOptions {
  readonly mode?: CorpusMode;
  readonly strictProfile?: string | null;
  readonly categories?: readonly ProbeCategory[];
  readonly caseIds?: readonly string[];
  readonly signal?: AbortSignal;
  readonly corpusDigest?: string;
  readonly profile?: SupportedProfile;
  readonly limits?: Partial<SecurityLimits>;
}

export interface CaseResult {
  readonly id: string;
  readonly revision: number;
  readonly category: ProbeCategory;
  readonly oracle: OracleKind;
  readonly required: boolean;
  readonly review: ReviewStatus;
  readonly requiresNativeReview: boolean;
  readonly caseDigest: string;
  readonly verdict: Verdict;
  readonly scalarCount: number;
  readonly utf16Length: number;
  readonly utf8ByteLength: number;
  readonly message?: string;
  readonly expected?: ExpectedValue;
  readonly actual?: Record<string, unknown>;
  readonly observations?: Record<string, unknown>;
}

export interface VerdictCounts {
  readonly pass: number;
  readonly fail: number;
  readonly observation: number;
  readonly 'needs-review': number;
  readonly unsupported: number;
  readonly 'version-mismatch': number;
  readonly error: number;
}

export interface ReportBody {
  readonly reportVersion: 1;
  readonly toolVersion: string;
  readonly mode: CorpusMode;
  readonly profile: string;
  readonly corpusDigest: string;
  readonly reviewDisclaimer: string;
  readonly adapter: {
    readonly id: string;
    readonly version: string;
    readonly capabilities: readonly ProbeCategory[];
    readonly unicodeVersion: string | null;
    readonly environment: Readonly<Record<string, string | number | boolean | null>>;
  };
  readonly strictProfile: string | null;
  readonly summary: {
    readonly totalCases: number;
    readonly requiredCases: number;
    readonly optionalCases: number;
    readonly requiredPassed: number;
    readonly requiredFailed: number;
    readonly requiredIncomplete: number;
    readonly countsByVerdict: VerdictCounts;
  };
  readonly exitCode: ExitCode;
  readonly results: readonly CaseResult[];
}

export interface RunReport {
  /** Non-deterministic timestamp kept strictly separate from deterministic body */
  readonly generatedAt: string;
  /** Deterministic sorted report body */
  readonly body: ReportBody;
  /** SHA-256 of canonical JSON of body (integrity digest, not a cryptographic signature) */
  readonly bodyDigest: string;
}

export type ReportFormat = 'json' | 'junit' | 'cli';

export class IndicLabError extends Error {
  public readonly code: string;
  public readonly exitCode: ExitCode;
  public readonly details?: unknown;

  constructor(
    code: string,
    message: string,
    exitCode: ExitCode = EXIT_CODES.ERROR,
    details?: unknown,
  ) {
    super(message);
    this.name = 'IndicLabError';
    this.code = code;
    this.exitCode = exitCode;
    this.details = details;
  }
}
