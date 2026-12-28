import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  DEFAULT_SECURITY_LIMITS,
  EXIT_CODES,
  IndicLabError,
  type SecurityLimits,
} from './types.js';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const FATAL_UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });

/**
 * Checks whether a JS string contains any unpaired UTF-16 surrogate code unit.
 */
export function hasUnpairedSurrogate(str: string): boolean {
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 >= str.length) return true;
      const next = str.charCodeAt(i + 1);
      if (next < 0xdc00 || next > 0xdfff) return true;
      i++; // valid surrogate pair
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

/**
 * Linear-time scan of raw JSON text to enforce maximum nesting depth before
 * calling JSON.parse, preventing stack overflow on deeply nested attacker JSON.
 */
function assertJsonDepthWithinLimit(rawText: string, maxDepth: number): void {
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < rawText.length; i++) {
    const ch = rawText.charCodeAt(i);
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === 0x5c /* \ */) {
        escaped = true;
      } else if (ch === 0x22 /* " */) {
        inString = false;
      }
      continue;
    }

    if (ch === 0x22 /* " */) {
      inString = true;
    } else if (ch === 0x7b /* { */ || ch === 0x5b /* [ */) {
      depth++;
      if (depth > maxDepth) {
        throw new IndicLabError(
          'JSON_DEPTH_EXCEEDED',
          `JSON nesting depth exceeds maximum allowed depth of ${maxDepth}.`,
          EXIT_CODES.ERROR,
        );
      }
    } else if (ch === 0x7d /* } */ || ch === 0x5d /* ] */) {
      depth--;
    }
  }
}

/**
 * Strictly decodes UTF-8 bytes without silent U+FFFD replacement (ILAB-08).
 */
export function decodeUtf8Strict(rawBytes: Uint8Array | Buffer): string {
  try {
    return FATAL_UTF8_DECODER.decode(rawBytes);
  } catch {
    throw new IndicLabError(
      'INVALID_UTF8',
      'Input contains invalid UTF-8 byte sequence(s).',
      EXIT_CODES.ERROR,
    );
  }
}

/**
 * Safely parses JSON with strict UTF-8 decoding, byte-size ceiling, linear-time
 * depth check, unpaired-surrogate rejection in string values, and
 * prototype-pollution key rejection (__proto__, constructor, prototype).
 */
export function safeJsonParse(
  rawInput: string | Buffer | Uint8Array,
  limits: Partial<SecurityLimits> = {},
): unknown {
  const effectiveLimits: SecurityLimits = {
    ...DEFAULT_SECURITY_LIMITS,
    ...limits,
  };

  const byteLength =
    typeof rawInput === 'string'
      ? Buffer.byteLength(rawInput, 'utf8')
      : rawInput.byteLength;

  if (byteLength > effectiveLimits.maxJsonBytes) {
    throw new IndicLabError(
      'INPUT_TOO_LARGE',
      `JSON input size (${byteLength} bytes) exceeds limit (${effectiveLimits.maxJsonBytes} bytes).`,
      EXIT_CODES.ERROR,
    );
  }

  const rawText =
    typeof rawInput === 'string' ? rawInput : decodeUtf8Strict(rawInput);

  if (rawText.length === 0) {
    throw new IndicLabError(
      'INVALID_JSON',
      'JSON input is empty.',
      EXIT_CODES.ERROR,
    );
  }

  assertJsonDepthWithinLimit(rawText, effectiveLimits.maxJsonDepth);

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText, (key, value: unknown) => {
      if (FORBIDDEN_KEYS.has(key)) {
        throw new IndicLabError(
          'PROTOTYPE_POLLUTION_KEY',
          `Forbidden property key "${key}" detected in JSON input.`,
          EXIT_CODES.ERROR,
        );
      }
      if (typeof key === 'string' && hasUnpairedSurrogate(key)) {
        throw new IndicLabError(
          'INVALID_UTF8',
          'JSON key contains an unpaired UTF-16 surrogate.',
          EXIT_CODES.ERROR,
        );
      }
      if (typeof value === 'string' && hasUnpairedSurrogate(value)) {
        throw new IndicLabError(
          'INVALID_UTF8',
          'JSON string value contains an unpaired UTF-16 surrogate.',
          EXIT_CODES.ERROR,
        );
      }
      return value;
    });
  } catch (err) {
    if (err instanceof IndicLabError) {
      throw err;
    }
    throw new IndicLabError(
      'INVALID_JSON',
      `Failed to parse JSON: ${err instanceof Error ? err.message : String(err)}`,
      EXIT_CODES.ERROR,
    );
  }

  assertNoForbiddenKeys(parsed, effectiveLimits.maxJsonDepth);
  return parsed;
}

