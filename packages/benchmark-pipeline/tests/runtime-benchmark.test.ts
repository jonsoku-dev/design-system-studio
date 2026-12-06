import { describe, expect, it } from 'vitest';
import {
  buildBenchmarkRuntimeSpecimens,
  renderRuntimeBenchmarksMarkdown,
  scanKnowledgeForLeaks,
  type BenchmarkRuntimeReport,
} from '../src/index.js';

describe('Q06 & Q41 clean-room benchmark runtime specimens', () => {
  it('generates 7 clean-room HTML specimens for all permitted OSS libraries with zero leaks', () => {
    const specimens = buildBenchmarkRuntimeSpecimens();
    expect(specimens).toHaveLength(7);

    const ids = specimens.map((s) => s.libraryId);
    expect(ids).toEqual([
      'radix-primitives',
      'headlessui',
      'shadcn-ui',
      'material-ui',
      'magicui',
      'seed-design',
      'astryx',
    ]);

    const docs: Record<string, string> = {};
    for (const spec of specimens) {
      expect(spec.licensePolicy).toBe('permitted-oss-clean-room');
      expect(spec.html).toContain('role="tablist"');
      expect(spec.html).toContain('role="dialog"');
      expect(spec.html).toContain('aria-modal="true"');
      expect(spec.html).toContain('prefers-reduced-motion: reduce');
      expect(spec.html).toContain('transition-property: transform, opacity');
      expect(spec.html).not.toMatch(/\/Users\/|\/home\/|\.benchmark-workspace|toss-tds|line-design-system/i);
      docs[`specimen-${spec.libraryId}.html`] = spec.html;
    }

    const leakScan = scanKnowledgeForLeaks({ documents: docs });
    expect(leakScan.clean).toBe(true);
    expect(leakScan.findings).toEqual([]);
  });

  it('renders clean Markdown runtime benchmark reports with zero leak findings', () => {
    const specimens = buildBenchmarkRuntimeSpecimens();
    const report: BenchmarkRuntimeReport = {
      schemaVersion: '1.0.0',
      generatedAt: '2026-12-06T00:00:00.000Z',
      methodology: 'Clean-room behavioral HTML models measured in headless Chrome via CDP.',
      viewportDesktop: '1440x900',
      viewportMobile: '390x844',
      specimenCount: specimens.length,
      allPassed: true,
      summary: {
        avgDomNodes: 38,
        avgFrameMs: 14.5,
        minContrastAcrossAll: 5.2,
        keyboardPassCount: 7,
        reducedMotionPassCount: 7,
        zeroOverflowCount: 7,
      },
      results: specimens.map((s) => ({
        libraryId: s.libraryId,
        libraryName: s.libraryName,
        category: s.category,
        domNodeCount: 38,
        interactiveControlCount: 7,
        ariaRolesPresent: ['banner', 'tablist', 'tab', 'tabpanel', 'dialog'],
        keyboardTabNavigationPassed: true,
        keyboardDialogEnterEscapePassed: true,
        keyboardTabsArrowPassed: true,
        keyboardAllPassed: true,
        minComputedContrastRatio: 5.8,
        desktopOverflowPx: 0,
        mobileOverflowPx: 0,
        minTapTargetPx: s.libraryId === 'seed-design' ? 48 : 44,
        avgFrameMs: 14.5,
        maxFrameDeltaMs: 16.4,
        reducedMotionDurationMs: 0.01,
        reducedMotionRespected: true,
        compositorOnlyMotion: true,
        passed: true,
      })),
    };

    const md = renderRuntimeBenchmarksMarkdown(report);
    expect(md).toContain('# OSS Pattern Runtime Benchmarks');
    for (const s of specimens) {
      expect(md).toContain(s.libraryId);
    }

    const leakScan = scanKnowledgeForLeaks({
      documents: {
        'docs/benchmarks/RUNTIME_BENCHMARKS.md': md,
        'knowledge/v1.0.0/runtime-benchmarks.json': JSON.stringify(report, null, 2),
      },
    });
    expect(leakScan.clean).toBe(true);
    expect(leakScan.findings).toEqual([]);
  });
});
