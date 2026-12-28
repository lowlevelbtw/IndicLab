import { EXIT_CODES, IndicLabError, type DecodedText } from './types.js';

const SCALAR_HEX_PATTERN = /^[0-9A-F]{4,6}$/;

/**
 * Parses and strictly validates a single canonical uppercase scalar hex string
 * (e.g. "0915", "1F600"). Rejects surrogates (D800..DFFF), values > 10FFFF,
 * lowercase hex, and non-canonical zero-padding.
 */
export function parseScalarHex(hex: string): number {
  if (typeof hex !== 'string' || !SCALAR_HEX_PATTERN.test(hex)) {
    throw new IndicLabError(
      'INVALID_SCALAR_HEX',
      `Invalid scalar hex token "${String(hex)}": expected 4 to 6 uppercase hex digits.`,
      EXIT_CODES.ERROR,
    );
  }

  const cp = Number.parseInt(hex, 16);
  if (!Number.isInteger(cp) || cp < 0 || cp > 0x10ffff) {
    throw new IndicLabError(
      'SCALAR_OUT_OF_RANGE',
      `Scalar U+${hex} is outside valid Unicode range (0000..10FFFF).`,
      EXIT_CODES.ERROR,
    );
  }

  if (cp >= 0xd800 && cp <= 0xdfff) {
    throw new IndicLabError(
      'SCALAR_SURROGATE',
      `Scalar U+${hex} is a UTF-16 surrogate code point and is not a valid Unicode scalar value.`,
      EXIT_CODES.ERROR,
    );
  }

  const canonical = cp.toString(16).toUpperCase().padStart(4, '0');
  if (hex !== canonical) {
    throw new IndicLabError(
      'NON_CANONICAL_SCALAR_HEX',
      `Scalar "${hex}" is not canonically formatted; expected "${canonical}".`,
      EXIT_CODES.ERROR,
    );
  }

  return cp;
}

/**
 * Computes UTF-8 byte length of a single valid Unicode scalar value.
 */
export function scalarUtf8Length(cp: number): number {
  if (cp <= 0x7f) return 1;
  if (cp <= 0x7ff) return 2;
  if (cp <= 0xffff) return 3;
  return 4;
}

/**
 * Computes UTF-16 code unit length of a single valid Unicode scalar value.
 */
export function scalarUtf16Length(cp: number): number {
  return cp > 0xffff ? 2 : 1;
}

/**
 * Decodes an array of canonical scalar hex strings into an exact JS string and
 * complete O(n) scalar <-> UTF-16 and scalar <-> UTF-8 offset maps without
 * performing any normalization (no silent NFC).
 */
export function decodeScalars(scalars: readonly string[]): DecodedText {
  const n = scalars.length;
  const codePoints: number[] = new Array(n);
  const scalarToUtf16: number[] = new Array(n + 1);
  const scalarToUtf8: number[] = new Array(n + 1);
  const parts: string[] = new Array(n);

  let utf16Pos = 0;
  let utf8Pos = 0;
  scalarToUtf16[0] = 0;
  scalarToUtf8[0] = 0;

  for (let i = 0; i < n; i++) {
    const hex = scalars[i];
    if (hex === undefined) {
      throw new IndicLabError(
        'INVALID_SCALAR_HEX',
        `Missing scalar at index ${i}.`,
        EXIT_CODES.ERROR,
      );
    }
    const cp = parseScalarHex(hex);
    codePoints[i] = cp;
    parts[i] = String.fromCodePoint(cp);
    utf16Pos += scalarUtf16Length(cp);
    utf8Pos += scalarUtf8Length(cp);
    scalarToUtf16[i + 1] = utf16Pos;
    scalarToUtf8[i + 1] = utf8Pos;
  }

  return {
    scalars: [...scalars],
    codePoints,
    text: parts.join(''),
    scalarCount: n,
    utf16Length: utf16Pos,
    utf8ByteLength: utf8Pos,
    scalarToUtf16,
    scalarToUtf8,
  };
}

/**
 * Encodes a well-formed JS string to canonical scalar hex array.
 * Rejects lone surrogates (ill-formed UTF-16) explicitly.
 */