/**
 * Recursively checks an already-parsed JS value for prototype-pollution keys,
 * excessive nesting depth, and cycles.
 */
export function assertNoForbiddenKeys(
  value: unknown,
  maxDepth: number = DEFAULT_SECURITY_LIMITS.maxJsonDepth,
  currentDepth = 0,
  seen: Set<object> = new Set(),
): void {
  if (currentDepth > maxDepth) {
    throw new IndicLabError(
      'JSON_DEPTH_EXCEEDED',
      `Object nesting depth exceeds maximum allowed depth of ${maxDepth}.`,
      EXIT_CODES.ERROR,
    );
  }
  if (value === null || typeof value !== 'object') {
    return;
  }
  if (seen.has(value)) {
    throw new IndicLabError(
      'CYCLIC_DATA',
      'Cyclic object reference detected.',
      EXIT_CODES.ERROR,
    );
  }
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) {
        assertNoForbiddenKeys(value[i], maxDepth, currentDepth + 1, seen);
      }
      return;
    }
    const ownKeys = Object.getOwnPropertyNames(value);
    for (const key of ownKeys) {
      if (FORBIDDEN_KEYS.has(key)) {
        throw new IndicLabError(
          'PROTOTYPE_POLLUTION_KEY',
          `Forbidden property key "${key}" detected.`,
          EXIT_CODES.ERROR,
        );
      }
      assertNoForbiddenKeys(
        (value as Record<string, unknown>)[key],
        maxDepth,
        currentDepth + 1,
        seen,
      );
    }
  } finally {
    seen.delete(value);
  }
}

/**
 * Helper to lstat a path without throwing on ENOENT (unlike existsSync,
 * lstatSync detects dangling symlinks).
 */
function lstatOrNull(p: string): fs.Stats | null {
  try {
    return fs.lstatSync(p);
  } catch (err) {
    if (
      err &&
      typeof err === 'object' &&
      'code' in err &&
      (err.code === 'ENOENT' || err.code === 'ENOTDIR')
    ) {
      return null;
    }
    throw err;
  }
}

/**
 * Resolves a path strictly within `baseDir`, rejecting null bytes, `..`
 * traversal outside `baseDir`, and ANY symbolic link (internal, external,
 * parent-directory, or dangling) inside `baseDir` (ILAB-07).
 */
export function resolveSafePath(
  targetPath: string,
  baseDir: string,
  options: { readonly mustExist?: boolean } = {},
): string {
  if (typeof targetPath !== 'string' || targetPath.trim().length === 0) {
    throw new IndicLabError(
      'INVALID_PATH',
      'Path must be a non-empty string.',
      EXIT_CODES.ERROR,
    );
  }
  if (targetPath.includes('\0')) {
    throw new IndicLabError(
      'PATH_TRAVERSAL',
      'Path contains null byte.',
      EXIT_CODES.ERROR,
    );
  }

  const resolvedBase = path.resolve(baseDir);
  const realBase = fs.existsSync(resolvedBase)
    ? fs.realpathSync(resolvedBase)
    : resolvedBase;

  const candidate = path.resolve(realBase, targetPath);
  const relativeToBase = path.relative(realBase, candidate);
  if (relativeToBase.startsWith('..') || path.isAbsolute(relativeToBase)) {
    throw new IndicLabError(
      'PATH_TRAVERSAL',
      `Path "${targetPath}" escapes allowed base directory.`,
      EXIT_CODES.ERROR,
    );
  }

  // Walk every path segment from realBase down to candidate using lstatSync
  // so internal, external, parent-directory, and dangling symlinks are all
  // rejected before any realpath resolution (ILAB-07).
  const segments = relativeToBase === '' ? [] : relativeToBase.split(path.sep);
  let cursor = realBase;
  for (const seg of segments) {
    cursor = path.join(cursor, seg);
    const st = lstatOrNull(cursor);
    if (st !== null) {
      if (st.isSymbolicLink()) {
        throw new IndicLabError(
          'SYMLINK_ESCAPE',
          `Refusing to follow symbolic link at "${seg}".`,
          EXIT_CODES.ERROR,
        );
      }
    }
  }

  const finalStat = lstatOrNull(candidate);
  if (finalStat === null) {
    if (options.mustExist) {
      throw new IndicLabError(
        'FILE_NOT_FOUND',
        `File not found: "${targetPath}".`,
        EXIT_CODES.ERROR,
      );
    }
    return candidate;
  }

  if (finalStat.isSymbolicLink()) {
    throw new IndicLabError(
      'SYMLINK_ESCAPE',
      `Refusing to follow symbolic link "${targetPath}".`,
      EXIT_CODES.ERROR,
    );
  }

  return candidate;
}

