import os from 'node:os';
import { decodeScalars, encodeTextToScalars, utf16OffsetToScalar } from '../core/scalars.js';
import { TOOL_VERSION } from '../core/runner.js';
import type { Adapter, CorpusCase, DecodedText, ProbeResult, ProbeCategory } from '../core/types.js';

export type NormalizationForm = 'NFC' | 'NFD' | 'NFKC' | 'NFKD';
export type BudgetUnit = 'utf8' | 'utf16' | 'scalar' | 'grapheme';
const forms = new Set<string>(['NFC', 'NFD', 'NFKC', 'NFKD']);

/** Native normalization, with no reference data generated from the tested runtime. */
export function observeNormalization(input: string, form: NormalizationForm): readonly string[] {
  if (typeof input !== 'string') throw new TypeError('Input must be a string.');
  if (!forms.has(form)) throw new RangeError('Unsupported normalization form.');
  // Do not silently repair malformed UTF-16 before applying normalization.
  encodeTextToScalars(input);
  return encodeTextToScalars(input.normalize(form));
}

/** Convert native UTF-16 segment indices to explicit, validated scalar coordinates. */
export function observeGraphemeBoundaries(input: string): number[] {
  if (typeof input !== 'string') throw new TypeError('Input must be a string.');
  const decoded = decodeScalars(encodeTextToScalars(input));
  if (typeof Intl.Segmenter !== 'function') throw new Error('Intl.Segmenter is unavailable.');
  const segmenter = new Intl.Segmenter('und', { granularity: 'grapheme' });
  const boundaries: number[] = [0];
  let cursor = 0;
  for (const segment of segmenter.segment(input)) {
    if (segment.index !== cursor || segment.segment.length === 0 ||
        input.slice(cursor, cursor + segment.segment.length) !== segment.segment) {
      throw new Error('Runtime returned inconsistent grapheme segments.');
    }
    cursor += segment.segment.length;
    boundaries.push(utf16OffsetToScalar(decoded, cursor));
  }
  if (cursor !== input.length) throw new Error('Runtime returned incomplete grapheme segmentation.');
  return boundaries;
}

function validatedBounds(decoded: DecodedText, boundaries: readonly number[]): number[] {
  const invalid = () => new RangeError('Grapheme boundaries must be strictly ordered scalar offsets covering the text.');
  if (!Array.isArray(boundaries) || boundaries.length === 0) throw invalid();
  const checked: number[] = [];
  let previous = -1;
  for (let i = 0; i < boundaries.length; i++) {
    if (!Object.hasOwn(boundaries, i)) throw invalid();
    const value = boundaries[i];
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 ||
        value > decoded.scalarCount || value <= previous) throw invalid();
    checked.push(value);
    previous = value;
  }
  if (checked[0] !== 0 || previous !== decoded.scalarCount) throw invalid();
  return checked;
}

function size(d: DecodedText, unit: BudgetUnit, scalarOffset: number, clusters: number): number {
  switch (unit) {
    case 'utf8': return d.scalarToUtf8[scalarOffset]!;
    case 'utf16': return d.scalarToUtf16[scalarOffset]!;
    case 'scalar': return scalarOffset;
    case 'grapheme': return clusters;
    default: throw new RangeError('Unsupported truncation budget unit.');
  }
}

/** Reference app policy using caller-provided grapheme boundaries (not a conformance oracle). */
export function truncateByBoundaries(input: string, boundaries: readonly number[], unit: BudgetUnit,
  budget: number, ellipsis = ''): string {
  if (!Number.isSafeInteger(budget) || budget < 0) throw new RangeError('Budget must be a nonnegative safe integer.');
  if (typeof input !== 'string' || typeof ellipsis !== 'string') throw new TypeError('Input and suffix must be strings.');
  if (ellipsis !== '' && ellipsis !== '…') throw new RangeError('Ellipsis must be empty or U+2026.');
  const dec = decodeScalars(encodeTextToScalars(input));
  const ell = decodeScalars(encodeTextToScalars(ellipsis));
  const checked = validatedBounds(dec, boundaries);
  const full = size(dec, unit, dec.scalarCount, checked.length - 1);
  if (full <= budget) return input;
  // The suffix is explicit. If it cannot fit by itself, omit it rather than split it.
  const ellClusters = unit === 'grapheme' && ell.text !== '' ? observeGraphemeBoundaries(ell.text).length - 1 : 0;
  const ellSize = size(ell, unit, ell.scalarCount, ellClusters);
  const useEll = ellSize <= budget && ell.text !== '';
  const prefixBudget = budget - (useEll ? ellSize : 0);
  let end = 0;
  for (let i = 1; i < checked.length; i++) {
    const offset = checked[i]!;
    if (size(dec, unit, offset, i) > prefixBudget) break;
    end = offset;
  }
  // A trailing Prepend can join even the literal ellipsis. Keep the original
  // clusters intact: if necessary, back off to the preceding supplied boundary.
  while (useEll && end > 0) {
    const prefix = input.slice(0, dec.scalarToUtf16[end]!);
    if (observeGraphemeBoundaries(prefix + ell.text).includes(end)) break;
    end = checked[checked.indexOf(end) - 1]!;
  }
  return input.slice(0, dec.scalarToUtf16[end]!) + (useEll ? ell.text : '');
}

