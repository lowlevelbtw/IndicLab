import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { loadCorpus, validateCorpus } from '../../dist/core/index.js';

const SEED = new URL('../../corpus/hi-Deva.seed.json', import.meta.url);
const CANDIDATE = new URL('../../corpus/hi-Deva.candidate.json', import.meta.url);
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const load = url => JSON.parse(fs.readFileSync(url, 'utf8'));
const seedHash = 'f5d2a8635cd3196b347b0beb93a5b6be70309f8ab4529dbc022b35605dc54583';
const original = load(SEED);
const candidate = load(CANDIDATE);
const additions = candidate.cases.slice(original.cases.length);
const expectedCounts = {
  normalization: 8, grapheme: 10, shaping: 9, editing: 8,
  truncation: 8, fallback: 8, wrapping: 9, input: 7,
};
const prefixes = {
  normalization: 'NOR', grapheme: 'GRA', shaping: 'SHP', editing: 'EDT',
  truncation: 'TRU', fallback: 'FNT', wrapping: 'LAY', input: 'INP',
};
const observationCategories = new Set(['shaping', 'editing', 'fallback', 'wrapping', 'input']);

describe('Packet 04 candidate corpus (no human approvals)', () => {
  it('preserves original bytes and all 37 original case objects', () => {
    assert.equal(sha256(fs.readFileSync(SEED)), seedHash);
    assert.equal(original.cases.length, 37);
    assert.deepEqual(candidate.cases.slice(0, 37), original.cases);
    assert.equal(candidate.schemaVersion, original.schemaVersion);
    assert.equal(candidate.profile, original.profile);
    assert.equal(candidate.status, 'candidate');
  });

  it('has exactly 67 schema-valid cases, 60 distinct arrays, proper primary categories and 30 genuinely new arrays and purposes', () => {
    const result = validateCorpus(candidate);
    assert.equal(result.valid, true, JSON.stringify(result.errors));
    assert.equal(result.corpus?.cases.length, 67);
    assert.equal(additions.length, 30);
    const ids = new Set();
    const seenArrays = new Set(original.cases.map(c => JSON.stringify(c.scalars)));
    const seenCategoryPurposes = new Set(original.cases.map(c => c.category + ':' + c.purpose));
    const counts = Object.fromEntries(Object.keys(prefixes).map(cat => [cat, 0]));
    for (const c of candidate.cases) {
      assert.ok(!ids.has(c.id), 'duplicate ID ' + c.id);
      ids.add(c.id);
      assert.ok(Object.hasOwn(prefixes, c.category));
      assert.ok(c.id.startsWith(prefixes[c.category] + '-'));
      assert.equal(c.revision, 1);
      assert.equal(c.review, 'candidate');
      assert.equal(c.license, 'CC0-1.0-proposed');
      counts[c.category]++;
    }
    for (const c of additions) {
      const array = JSON.stringify(c.scalars);
      assert.ok(!seenArrays.has(array), 'duplicate scalar array ' + c.id);
      seenArrays.add(array);
      const intent = c.category + ':' + c.purpose;
      assert.ok(!seenCategoryPurposes.has(intent), 'duplicate same-category purpose ' + c.id);
      seenCategoryPurposes.add(intent);
      assert.ok(c.purpose.length > 15);
    }
    assert.equal(seenArrays.size, 60);
    assert.deepEqual(counts, expectedCounts);
    assert.ok(Object.values(counts).every(n => n >= 5));
  });

  it('keeps language and visual cases as observations, not automated assertions or approvals', () => {
    let normative = 0;
    let observational = 0;
    for (const c of additions) {
      if (observationCategories.has(c.category)) {
        assert.equal(c.oracle, 'observation');
        assert.equal(c.expected, null);
        assert.equal(c.requiresNativeReview, true);
        observational++;
      } else {
        assert.equal(c.oracle, c.category === 'truncation' ? 'policy-candidate' : 'standard-candidate');
        assert.equal(c.requiresNativeReview, false);
        assert.ok(c.expected);
        if (c.category === 'grapheme') assert.equal(c.expected.unicode, '18.0.0');
        normative++;
      }
    }
    assert.equal(normative, 11);
    assert.equal(observational, 19);
    assert.throws(() => loadCorpus(candidate), /stable|review/i);
    const loaded = loadCorpus(candidate, { mode: 'seed-draft' });
    assert.equal(loaded.corpus.cases.length, 67);
  });

  it('retains the rule-derived draft and policy expectations without a runtime-conformance claim', () => {
    // Independent literal expectations; candidate profile remains unreviewed.
    const expected = new Map([
      ['NOR-005', { form:'NFC', scalars:['0915','093C','094D'] }],
      ['NOR-006', { form:'NFC', scalars:['0929'] }],
      ['NOR-007', { form:'NFC', scalars:['0916','093C','093E','00C5'] }],
      ['GRA-008', { unicode:'18.0.0', scalarBoundaries:[0,2,4,6] }],
      ['GRA-009', { unicode:'18.0.0', scalarBoundaries:[0,1,3] }],
      ['TRU-005', { unit:'utf8', budget:9, scalars:['0915','094D','200C'] }],
      ['TRU-006', { unit:'utf8', budget:20, scalars:['0915','094D','0937','0020'] }],
      ['TRU-007', { unit:'utf8', budget:7, scalars:['092E','093E'] }],
      ['NOR-008', { form:'NFC', scalars:['0917','093C','093C','0042'] }],
      ['GRA-010', { unicode:'18.0.0', scalarBoundaries:[0,3,5,6] }],
      ['TRU-008', { unit:'utf8', budget:13, scalars:['0915','093C','094D','0937','0041'] }],
    ]);
    for (const c of additions) {
      if (!expected.has(c.id)) assert.equal(c.expected, null);
      else assert.deepEqual(c.expected, expected.get(c.id), c.id);
    }
  });

  it('rejects manipulated approval flags, duplicate IDs, invalid scalars and observation assertions', () => {
    const mutations = [
      q => { q.status = 'stable'; },
      q => { q.cases[37].review = 'approved'; },
      q => { q.cases[37].id = q.cases[0].id; },
      q => { q.cases[37].scalars[0] = 'D800'; },
      q => { q.cases[42].expected = { scalars:['0915'] }; },
      q => { q.cases[42].requiresNativeReview = false; },
      q => { q.cases[37].license = 'CC0-1.0'; },
    ];
    for (const mutate of mutations) {
      const clone = structuredClone(candidate);
      mutate(clone);
      assert.equal(validateCorpus(clone).valid, false);
    }
  });
});