/**
 * Unified bounded regular-file reader used across corpus, manifest, assets,
 * and saved report reads (ILAB-06 & ILAB-08).
 *
 * - Rejects null bytes, symlinks (lstat + O_NOFOLLOW), and non-regular files
 *   (FIFOs, sockets, devices, directories) BEFORE blocking open.
 * - Uses O_NONBLOCK on POSIX so a TOCTOU swap to a FIFO cannot hang.
 * - Verifies fstat(fd).isFile() and fstat(fd).size <= maxBytes.
 * - Reads incrementally up to maxBytes + 1 bytes so growing or sparse files
 *   cannot cause unbounded allocation; always closes fd on all paths.
 */
export function readRegularFileBounded(
  filePath: string,
  options: {
    readonly baseDir?: string;
    readonly maxBytes?: number;
    readonly rejectSymlinks?: boolean;
  } = {},
): { rawBytes: Buffer; resolvedPath: string } {
  if (typeof filePath !== 'string' || filePath.trim().length === 0) {
    throw new IndicLabError('INVALID_PATH', 'File path must be a non-empty string.', EXIT_CODES.ERROR);
  }
  if (filePath.includes('\0')) {
    throw new IndicLabError('PATH_TRAVERSAL', 'Path contains null byte.', EXIT_CODES.ERROR);
  }

  const maxBytes = options.maxBytes ?? DEFAULT_SECURITY_LIMITS.maxJsonBytes;
  const rejectSymlinks = options.rejectSymlinks ?? true;

  const resolvedPath = options.baseDir
    ? resolveSafePath(filePath, options.baseDir, { mustExist: true })
    : path.resolve(filePath);

  const lstat = lstatOrNull(resolvedPath);
  if (lstat === null) {
    throw new IndicLabError(
      'FILE_NOT_FOUND',
      `File not found: "${filePath}".`,
      EXIT_CODES.ERROR,
    );
  }
  if (lstat.isSymbolicLink()) {
    if (rejectSymlinks) {
      throw new IndicLabError(
        'SYMLINK_ESCAPE',
        `Refusing to read symbolic link: "${filePath}".`,
        EXIT_CODES.ERROR,
      );
    }
  } else if (!lstat.isFile()) {
    throw new IndicLabError(
      'INVALID_FILE',
      `Path is not a regular file (e.g. directory, FIFO, socket, or device): "${filePath}".`,
      EXIT_CODES.ERROR,
    );
  }

  let openFlags = fs.constants.O_RDONLY;
  if (rejectSymlinks && typeof fs.constants.O_NOFOLLOW === 'number') {
    openFlags |= fs.constants.O_NOFOLLOW;
  }
  if (typeof fs.constants.O_NONBLOCK === 'number') {
    openFlags |= fs.constants.O_NONBLOCK;
  }

  let fd: number;
  try {
    fd = fs.openSync(resolvedPath, openFlags);
  } catch (err) {
    const errCode =
      err && typeof err === 'object' && 'code' in err ? String(err.code) : '';
    if (errCode === 'ELOOP') {
      throw new IndicLabError(
        'SYMLINK_ESCAPE',
        `Refusing to follow symbolic link: "${filePath}".`,
        EXIT_CODES.ERROR,
      );
    }
    if (errCode === 'ENOENT') {
      throw new IndicLabError(
        'FILE_NOT_FOUND',
        `File not found: "${filePath}".`,
        EXIT_CODES.ERROR,
      );
    }
    throw new IndicLabError(
      'FILE_READ_ERROR',
      `Failed to open "${filePath}": ${err instanceof Error ? err.message : String(err)}`,
      EXIT_CODES.ERROR,
    );
  }

  try {
    const fstat = fs.fstatSync(fd);
    if (!fstat.isFile()) {
      throw new IndicLabError(
        'INVALID_FILE',
        `Opened descriptor is not a regular file: "${filePath}".`,
        EXIT_CODES.ERROR,
      );
    }
    if (fstat.size > maxBytes) {
      throw new IndicLabError(
        'INPUT_TOO_LARGE',
        `File size (${fstat.size} bytes) exceeds limit (${maxBytes} bytes).`,
        EXIT_CODES.ERROR,
      );
    }

    const chunks: Buffer[] = [];
    const chunkSize = 64 * 1024;
    let total = 0;

    while (true) {
      const remainingPlusOne = maxBytes - total + 1;
      const toRead = Math.min(chunkSize, remainingPlusOne);
      const buf = Buffer.allocUnsafe(toRead);
      const bytesRead = fs.readSync(fd, buf, 0, toRead, null);
      if (bytesRead === 0) break;
      total += bytesRead;
      if (total > maxBytes) {
        throw new IndicLabError(
          'INPUT_TOO_LARGE',
          `File content exceeds maximum allowed size (${maxBytes} bytes).`,
          EXIT_CODES.ERROR,
        );
      }
      chunks.push(bytesRead === toRead ? buf : buf.subarray(0, bytesRead));
    }

    return {
      rawBytes: chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks, total),
      resolvedPath,
    };
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      // ignore close error
    }
  }
}

