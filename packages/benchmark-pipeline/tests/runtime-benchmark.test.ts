import { describe, expect, it } from 'vitest';
import {
  type BenchmarkRuntimeReport,
  buildBenchmarkRuntimeSpecimens,
  buildRestrictedReferenceRuntimeItems,
  renderRuntimeBenchmarksMarkdown,
  scanKnowledgeForLeaks,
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
      expect(spec.html).not.toMatch(
        /\/Users\/|\/home\/|\.benchmark-workspace|toss-tds|line-design-system/i,
      );
      docs[`specimen-${spec.libraryId}.html`] = spec.html;
    }

    const leakScan = scanKnowledgeForLeaks({ documents: docs });
    expect(leakScan.clean).toBe(true);
    expect(leakScan.findings).toEqual([]);
  });

  it('renders clean Markdown runtime benchmark reports with zero leak findings', () => {
    const specimens = buildBenchmarkRuntimeSpecimens();
    const cleanRoomResults = specimens.map((s) => ({
      libraryId: s.libraryId,
      libraryName: s.libraryName,
      category: s.category,
      evidenceType: 'clean-room-reconstructed-specimen' as const,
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
    }));

    const restrictedItems = buildRestrictedReferenceRuntimeItems();
    expect(restrictedItems).toHaveLength(2);
    for (const item of restrictedItems) {
      expect(item.evidenceType).toBe('restricted-reference-unexecuted');
      expect(item.redistributable).toBe(false);
      expect(item.executed).toBe(false);
      expect(item.compiledUpstreamEntries).toEqual([]);
    }

    const report: BenchmarkRuntimeReport = {
      schemaVersion: '1.0.0',
      generatedAt: '2026-12-06T00:00:00.000Z',
      methodology:
        'Two-track runtime evaluation separating real upstream source builds from clean-room control specimens.',
      viewportDesktop: '1440x900',
      viewportMobile: '390x844',
      upstreamSourceExecution: {
        generatedAt: '2026-12-06T00:00:00.000Z',
        sourceMode: 'live-upstream-build',
        benchmarkWorkspaceAvailable: true,
        viewportDesktop: '1440x900',
        viewportMobile: '390x844',
        attemptedCount: 2,
        verifiedExecutedCount: 1,
        unverifiedCount: 1,
        restrictedUnexecutedCount: 2,
        items: [
          {
            libraryId: 'radix-primitives',
            libraryName: 'Radix UI Primitives',
            category: 'headless',
            evidenceType: 'real-upstream-source-build',
            redistributable: true,
            executed: true,
            upstreamCommit: '25b1c1f207a7b19afb78864ede88ca09a54b8552',
            licenseSpdx: 'MIT',
            compiledUpstreamEntries: ['packages/react/dialog/src/index.ts'],
            buildNotes: 'Compiled directly from upstream source in isolated temp sandbox.',
            unverifiedReason: null,
            bundleSizeBytes: 790724,
            domNodeCount: 12,
            interactiveControlCount: 4,
            ariaRolesPresent: ['dialog', 'tab', 'tablist', 'tabpanel'],
            keyboardChecks: {
              tabNavigationPassed: true,
              dialogEnterEscapePassed: true,
              tabsArrowPassed: true,
              allApplicablePassed: true,
            },
            minComputedContrastRatio: 17.06,
            desktopOverflowPx: 0,
            mobileOverflowPx: 0,
            avgFrameMs: 16.67,
            consoleErrors: [],
          },
          {
            libraryId: 'astryx',
            libraryName: 'Astryx',
            category: 'component',
            evidenceType: 'unverified-upstream-build',
            redistributable: true,
            executed: false,
            upstreamCommit: '74e274b4a394c3e71eb54a1921f358dc1c488183',
            licenseSpdx: 'MIT',
            compiledUpstreamEntries: [],
            attemptedUpstreamEntries: ['packages/core/src/Button/index.ts'],
            unverifiedReason:
              'Missing build-time generated i18n modules and StyleX Babel transform.',
            bundleSizeBytes: null,
            domNodeCount: null,
            interactiveControlCount: null,
            ariaRolesPresent: [],
            keyboardChecks: null,
            minComputedContrastRatio: null,
            desktopOverflowPx: null,
            mobileOverflowPx: null,
            avgFrameMs: null,
            consoleErrors: [],
          },
          ...restrictedItems,
        ],
      },
      cleanRoomReconstructedSpecimens: {
        specimenCount: specimens.length,
        allPassed: true,
        methodology: 'Clean-room behavioral HTML models measured in headless Chrome via CDP.',
        evidenceType: 'clean-room-reconstructed-specimen',
        summary: {
          avgDomNodes: 38,
          avgFrameMs: 14.5,
          minContrastAcrossAll: 5.2,
          keyboardPassCount: 7,
          reducedMotionPassCount: 7,
          zeroOverflowCount: 7,
        },
        results: cleanRoomResults,
      },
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
      results: cleanRoomResults,
    };

    const md = renderRuntimeBenchmarksMarkdown(report);
    expect(md).toContain('# OSS Pattern Runtime Benchmarks');
    expect(md).toContain(
      '## 1. Real Upstream OSS Source Execution & Build Results (Permitted MIT / Apache-2.0)',
    );
    expect(md).toContain(
      '## 2. Clean-Room Reconstructed Behavioral Specimens (Non-Upstream Control)',
    );
    expect(md).toContain(
      '## 3. Restricted Proprietary References (Unexecuted / Metadata-Only, Q44)',
    );
    expect(md).toContain('real-upstream-source-build');
    expect(md).toContain('unverified-upstream-build');
    expect(md).toContain('clean-room-reconstructed-specimen');
    expect(md).toContain('restricted-reference-unexecuted');
    expect(md).toContain('toss-tds');
    expect(md).toContain('line-design-system');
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
