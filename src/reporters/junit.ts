import type { CaseResult, RunReport } from '../core/types.js';

/**
 * Escapes a string for safe inclusion in XML 1.0 attributes and text nodes.
 * Replaces XML 1.0 disallowed control characters (0x00-0x08, 0x0B, 0x0C,
 * 0x0E-0x1F, 0x7F, 0xFFFE, 0xFFFF) with explicit U+XXXX placeholders so
 * untrusted inputs can never produce malformed XML. Encodes TAB, LF and CR
 * as character references so XML attribute and line-ending normalization
 * cannot silently alter diagnostic text.
 */
export function escapeXml(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 < input.length) {
        const next = input.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          out += input[i]! + input[i + 1]!;
          i++;
          continue;
        }
      }
      out += `[U+${code.toString(16).toUpperCase().padStart(4, '0')}]`;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      out += `[U+${code.toString(16).toUpperCase().padStart(4, '0')}]`;
      continue;
    }
    if (
      (code >= 0x00 && code <= 0x08) ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f ||
      code === 0xfffe ||
      code === 0xffff
    ) {
      out += `[U+${code.toString(16).toUpperCase().padStart(4, '0')}]`;
      continue;
    }
    switch (code) {
      case 0x09: // TAB
        out += '&#x9;';
        break;
      case 0x0a: // LF
        out += '&#xA;';
        break;
      case 0x0d: // CR
        out += '&#xD;';
        break;
      case 0x26: // &
        out += '&amp;';
        break;
      case 0x3c: // <
        out += '&lt;';
        break;
      case 0x3e: // >
        out += '&gt;';
        break;
      case 0x22: // "
        out += '&quot;';
        break;
      case 0x27: // '
        out += '&apos;';
        break;
      default:
        out += input[i];
    }
  }
  return out;
}

function renderTestCase(r: CaseResult): string {
  const classname = escapeXml(`indiclab.${r.category}`);
  const name = escapeXml(`${r.id} (rev ${r.revision}, ${r.oracle})`);
  const msg = escapeXml(r.message ?? r.verdict);

  if (r.verdict === 'pass') {
    return `    <testcase classname="${classname}" name="${name}" />`;
  }

  if (r.verdict === 'fail') {
    const detail = escapeXml(
      JSON.stringify({
        id: r.id,
        verdict: r.verdict,
        expected: r.expected ?? null,
        actual: r.actual ?? null,
        caseDigest: r.caseDigest,
      }),
    );
    return [
      `    <testcase classname="${classname}" name="${name}">`,
      `      <failure message="${msg}" type="AssertionFailure">${detail}</failure>`,
      `    </testcase>`,
    ].join('\n');
  }

  // Optional observations (and unsupported optional observations) map to skipped with reason.
  if (!r.required && (r.verdict === 'observation' || r.verdict === 'unsupported' || r.verdict === 'needs-review')) {
    return [
      `    <testcase classname="${classname}" name="${name}">`,
      `      <skipped message="${msg}" type="${escapeXml(r.verdict)}" />`,
      `    </testcase>`,
    ].join('\n');
  }

  // Incomplete required checks (unsupported, version-mismatch, needs-review) and any error map to <error>.
  const detail = escapeXml(
    JSON.stringify({
      id: r.id,
      verdict: r.verdict,
      required: r.required,
      caseDigest: r.caseDigest,
    }),
  );
  return [
    `    <testcase classname="${classname}" name="${name}">`,
    `      <error message="${msg}" type="${escapeXml(r.verdict)}">${detail}</error>`,
    `    </testcase>`,
  ].join('\n');
}

/**
 * Formats a RunReport as JUnit XML with strict XML 1.0 escaping.
 * - Required failures -> <failure>
 * - Incomplete required checks (unsupported, version-mismatch, needs-review) & errors -> <error>
 * - Optional observations -> <skipped> with explicit reason
 */
export function formatJunitReport(report: RunReport): string {
  const { body } = report;
  const tests = body.results.length;
  let failures = 0;
  let errors = 0;
  let skipped = 0;

  for (const r of body.results) {
    if (r.verdict === 'fail') {
      failures++;
    } else if (
      !r.required &&
      (r.verdict === 'observation' || r.verdict === 'unsupported' || r.verdict === 'needs-review')
    ) {
      skipped++;
    } else if (r.verdict !== 'pass') {
      errors++;
    }
  }

  const suiteName = escapeXml(`indiclab:${body.profile}:${body.mode}`);
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites name="IndicLab" tests="${tests}" failures="${failures}" errors="${errors}" skipped="${skipped}">`,
    `  <testsuite name="${suiteName}" tests="${tests}" failures="${failures}" errors="${errors}" skipped="${skipped}" timestamp="${escapeXml(report.generatedAt)}">`,
    '    <properties>',
    `      <property name="toolVersion" value="${escapeXml(body.toolVersion)}" />`,
    `      <property name="mode" value="${escapeXml(body.mode)}" />`,
    `      <property name="profile" value="${escapeXml(body.profile)}" />`,
    `      <property name="corpusDigest" value="${escapeXml(body.corpusDigest)}" />`,
    `      <property name="bodyDigest" value="${escapeXml(report.bodyDigest)}" />`,
    `      <property name="adapterId" value="${escapeXml(body.adapter.id)}" />`,
    `      <property name="exitCode" value="${body.exitCode}" />`,
    '    </properties>',
    ...body.results.map(renderTestCase),
    '  </testsuite>',
    '</testsuites>',
  ];
  return `${lines.join('\n')}\n`;
}