/**
 * Checks that an output path does not point to any protected input file.
 */
export function assertNotOverwritingInput(
  outputPath: string,
  inputPaths: readonly string[],
): void {
  const resolvedOut = path.resolve(outputPath);
  const outStat = lstatOrNull(resolvedOut);
  const realOut = outStat !== null && fs.existsSync(resolvedOut)
    ? fs.realpathSync(resolvedOut)
    : resolvedOut;

  for (const inp of inputPaths) {
    if (!inp) continue;
    const resolvedIn = path.resolve(inp);
    const inStat = lstatOrNull(resolvedIn);
    const realIn = inStat !== null && fs.existsSync(resolvedIn)
      ? fs.realpathSync(resolvedIn)
      : resolvedIn;
    const sameInode =
      outStat !== null &&
      inStat !== null &&
      outStat.ino !== 0 &&
      outStat.dev === inStat.dev &&
      outStat.ino === inStat.ino;
    if (resolvedOut === resolvedIn || realOut === realIn || sameInode) {
      throw new IndicLabError(
        'OVERWRITE_INPUT_REFUSED',
        'Refusing to overwrite an input file (or hardlink alias) with report output.',
        EXIT_CODES.ERROR,
      );
    }
  }
}

/**
 * Atomically writes UTF-8 content within an explicit base directory, enforcing
 * symlink rejection (internal, external, parent, and dangling), output size
 * ceilings, and non-overwrite of input files (ILAB-07).
 */
