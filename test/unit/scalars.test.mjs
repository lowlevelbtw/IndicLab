import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeScalars,
  encodeTextToScalars,
  parseScalarHex,
  scalarBoundariesToUtf16,
  scalarOffsetToUtf16,
  scalarOffsetToUtf8,
  utf16BoundariesToScalar,
  utf16OffsetToScalar,
  utf8OffsetToScalar,
} from '../../dist/core/scalars.js';

describe('scalars: exact decode and offset conversion', () => {
  it('handles empty scalar array', () => {
    const d = decodeScalars([]);
    assert.equal(d.text, '');
    assert.equal(d.scalarCount, 0);
    assert.equal(d.utf16Length, 0);
    assert.equal(d.utf8ByteLength, 0);
    assert.deepEqual(d.scalarToUtf16, [0]);
    assert.deepEqual(d.scalarToUtf8, [0]);
    assert.equal(scalarOffsetToUtf16(d, 0), 0);
    assert.equal(utf16OffsetToScalar(d, 0), 0);
    assert.equal(scalarOffsetToUtf8(d, 0), 0);
    assert.equal(utf8OffsetToScalar(d, 0), 0);
  });

  it('decodes Devanagari conjunct क्षि without silent normalization', () => {
    const d = decodeScalars(['0915', '094D', '0937', '093F']);
    assert.equal(d.text, 'क्षि');
    assert.equal(d.scalarCount, 4);
    assert.equal(d.utf16Length, 4);
    assert.equal(d.utf8ByteLength, 12);
    assert.deepEqual(encodeTextToScalars(d.text), ['0915', '094D', '0937', '093F']);

    // Precomposed nukta U+0958 must NOT be silently normalized to 0915+093C
    const nukta = decodeScalars(['0958']);
    assert.equal(nukta.scalarCount, 1);
    assert.equal(nukta.text, '\u0958');
    assert.notEqual(nukta.text, '\u0915\u093C');
  });

  it('handles astral mixed text (ASCII + emoji + Devanagari) and roundtrips offsets', () => {
    // A (1 utf16, 1 utf8), 😀 (2 utf16, 4 utf8), क ् ष ि (4 utf16, 12 utf8)
    const d = decodeScalars(['0041', '1F600', '0915', '094D', '0937', '093F']);
    assert.equal(d.text, 'A😀क्षि');
    assert.equal(d.scalarCount, 6);
    assert.equal(d.utf16Length, 7);
    assert.equal(d.utf8ByteLength, 17);
    assert.deepEqual(d.scalarToUtf16, [0, 1, 3, 4, 5, 6, 7]);
    assert.deepEqual(d.scalarToUtf8, [0, 1, 5, 8, 11, 14, 17]);

    const scalarBounds = [0, 1, 2, 6];
    const utf16Bounds = scalarBoundariesToUtf16(d, scalarBounds);
    assert.deepEqual(utf16Bounds, [0, 1, 3, 7]);
    assert.deepEqual(utf16BoundariesToScalar(d, utf16Bounds), scalarBounds);

    for (let i = 0; i <= d.scalarCount; i++) {
      assert.equal(utf16OffsetToScalar(d, scalarOffsetToUtf16(d, i)), i);
      assert.equal(utf8OffsetToScalar(d, scalarOffsetToUtf8(d, i)), i);
    }

    // Reject mid-surrogate UTF-16 offset (index 2 is inside 😀)
    assert.throws(() => utf16OffsetToScalar(d, 2), { code: 'MID_SURROGATE_OFFSET' });
    // Reject mid-UTF-8 byte offset (index 2, 3, 4 are inside 😀; index 6 is inside क)
    assert.throws(() => utf8OffsetToScalar(d, 2), { code: 'MID_UTF8_SEQUENCE_OFFSET' });
    assert.throws(() => utf8OffsetToScalar(d, 6), { code: 'MID_UTF8_SEQUENCE_OFFSET' });
    // Reject out-of-range offsets
    assert.throws(() => scalarOffsetToUtf16(d, -1), { code: 'OFFSET_OUT_OF_RANGE' });
    assert.throws(() => scalarOffsetToUtf16(d, 7), { code: 'OFFSET_OUT_OF_RANGE' });
  });

  it('rejects surrogate code points, out-of-range, lowercase, and non-canonical hex', () => {
    assert.throws(() => parseScalarHex('D800'), { code: 'SCALAR_SURROGATE' });
    assert.throws(() => parseScalarHex('DFFF'), { code: 'SCALAR_SURROGATE' });
    assert.throws(() => parseScalarHex('110000'), { code: 'SCALAR_OUT_OF_RANGE' });
    assert.throws(() => parseScalarHex('091a'), { code: 'INVALID_SCALAR_HEX' });
    assert.throws(() => parseScalarHex('00041'), { code: 'NON_CANONICAL_SCALAR_HEX' });
    assert.throws(() => parseScalarHex('000915'), { code: 'NON_CANONICAL_SCALAR_HEX' });
    assert.throws(() => parseScalarHex('915'), { code: 'INVALID_SCALAR_HEX' });
    assert.throws(() => parseScalarHex('ZZZZ'), { code: 'INVALID_SCALAR_HEX' });
    assert.equal(parseScalarHex('0000'), 0);
    assert.equal(parseScalarHex('10FFFF'), 0x10ffff);
  });

  it('rejects ill-formed UTF-16 lone surrogates in encodeTextToScalars', () => {
    assert.throws(() => encodeTextToScalars('\uD800'), { code: 'ILL_FORMED_UTF16' });
    assert.throws(() => encodeTextToScalars('\uDC00'), { code: 'ILL_FORMED_UTF16' });
    assert.throws(() => encodeTextToScalars('\uD800A'), { code: 'ILL_FORMED_UTF16' });
  });
});
