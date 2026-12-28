import os from 'node:os';
import type { Adapter, CorpusCase, DecodedText, ProbeResult } from '../core/types.js';
import { TOOL_VERSION } from '../core/runner.js';

/**
 * Packet 01 Foundations stub/inventory adapter.
 *
 * Packet 01 explicitly excludes Unicode runtime probes (Packet 02) and browser
 * lab probes (Packet 03). This adapter declares zero active probe capabilities
 * so that running against it never falsely passes required checks (reporting
 * `unsupported` with exit code 2 instead) while recording accurate runtime
 * environment metadata.
 */
export function createFoundationsStubAdapter(): Adapter {
  return {
    id: 'indiclab-foundations-stub',
    version: TOOL_VERSION,
    capabilities: [],
    unicodeVersion: null,
    environment: {
      nodeVersion: process.version,
      icuVersion: process.versions.icu ?? null,
      nodeUnicodeVersion: process.versions.unicode ?? null,
      platform: os.platform(),
      arch: os.arch(),
    },
    probe(testCase: CorpusCase, _decoded: DecodedText): ProbeResult {
      return {
        kind: 'unsupported',
        message: `No execution engine is registered for category "${testCase.category}" in Packet 01 (Foundations).`,
      };
    },
  };
}