export function writeFileAtomic(
  targetPath: string,
  content: string,
  options: {
    readonly baseDir: string;
    readonly inputPaths?: readonly string[];
    readonly maxOutputBytes?: number;
    /** Publish only a new destination; never replace an existing path. */
    readonly exclusive?: boolean;
  },
): string {
  const maxBytes =
    options.maxOutputBytes ?? DEFAULT_SECURITY_LIMITS.maxOutputBytes;
  const byteLength = Buffer.byteLength(content, 'utf8');
  if (byteLength > maxBytes) {
    throw new IndicLabError(
      'OUTPUT_TOO_LARGE',
      `Output size (${byteLength} bytes) exceeds limit (${maxBytes} bytes).`,
      EXIT_CODES.ERROR,
    );
  }

  const safeTarget = resolveSafePath(targetPath, options.baseDir, {
    mustExist: false,
  });

  if (options.inputPaths && options.inputPaths.length > 0) {
    assertNotOverwritingInput(safeTarget, options.inputPaths);
  }

  // Re-check target via lstat (catches dangling symlinks too).
  const targetStat = lstatOrNull(safeTarget);
  if (options.exclusive && targetStat !== null) {
    throw new IndicLabError('OUTPUT_EXISTS', 'Output destination already exists; choose a new file.', EXIT_CODES.ERROR);
  }
  if (targetStat !== null && targetStat.isSymbolicLink()) {
    throw new IndicLabError(
      'SYMLINK_ESCAPE',
      'Refusing to write through a symbolic link target.',
      EXIT_CODES.ERROR,
    );
  }
  if (targetStat !== null && !targetStat.isFile()) {
    throw new IndicLabError(
      'INVALID_FILE',
      'Refusing to overwrite a non-regular file target.',
      EXIT_CODES.ERROR,
    );
  }

  const dir = path.dirname(safeTarget);
  fs.mkdirSync(dir, { recursive: true });
  // Re-verify safeTarget containment and no symlinks after mkdirSync.
  resolveSafePath(safeTarget, options.baseDir, { mustExist: false });

  const realDir = fs.realpathSync(dir);
  const tmpName = `.indiclab-tmp-${process.pid}-${crypto.randomBytes(8).toString('hex')}`;
  const tmpPath = path.join(realDir, tmpName);
  const fd = fs.openSync(tmpPath, 'wx', 0o600);
  try {
    fs.writeFileSync(fd, content, 'utf8');
    fs.fsyncSync(fd);
  } catch (err) {
    try {
      fs.closeSync(fd);
    } catch {
      // ignore close error
    }
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
  fs.closeSync(fd);

  try {
    // Final lstat check before rename to narrow TOCTOU window.
    const preRename = lstatOrNull(safeTarget);
    if (preRename !== null && preRename.isSymbolicLink()) {
      throw new IndicLabError(
        'SYMLINK_ESCAPE',
        'Refusing to rename over a symbolic link target.',
        EXIT_CODES.ERROR,
      );
    }
    if (options.exclusive) {
      // Same-directory hardlink publishes the complete fsynced file without
      // replacement, including when another process wins the creation race.
      try { fs.linkSync(tmpPath, safeTarget); }
      catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
          throw new IndicLabError('OUTPUT_EXISTS', 'Output destination already exists; choose a new file.', EXIT_CODES.ERROR);
        }
        throw err;
      }
      fs.unlinkSync(tmpPath);
    } else fs.renameSync(tmpPath, safeTarget);
  } catch (err) {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }

  return safeTarget;
}

/**
 * Strips ANSI escape sequences and replaces C0/C1 control characters so
 * untrusted strings cannot spoof terminal output. Single-line by default.
 */
export function sanitizeTerminalText(
  input: string,
  options: { readonly allowNewlines?: boolean } = {},
): string {
  // Remove CSI/OSC/single-char ANSI escape sequences first.
  // eslint-disable-next-line no-control-regex
  const withoutAnsi = input.replace(/\x1B(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1B]*(?:\x07|\x1B\\)|[@-Z\\-_])/g, '');
  let out = '';
  for (let i = 0; i < withoutAnsi.length; i++) {
    const code = withoutAnsi.charCodeAt(i);
    if (options.allowNewlines && (code === 0x0a || code === 0x09)) {
      out += withoutAnsi[i];
    } else if (
      (code >= 0x00 && code <= 0x1f) ||
      (code >= 0x7f && code <= 0x9f) ||
      code === 0x061c ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    ) {
      out += `\\u{${code.toString(16).toUpperCase().padStart(2, '0')}}`;
    } else {
      out += withoutAnsi[i];
    }
  }
  return out;
}