/** Runtime policy target; use independent fixture expectations to judge it. */
export function truncateGraphemeSafe(input: string, unit: BudgetUnit, budget: number, ellipsis = ''): string {
  return truncateByBoundaries(input, observeGraphemeBoundaries(input), unit, budget, ellipsis);
}

/** Validate exact, well-formed chunk reassembly and each unit budget, without normalizing. */
export function verifyChunks(input: string, chunks: readonly string[], unit: BudgetUnit, budget: number):
  { readonly reassembled: boolean; readonly withinBudget: boolean; readonly preservesClusters: boolean } {
  if (!Number.isSafeInteger(budget) || budget < 0) throw new RangeError('Budget must be a nonnegative safe integer.');
  if (typeof input !== 'string' || !Array.isArray(chunks) || chunks.some(c=>typeof c !== 'string')) throw new TypeError('Input and chunks must be strings.');
  const d = decodeScalars(encodeTextToScalars(input));
  size(d, unit, 0, 0); // Validate even when chunks is empty.
  const boundaries = new Set(observeGraphemeBoundaries(input));
  let offset = 0;
  let withinBudget = true, preservesClusters = true;
  for (const chunk of chunks) {
    const c = decodeScalars(encodeTextToScalars(chunk));
    const clusters = observeGraphemeBoundaries(chunk).length - 1;
    withinBudget &&= size(c, unit, c.scalarCount, clusters) <= budget;
    offset += c.scalarCount;
    preservesClusters &&= boundaries.has(offset);
  }
  const reassembled = chunks.join('') === d.text;
  return { reassembled, withinBudget, preservesClusters: reassembled && preservesClusters };
}

/** Diagnostic outcome against explicitly supplied scalar boundaries, not ambient runtime segmentation. */
export interface BoundaryChunkVerification {
  readonly reassembled: boolean;
  /** Null if the declared grapheme budget cannot be assessed. */
  readonly withinBudget: boolean | null;
  readonly preservesClusters: boolean;
  /** Cumulative scalar offsets in the supplied chunks, including each chunk's end. */
  readonly chunkEndScalarOffsets: readonly number[];
  /** Null when chunks do not exactly reassemble the input. */
  readonly invalidBoundaryOffsets: readonly number[] | null;
  /** Zero-based offending chunk indexes; null when a grapheme budget is unassessable. */
  readonly overBudgetChunkIndexes: readonly number[] | null;
}

