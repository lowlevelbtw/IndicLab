import type { RunReport } from '../core/types.js';
import { sanitizeTerminalText } from '../core/security.js';

function clean(v: unknown): string {
  return sanitizeTerminalText(String(v), { allowNewlines: false });
}

/**
 * Formats a RunReport for safe single-line-per-entry terminal display:
 * sanitizes ALL untrusted printable fields (including verdict, category, id,
 * oracle, mode, profile, adapter metadata, digests, and messages) (ILAB-05).
 */
export function formatCliReport(report: RunReport): string {
  const { body } = report;
  const s = body.summary;
  const lines: string[] = [
    `IndicLab ${clean(body.toolVersion)} | Profile: ${clean(body.profile)} | Mode: ${clean(body.mode)}`,
    `Disclaimer: ${clean(body.reviewDisclaimer)}`,
    `Adapter: ${clean(body.adapter.id)} (${clean(body.adapter.version)}) | Unicode declared: ${clean(body.adapter.unicodeVersion ?? 'unknown')}`,
    `Corpus SHA-256: ${clean(body.corpusDigest)}`,
    `Body SHA-256:   ${clean(report.bodyDigest)}`,
    `Generated At:   ${clean(report.generatedAt)}`,
    `Summary: total=${s.totalCases} required=${s.requiredCases} (pass=${s.requiredPassed}, fail=${s.requiredFailed}, incomplete=${s.requiredIncomplete}) optional=${s.optionalCases}`,
    `Counts: pass=${s.countsByVerdict.pass} fail=${s.countsByVerdict.fail} observation=${s.countsByVerdict.observation} needs-review=${s.countsByVerdict['needs-review']} unsupported=${s.countsByVerdict.unsupported} version-mismatch=${s.countsByVerdict['version-mismatch']} error=${s.countsByVerdict.error}`,
    `Exit Code: ${body.exitCode}`,
    '',
  ];

  for (const r of body.results) {
    const reqTag = r.required ? 'REQ' : 'OPT';
    const msg = r.message !== undefined ? ` — ${clean(r.message)}` : '';
    lines.push(
      `  [${clean(r.verdict).toUpperCase()}] ${clean(r.id)} (${reqTag}, ${clean(r.category)}, scalars=${r.scalarCount}, utf16=${r.utf16Length}, utf8=${r.utf8ByteLength})${msg}`,
    );
  }

  return `${lines.join('\n')}\n`;
}
