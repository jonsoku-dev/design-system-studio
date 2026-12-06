import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  loadInterviewBaseline,
  REQUIRED_INTERVIEW_FILES,
  verifyInterviewBaseline,
} from '@dss/core-graph';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const interviewDir = path.join(repoRoot, 'docs', 'interview');

describe('Interview baseline verification and import (P03)', () => {
  it('verifies SHA-256 digests of all immutable docs/interview/* files and loads U0-U5, P01-P06, R1-R4, Q01-Q67', () => {
    const report = verifyInterviewBaseline(interviewDir);
    expect(report.valid).toBe(true);
    expect(report.driftDetected).toBe(false);
    expect(report.mismatchedFiles).toEqual([]);
    expect(report.missingFiles).toEqual([]);
    for (const file of REQUIRED_INTERVIEW_FILES) {
      const entry = report.files.find((f) => f.file === file);
      expect(entry?.status).toBe('ok');
    }

    const baseline = loadInterviewBaseline(interviewDir);
    expect(baseline.nodes).toHaveLength(83);
    expect(baseline.policies).toHaveLength(6);
    expect(baseline.decisions).toHaveLength(67);
    expect(baseline.userDirectives).toHaveLength(6);

    const p01 = baseline.policies.find((p) => p.id === 'P01');
    expect(p01?.title).toBe('변경 추적');
    expect(p01?.decisionRefs).toContain('Q51');

    const q51 = baseline.decisions.find((d) => d.id === 'Q51');
    expect(q51?.round).toBe(4);
    expect(q51?.topic).toBe('세 가지 그래프');

    expect(baseline.idToUrn['Q51']).toBe('urn:dss:project:DesignDecision:Q51@1');
    expect(baseline.idToUrn['P03']).toBe('urn:dss:project:PolicyRule:P03@1');
    expect(baseline.idToUrn['U5']).toBe('urn:dss:project:UserDirective:U5@1');
  });

  it('detects SHA-256 drift in an isolated copy without modifying docs/interview/*', () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), 'dss-interview-drift-'));
    try {
      cpSync(interviewDir, tempDir, { recursive: true });
      const round4Copy = path.join(tempDir, 'round-4.md');
      writeFileSync(round4Copy, '# tampered interview copy\n', 'utf8');

      const report = verifyInterviewBaseline(tempDir);
      expect(report.valid).toBe(false);
      expect(report.driftDetected).toBe(true);
      expect(report.mismatchedFiles).toEqual(['round-4.md']);

      const baseline = loadInterviewBaseline(tempDir);
      expect(baseline.verification.driftDetected).toBe(true);
      // Sync policy: do not inherit verified status when interview sources drift
      expect(baseline.nodes.every((n) => n.status === 'stale')).toBe(true);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
