import { describe, expect, it } from 'vitest';
import {
  analyzeImpact,
  ChangeDetector,
  formatGraphUrn,
  hashContent,
  invalidateEvidence,
  TripleGraphStore,
  updateVerificationStatus,
} from '@dss/core-graph';

describe('ChangeDetector (Q53) and ImpactEngine (Q54)', () => {
  function createPrimaryColorGraph() {
    const store = new TripleGraphStore();
    const primaryColor = formatGraphUrn({ scope: 'design-system', kind: 'DesignToken', slug: 'color.primary', version: '1.0.0' });
    const button = formatGraphUrn({ scope: 'design-system', kind: 'Component', slug: 'button', version: '1.0.0' });
    const checkbox = formatGraphUrn({ scope: 'design-system', kind: 'Component', slug: 'checkbox', version: '1.0.0' });
    const link = formatGraphUrn({ scope: 'design-system', kind: 'Component', slug: 'link', version: '1.0.0' });
    const loginScreen = formatGraphUrn({ scope: 'design-system', kind: 'Template', slug: 'login-screen', version: '1.0.0' });
    const checkoutScreen = formatGraphUrn({ scope: 'design-system', kind: 'Template', slug: 'checkout-screen', version: '1.0.0' });
    const colorGuide = formatGraphUrn({ scope: 'project', kind: 'Documentation', slug: 'color-guide', version: '1.0.0' });
    const contrastTest = formatGraphUrn({ scope: 'project', kind: 'TestCase', slug: 'contrast-check', version: '1.0.0' });
    const visualTest = formatGraphUrn({ scope: 'project', kind: 'TestCase', slug: 'visual-regression-button', version: '1.0.0' });
    const contrastEvidence = formatGraphUrn({ scope: 'project', kind: 'VerificationEvidence', slug: 'ev-contrast', version: '1.0.0' });
    const unrelatedTest = formatGraphUrn({ scope: 'project', kind: 'TestCase', slug: 'date-picker-test', version: '1.0.0' });

    store.upsertNodes([
      { id: primaryColor, scope: 'design-system', kind: 'DesignToken', slug: 'color.primary', version: '1.0.0', title: 'Primary Color', status: 'verified', sourcePath: 'tokens/color.json' },
      { id: button, scope: 'design-system', kind: 'Component', slug: 'button', version: '1.0.0', title: 'Button', status: 'verified' },
      { id: checkbox, scope: 'design-system', kind: 'Component', slug: 'checkbox', version: '1.0.0', title: 'Checkbox', status: 'verified' },
      { id: link, scope: 'design-system', kind: 'Component', slug: 'link', version: '1.0.0', title: 'Link', status: 'verified' },
      { id: loginScreen, scope: 'design-system', kind: 'Template', slug: 'login-screen', version: '1.0.0', title: 'Login Screen', status: 'verified', tags: ['screen'] },
      { id: checkoutScreen, scope: 'design-system', kind: 'Template', slug: 'checkout-screen', version: '1.0.0', title: 'Checkout Screen', status: 'verified', tags: ['screen'] },
      { id: colorGuide, scope: 'project', kind: 'Documentation', slug: 'color-guide', version: '1.0.0', title: 'Color Guide', status: 'verified', sourcePath: 'docs/color-guide.md' },
      { id: contrastTest, scope: 'project', kind: 'TestCase', slug: 'contrast-check', version: '1.0.0', title: 'Contrast Check', status: 'verified' },
      { id: visualTest, scope: 'project', kind: 'TestCase', slug: 'visual-regression-button', version: '1.0.0', title: 'Visual Regression Button', status: 'verified' },
      { id: contrastEvidence, scope: 'project', kind: 'VerificationEvidence', slug: 'ev-contrast', version: '1.0.0', title: 'Contrast Evidence', status: 'verified' },
      { id: unrelatedTest, scope: 'project', kind: 'TestCase', slug: 'date-picker-test', version: '1.0.0', title: 'DatePicker Test', status: 'verified' },
    ]);

    store.addEdges([
      { source: button, relation: 'depends_on', target: primaryColor },
      { source: checkbox, relation: 'depends_on', target: primaryColor },
      { source: link, relation: 'depends_on', target: primaryColor },
      { source: loginScreen, relation: 'depends_on', target: button },
      { source: checkoutScreen, relation: 'depends_on', target: button },
      { source: colorGuide, relation: 'documents', target: primaryColor },
      { source: contrastTest, relation: 'tests', target: primaryColor },
      { source: visualTest, relation: 'tests', target: button },
      { source: contrastEvidence, relation: 'verifies', target: primaryColor },
      { source: contrastTest, relation: 'verifies', target: contrastEvidence },
    ]);

    return {
      store,
      primaryColor,
      button,
      checkbox,
      link,
      loginScreen,
      checkoutScreen,
      colorGuide,
      contrastTest,
      visualTest,
      contrastEvidence,
      unrelatedTest,
    };
  }

  it('tracks multi-channel changes and reconciles offline disconnected snapshots (Q53)', () => {
    const { store, primaryColor } = createPrimaryColorGraph();
    const detector = new ChangeDetector();

    const gitEvents = detector.parseGitNameStatus(
      'M\ttokens/color.json\nA\tdocs/new-guide.md\nR100\told.ts\tnew.ts',
      { store },
    );
    expect(gitEvents).toHaveLength(3);
    expect(gitEvents[0]?.targetUrns).toContain(primaryColor);
    expect(gitEvents[2]?.kind).toBe('renamed');

    const lastSynced = {
      capturedAt: '2026-12-06T10:00:00Z',
      fileHashes: {
        'tokens/color.json': hashContent('{"primary":"#0055ff"}'),
        'docs/color-guide.md': hashContent('# Color Guide v1'),
      },
      nodeFingerprints: {
        [primaryColor]: 'fp-v1',
      },
      externalVersions: {
        'radix-ui': '1.0.0',
      },
      remoteRevisions: {
        'figma:file-1': 'rev-10',
      },
    };

    const current = {
      capturedAt: '2026-12-06T12:00:00Z',
      fileHashes: {
        'tokens/color.json': hashContent('{"primary":"#1144ee"}'),
        'docs/color-guide.md': hashContent('# Color Guide v1'),
      },
      nodeFingerprints: {
        [primaryColor]: 'fp-v2',
      },
      externalVersions: {
        'radix-ui': '1.2.0',
      },
      remoteRevisions: {
        'figma:file-1': 'rev-14',
      },
    };

    const report = detector.reconcileOffline(lastSynced, current, {
      store,
      queuedRemoteEvents: [
        {
          channel: 'figma-readback',
          kind: 'modified',
          actor: 'designer-a',
          targetUrns: [primaryColor],
          summary: 'Designer updated primary color in Figma while disconnected',
        },
      ],
    });

    expect(report.missedEvents.length).toBeGreaterThanOrEqual(5);
    expect(report.missedEvents.every((e) => e.offline === true)).toBe(true);
    expect(report.divergedTargets.map((d) => d.channel)).toEqual(
      expect.arrayContaining(['source-file', 'requirement-event', 'external-library', 'figma-readback']),
    );
    expect(report.affectedUrns).toContain(primaryColor);
  });

  it('propagates direct/indirect impacts, invalidates verified evidence to stale, and computes minimal retest set (Q54)', () => {
    const {
      store,
      primaryColor,
      button,
      checkbox,
      link,
      loginScreen,
      checkoutScreen,
      colorGuide,
      contrastTest,
      visualTest,
      contrastEvidence,
      unrelatedTest,
    } = createPrimaryColorGraph();

    const impact = analyzeImpact(store, [primaryColor]);
    expect(impact.directImpacts.map((i) => i.urn)).toEqual(
      expect.arrayContaining([button, checkbox, link, colorGuide, contrastTest, contrastEvidence]),
    );
    expect(impact.indirectImpacts.map((i) => i.urn)).toEqual(
      expect.arrayContaining([loginScreen, checkoutScreen, visualTest]),
    );
    expect(impact.affectedScreensOrTemplates).toEqual([checkoutScreen, loginScreen]);
    expect(impact.affectedDocs).toEqual([colorGuide]);
    expect(impact.minimalRetestSet).toEqual([contrastTest, visualTest]);
    expect(impact.minimalRetestSet).not.toContain(unrelatedTest);

    const inv = invalidateEvidence(store, [primaryColor], {
      reason: 'Primary color value updated',
      markDocsStale: true,
    });
    expect(inv.previouslyVerifiedCount).toBe(1);
    expect(inv.invalidatedUrns).toEqual([contrastEvidence]);
    expect(store.getNode(contrastEvidence)?.status).toBe('stale');
    expect(store.getNode(colorGuide)?.status).toBe('stale');

    updateVerificationStatus(store, contrastEvidence, 'verified', {
      summary: 'Contrast re-checked >= 4.5:1',
    });
    expect(store.getNode(contrastEvidence)?.status).toBe('verified');
  });
});
