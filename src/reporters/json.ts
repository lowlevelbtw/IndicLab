import type { RunReport } from '../core/types.js';
import { canonicalJsonStringify } from '../core/canonical.js';

/**
 * Formats a RunReport as deterministic JSON.
 * `generatedAt` is explicitly kept separate from the canonical `body` and
 * `bodyDigest` so consumers can compare `body` deterministically across runs.
 */
export function formatJsonReport(report: RunReport): string {
  // Parse canonical body so key order is strictly deterministic while output
  // remains human-readable with 2-space indentation.
  const deterministicPayload = {
    generatedAt: report.generatedAt,
    bodyDigest: report.bodyDigest,
    body: JSON.parse(canonicalJsonStringify(report.body)) as unknown,
  };
  return `${JSON.stringify(deterministicPayload, null, 2)}\n`;
}