export function encodeTextToScalars(text: string): string[] {
  const result: string[] = [];
  for (let i = 0; i < text.length; ) {
    const unit = text.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      if (i + 1 >= text.length) {
        throw new IndicLabError(
          'ILL_FORMED_UTF16',
          `Lone high surrogate U+${unit.toString(16).toUpperCase()} at UTF-16 index ${i}.`,
          EXIT_CODES.ERROR,
        );
      }
      const next = text.charCodeAt(i + 1);
      if (next < 0xdc00 || next > 0xdfff) {
        throw new IndicLabError(
          'ILL_FORMED_UTF16',
          `Unpaired high surrogate U+${unit.toString(16).toUpperCase()} at UTF-16 index ${i}.`,
          EXIT_CODES.ERROR,
        );
      }
      const cp = text.codePointAt(i)!;
      result.push(cp.toString(16).toUpperCase().padStart(4, '0'));
      i += 2;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      throw new IndicLabError(
        'ILL_FORMED_UTF16',
        `Lone low surrogate U+${unit.toString(16).toUpperCase()} at UTF-16 index ${i}.`,
        EXIT_CODES.ERROR,
      );
    } else {
      result.push(unit.toString(16).toUpperCase().padStart(4, '0'));
      i += 1;
    }
  }
  return result;
}

export function scalarOffsetToUtf16(
  decoded: DecodedText,
  scalarOffset: number,
): number {
  if (
    !Number.isInteger(scalarOffset) ||
    scalarOffset < 0 ||
    scalarOffset > decoded.scalarCount
  ) {
    throw new IndicLabError(
      'OFFSET_OUT_OF_RANGE',
      `Scalar offset ${scalarOffset} out of range [0, ${decoded.scalarCount}].`,
      EXIT_CODES.ERROR,
    );
  }
  return decoded.scalarToUtf16[scalarOffset]!;
}

export function utf16OffsetToScalar(
  decoded: DecodedText,
  utf16Offset: number,
): number {
  if (
    !Number.isInteger(utf16Offset) ||
    utf16Offset < 0 ||
    utf16Offset > decoded.utf16Length
  ) {
    throw new IndicLabError(
      'OFFSET_OUT_OF_RANGE',
      `UTF-16 offset ${utf16Offset} out of range [0, ${decoded.utf16Length}].`,
      EXIT_CODES.ERROR,
    );
  }
  // Binary search in strictly increasing scalarToUtf16.
  let lo = 0;
  let hi = decoded.scalarCount;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const val = decoded.scalarToUtf16[mid]!;
    if (val === utf16Offset) return mid;
    if (val < utf16Offset) lo = mid + 1;
    else hi = mid - 1;
  }
  throw new IndicLabError(
    'MID_SURROGATE_OFFSET',
    `UTF-16 offset ${utf16Offset} falls inside a surrogate pair and does not align to a scalar boundary.`,
    EXIT_CODES.ERROR,
  );
}

export function scalarOffsetToUtf8(
  decoded: DecodedText,
  scalarOffset: number,
): number {
  if (
    !Number.isInteger(scalarOffset) ||
    scalarOffset < 0 ||
    scalarOffset > decoded.scalarCount
  ) {
    throw new IndicLabError(
      'OFFSET_OUT_OF_RANGE',
      `Scalar offset ${scalarOffset} out of range [0, ${decoded.scalarCount}].`,
      EXIT_CODES.ERROR,
    );
  }
  return decoded.scalarToUtf8[scalarOffset]!;
}

export function utf8OffsetToScalar(
  decoded: DecodedText,
  utf8Offset: number,
): number {
  if (
    !Number.isInteger(utf8Offset) ||
    utf8Offset < 0 ||
    utf8Offset > decoded.utf8ByteLength
  ) {
    throw new IndicLabError(
      'OFFSET_OUT_OF_RANGE',
      `UTF-8 offset ${utf8Offset} out of range [0, ${decoded.utf8ByteLength}].`,
      EXIT_CODES.ERROR,
    );
  }
  let lo = 0;
  let hi = decoded.scalarCount;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const val = decoded.scalarToUtf8[mid]!;
    if (val === utf8Offset) return mid;
    if (val < utf8Offset) lo = mid + 1;
    else hi = mid - 1;
  }
  throw new IndicLabError(
    'MID_UTF8_SEQUENCE_OFFSET',
    `UTF-8 byte offset ${utf8Offset} falls inside a multibyte scalar sequence.`,
    EXIT_CODES.ERROR,
  );
}

export function scalarBoundariesToUtf16(
  decoded: DecodedText,
  scalarBoundaries: readonly number[],
): number[] {
  return scalarBoundaries.map((b) => scalarOffsetToUtf16(decoded, b));
}

export function utf16BoundariesToScalar(
  decoded: DecodedText,
  utf16Boundaries: readonly number[],
): number[] {
  return utf16Boundaries.map((b) => utf16OffsetToScalar(decoded, b));
}
