import crypto from 'node:crypto';
import { EXIT_CODES, IndicLabError, type CorpusCase } from './types.js';

function isPlainJsonObject(value: object): boolean {
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function stringifyInternal(value: unknown, seen: Set<object>): string {
  if (value === null) {
    return 'null';
  }
  const t = typeof value;
  if (t === 'boolean' || t === 'string') {
    return JSON.stringify(value);
  }
  if (t === 'number') {
    if (!Number.isFinite(value)) {
      throw new IndicLabError(
        'NON_JSON_VALUE',
        'Canonical JSON cannot serialize non-finite numbers (NaN/Infinity).',
        EXIT_CODES.ERROR,
      );
    }
    return JSON.stringify(value);
  }
  if (t !== 'object') {
    throw new IndicLabError(
      'NON_JSON_VALUE',
      `Canonical JSON cannot serialize value of type "${t}".`,
      EXIT_CODES.ERROR,
    );
  }

  const objRef = value as object;
  if (seen.has(objRef)) {
    throw new IndicLabError(
      'CYCLIC_DATA',
      'Canonical JSON cannot serialize cyclic object references.',
      EXIT_CODES.ERROR,
    );
  }

  seen.add(objRef);
  try {
    if (Array.isArray(objRef)) {
      const items: string[] = [];
      for (let i = 0; i < objRef.length; i++) {
        const item: unknown = objRef[i];
        items.push(item === undefined ? 'null' : stringifyInternal(item, seen));
      }
      return `[${items.join(',')}]`;
    }

    if (!isPlainJsonObject(objRef)) {
      throw new IndicLabError(
        'NON_JSON_VALUE',
        'Canonical JSON only supports plain objects and arrays (not Date, RegExp, Map, Set, or class instances).',
        EXIT_CODES.ERROR,
      );
    }

    const obj = objRef as Record<string, unknown>;
    const keys = Object.keys(obj).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const pairs: string[] = [];
    for (const key of keys) {
      const v = obj[key];
      if (v === undefined) continue;
      pairs.push(`${JSON.stringify(key)}:${stringifyInternal(v, seen)}`);
    }
    return `{${pairs.join(',')}}`;
  } finally {
    seen.delete(objRef);
  }
}

/**
 * Deterministic canonical JSON serialization with lexicographically sorted
 * object keys (ASCII/UTF-16 code-unit order, locale-independent).
 * Rejects cycles, non-finite numbers, BigInt/functions/symbols, and non-plain
 * objects (Date, RegExp, Map, Set, class instances).
 */
export function canonicalJsonStringify(value: unknown): string {
  return stringifyInternal(value, new Set<object>());
}

export function sha256Hex(data: string | Buffer): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export function computeCaseDigest(testCase: CorpusCase): string {
  return sha256Hex(canonicalJsonStringify(testCase));
}

/**
 * Locale-independent stable ASCII sort by case ID.
 */
export function sortCasesDeterministically<T extends { readonly id: string }>(
  cases: readonly T[],
): T[] {
  return [...cases].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
