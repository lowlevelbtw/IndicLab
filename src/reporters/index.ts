import {
  DEFAULT_SECURITY_LIMITS,
  EXIT_CODES,
  IndicLabError,
  type ReportFormat,
  type RunReport,
  type SecurityLimits,
} from '../core/types.js';
import { formatJsonReport } from './json.js';
import { formatJunitReport } from './junit.js';
import { formatCliReport } from './cli.js';

export { formatJsonReport } from './json.js';
export { formatJunitReport, escapeXml } from './junit.js';
export { formatCliReport } from './cli.js';

export function formatReport(
  report: RunReport,
  format: ReportFormat,
  limits: Partial<SecurityLimits> = {},
): string {
  const maxOutputBytes =
    limits.maxOutputBytes ?? DEFAULT_SECURITY_LIMITS.maxOutputBytes;

  let rendered: string;
  switch (format) {
    case 'json':
      rendered = formatJsonReport(report);
      break;
    case 'junit':
      rendered = formatJunitReport(report);
      break;
    case 'cli':
      rendered = formatCliReport(report);
      break;
    default:
      throw new IndicLabError(
        'UNSUPPORTED_REPORT_FORMAT',
        `Unsupported report format "${String(format)}"; expected "json", "junit", or "cli".`,
        EXIT_CODES.ERROR,
      );
  }

  const byteLen = Buffer.byteLength(rendered, 'utf8');
  if (byteLen > maxOutputBytes) {
    throw new IndicLabError(
      'OUTPUT_TOO_LARGE',
      `Formatted ${format} report size (${byteLen} bytes) exceeds limit (${maxOutputBytes} bytes).`,
      EXIT_CODES.ERROR,
    );
  }

  return rendered;
}