/** Check app chunks using a caller-provided boundary policy, without calling Intl.Segmenter. */
export function verifyChunksByBoundaries(input: string, chunks: readonly string[], boundaries: readonly number[],
  unit: BudgetUnit, budget: number): BoundaryChunkVerification {
  if (!Number.isSafeInteger(budget) || budget < 0) throw new RangeError('Budget must be a nonnegative safe integer.');
  if (typeof input !== 'string' || !Array.isArray(chunks)) throw new TypeError('Input and chunks must be strings.');
  const decoded = decodeScalars(encodeTextToScalars(input));
  size(decoded, unit, 0, 0); // Validate the unit even for empty input.
  const checked = validatedBounds(decoded, boundaries);
  const byOffset = new Map(checked.map((offset, index) => [offset, index]));
  const parts: string[] = [], ends: number[] = [], physicalOver: number[] = [];
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    if (!Object.hasOwn(chunks, i)) throw new TypeError('Chunks must be dense strings.');
    const chunk = chunks[i];
    if (typeof chunk !== 'string') throw new TypeError('Chunks must be dense strings.');
    parts.push(chunk);
    const c = decodeScalars(encodeTextToScalars(chunk));
    offset += c.scalarCount;
    ends.push(offset);
    if (unit !== 'grapheme' && size(c, unit, c.scalarCount, 0) > budget) physicalOver.push(i);
  }
  const reassembled = parts.join('') === decoded.text;
  const invalidOffsets = reassembled ? ends.filter(end => !byOffset.has(end)) : null;
  const preservesClusters = invalidOffsets !== null && invalidOffsets.length === 0;
  let overBudget: number[] | null = physicalOver;
  if (unit === 'grapheme') {
    overBudget = null;
    if (preservesClusters) {
      overBudget = [];
      let previous = 0;
      for (let i = 0; i < ends.length; i++) {
        const current = byOffset.get(ends[i]!)!;
        if (current - previous > budget) overBudget.push(i);
        previous = current;
      }
    }
  }
  return Object.freeze({ reassembled, preservesClusters,
    withinBudget: overBudget === null ? null : overBudget.length === 0,
    chunkEndScalarOffsets: Object.freeze(ends),
    invalidBoundaryOffsets: invalidOffsets === null ? null : Object.freeze(invalidOffsets),
    overBudgetChunkIndexes: overBudget === null ? null : Object.freeze(overBudget) });
}

export interface AppTextTarget {
  readonly truncate: (input: string, unit: BudgetUnit, budget: number) => string;
  readonly roundtrip: (input: string) => string;
}
export function checkAppTextTarget(target: AppTextTarget, input: string, expected: string,
  unit: BudgetUnit, budget: number): { readonly exactRoundtrip: boolean; readonly exactTruncation: boolean } {
  if (typeof input !== 'string' || typeof expected !== 'string') throw new TypeError('Input and expected output must be strings.');
  encodeTextToScalars(input); encodeTextToScalars(expected);
  if (!Number.isSafeInteger(budget) || budget < 0) throw new RangeError('Invalid budget.');
  // Reject invalid unit even when the target ignores its arguments.
  size(decodeScalars([]), unit, 0, 0);
  const roundtrip = target.roundtrip(input);
  const truncated = target.truncate(input, unit, budget);
  if (typeof roundtrip !== 'string' || typeof truncated !== 'string') throw new TypeError('App target must return strings.');
  encodeTextToScalars(roundtrip); encodeTextToScalars(truncated);
  return { exactRoundtrip: roundtrip === input, exactTruncation: truncated === expected };
}

export function createNodeTextAdapter(): Adapter {
  const capabilities: ProbeCategory[] = ['normalization'];
  if (typeof Intl.Segmenter === 'function') capabilities.push('grapheme', 'truncation');
  return {
    id: 'indiclab-node-native',
    version: TOOL_VERSION,
    capabilities,
    unicodeVersion: process.versions.unicode ?? null,
    environment: {
      nodeVersion: process.version, icuVersion: process.versions.icu ?? null,
      nodeUnicodeVersion: process.versions.unicode ?? null, platform: os.platform(), arch: os.arch(),
      segmentationRequestedLocale: 'und',
      segmentationResolvedLocale: typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('und', { granularity: 'grapheme' }).resolvedOptions().locale : null,
    },
    probe(testCase: CorpusCase, decoded: DecodedText): ProbeResult {
      if (testCase.category === 'normalization') {
        const actual = observeNormalization(decoded.text, testCase.expected.form);
        const idempotent = observeNormalization(decodeScalars(actual).text, testCase.expected.form).join(',') === actual.join(',');
        if (!idempotent) return { kind: 'error', message: 'Native normalization was not idempotent.' };
        return { kind: 'assertion', actualScalars: actual, observations: { idempotent } };
      }
      if (testCase.category === 'grapheme') {
        if (!capabilities.includes('grapheme')) return { kind: 'unsupported', message: 'Intl.Segmenter is unavailable.' };
        return { kind: 'assertion', actualScalarBoundaries: observeGraphemeBoundaries(decoded.text) };
      }
      if (testCase.category === 'truncation') {
        if (!capabilities.includes('truncation')) return { kind: 'unsupported', message: 'Intl.Segmenter is unavailable.' };
        return { kind: 'assertion', actualScalars: encodeTextToScalars(truncateGraphemeSafe(decoded.text, testCase.expected.unit, testCase.expected.budget)),
          observations: { policy: 'largest whole grapheme prefix fitting the budget' } };
      }
      return { kind: 'unsupported', message: 'Browser/human observation is not a native Node text probe.' };
    },
  };
}
