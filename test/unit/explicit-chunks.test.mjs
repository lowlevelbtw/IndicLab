import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import * as indic from '../../dist/index.js';

const input = 'क्षि😀';
const boundaries = [0, 4, 5]; // Explicit candidate policy; not inferred from Intl.Segmenter.

describe('explicit chunk-boundary policy', () => {
  it('rejects sparse boundary arrays in the existing truncation API', () => {
    assert.throws(() => indic.truncateByBoundaries(input, [0, , 5], 'utf8', 5), RangeError);
  });

  it('reports the exact boundary split even when every chunk fits the byte budget', () => {
    const result = indic.verifyChunksByBoundaries(input, ['क्', 'षि', '😀'], boundaries, 'utf8', 6);
    assert.deepEqual(result, { reassembled: true, withinBudget: true, preservesClusters: false,
      chunkEndScalarOffsets: [2, 4, 5], invalidBoundaryOffsets: [2], overBudgetChunkIndexes: [] });
  });

  it('does not substitute a runtime oracle for the caller policy', () => {
    const pieces = ['क्', 'षि', '😀'];
    const narrow = indic.verifyChunksByBoundaries(input, pieces, boundaries, 'grapheme', 1);
    assert.deepEqual(narrow, { reassembled: true, withinBudget: null, preservesClusters: false,
      chunkEndScalarOffsets: [2, 4, 5], invalidBoundaryOffsets: [2], overBudgetChunkIndexes: null });
    // This alternative policy is only a test control, not an asserted Unicode oracle.
    const alternative = indic.verifyChunksByBoundaries(input, pieces, [0, 2, 4, 5], 'grapheme', 1);
    assert.deepEqual(alternative, { reassembled: true, withinBudget: true, preservesClusters: true,
      chunkEndScalarOffsets: [2, 4, 5], invalidBoundaryOffsets: [], overBudgetChunkIndexes: [] });
  });

  it('identifies over-budget chunk indexes in all four units', () => {
    for (const [unit, budget, parts] of [
      ['utf8', 11, ['क्षि', '😀']], ['utf16', 3, ['क्षि', '😀']], ['scalar', 3, ['क्षि', '😀']],
      ['grapheme', 1, [input]],
    ]) {
      const result = indic.verifyChunksByBoundaries(input, parts, boundaries, unit, budget);
      assert.equal(result.reassembled, true);
      assert.equal(result.preservesClusters, true);
      assert.equal(result.withinBudget, false);
      assert.deepEqual(result.overBudgetChunkIndexes, [0]);
    }
  });

  it('does not assess reference-aligned boundaries when reassembly fails', () => {
    const r = indic.verifyChunksByBoundaries(input, ['क्षि'], boundaries, 'grapheme', 1);
    assert.deepEqual(r, { reassembled: false, withinBudget: null, preservesClusters: false,
      chunkEndScalarOffsets: [4], invalidBoundaryOffsets: null, overBudgetChunkIndexes: null });
    const bytes = indic.verifyChunksByBoundaries(input, ['क्षि'], boundaries, 'utf8', 11);
    assert.equal(bytes.withinBudget, false);
    assert.deepEqual(bytes.overBudgetChunkIndexes, [0]);
    assert.equal(bytes.invalidBoundaryOffsets, null);
  });

  it('accepts empty input and exact empty chunks without inventing clusters', () => {
    assert.deepEqual(indic.verifyChunksByBoundaries('', ['', ''], [0], 'grapheme', 0),
      { reassembled: true, withinBudget: true, preservesClusters: true, chunkEndScalarOffsets: [0, 0],
        invalidBoundaryOffsets: [], overBudgetChunkIndexes: [] });
  });

  it('matches an independent seeded oracle across physical and explicit grapheme budgets', () => {
    let seed = 0x51aee;
    const next = n => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % n; };
    const alphabet = ['क','्','ष','ि','😀','é','a','\u200d','\u0301'];
    for (let sample = 0; sample < 300; sample++) {
      const scalars = Array.from({length:1+next(18)}, () => alphabet[next(alphabet.length)]);
      const text = scalars.join('');
      // Independently authored synthetic partition: not a Unicode conformance oracle.
      const policy = [0];
      while (policy.at(-1) < scalars.length) policy.push(Math.min(scalars.length, policy.at(-1)+1+next(4)));
      const ends = [], chunks = [];
      while ((ends.at(-1) ?? 0) < scalars.length) {
        const start = ends.at(-1) ?? 0, end = Math.min(scalars.length, start+1+next(5));
        chunks.push(scalars.slice(start,end).join('')); ends.push(end);
      }
      const invalid = ends.filter(end => !policy.includes(end));
      for (const unit of ['utf8','utf16','scalar','grapheme']) {
        const budget = next(12);
        const result = indic.verifyChunksByBoundaries(text, chunks, policy, unit, budget);
        assert.deepEqual(result.chunkEndScalarOffsets, ends);
        assert.deepEqual(result.invalidBoundaryOffsets, invalid);
        assert.equal(result.preservesClusters, invalid.length === 0);
        const over = unit === 'grapheme' && invalid.length ? null : chunks.flatMap((chunk,i) => {
          const lengths = {utf8:Buffer.byteLength(chunk),utf16:chunk.length,scalar:[...chunk].length};
          const amount = unit === 'grapheme' ? policy.filter(p => p > (ends[i-1] ?? 0) && p <= ends[i]).length : lengths[unit];
          return amount > budget ? [i] : [];
        });
        assert.deepEqual(result.overBudgetChunkIndexes, over);
        assert.equal(result.withinBudget, over === null ? null : over.length === 0);
      }
    }
  });

  it('replays the preserved real Voicebox chunking observations with an explicit synthetic policy', () => {
    const recorded = JSON.parse(readFileSync(new URL('../../evidence/external-components-2026-12-28/external-evaluation.json', import.meta.url), 'utf8'));
    for (const c of recorded.voicebox.cases) {
      const arr = [...c.input], offsets = [0];
      let i = 0;
      while (i < arr.length) {
        if (arr[i] === '।') i++;
        else { assert.deepEqual(arr.slice(i, i+4), ['क','्','ष','ि']); i += 4; }
        offsets.push(i);
      }
      const result = indic.verifyChunksByBoundaries(c.input,c.chunks,offsets,'utf8',c.budget);
      assert.equal(result.reassembled,true);
      assert.equal(result.withinBudget,true);
      assert.deepEqual(result.invalidBoundaryOffsets,c.id === 'GRA-001-hard-cut' ? [266] : []);
      assert.equal(result.preservesClusters,c.id !== 'GRA-001-hard-cut');
    }
  });

  it('rejects malformed arrays, scalars, budgets and units', () => {
    for (const bad of [[0, , 5], [0, 0, 5], [0, 5, 4, 5], [0, 4], [0, 2.5, 5], [], [1, 5]]) {
      assert.throws(() => indic.verifyChunksByBoundaries(input, [input], bad, 'utf8', 20), RangeError);
    }
    assert.throws(() => indic.verifyChunksByBoundaries(input, ['क्षि', , '😀'], boundaries, 'utf8', 20), TypeError);
    assert.throws(() => indic.verifyChunksByBoundaries(input, ['\ud800'], boundaries, 'utf8', 20));
    assert.throws(() => indic.verifyChunksByBoundaries(input, [input], boundaries, 'invalid', 20), RangeError);
    assert.throws(() => indic.verifyChunksByBoundaries(input, [input], boundaries, 'utf8', -1), RangeError);
  });
});
