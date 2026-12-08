import {
  analyzeImpact,
  ChangeDetector,
  formatGraphUrn,
  hashContent,
  invalidateEvidence,
  reconcileOfflineSnapshots,
  TripleGraphStore,
  updateVerificationStatus,
} from '@dss/core-graph';
import { describe, expect, it } from 'vitest';

describe('ChangeDetector (Q53) and ImpactEngine (Q54)', () => {
  function createPrimaryColorGraph() {
    const store = new TripleGraphStore();
    const primaryColor = formatGraphUrn({
      scope: 'design-system',
      kind: 'DesignToken',
      slug: 'color.primary',
      version: '1.0.0',
    });
    const button = formatGraphUrn({
      scope: 'design-system',
      kind: 'Component',
      slug: 'button',
      version: '1.0.0',
    });
    const checkbox = formatGraphUrn({
      scope: 'design-system',
      kind: 'Component',
      slug: 'checkbox',
      version: '1.0.0',
    });
    const link = formatGraphUrn({
      scope: 'design-system',
      kind: 'Component',
      slug: 'link',
      version: '1.0.0',
    });
    const loginScreen = formatGraphUrn({
      scope: 'design-system',
      kind: 'Template',
      slug: 'login-screen',
      version: '1.0.0',
    });
    const checkoutScreen = formatGraphUrn({
      scope: 'design-system',
      kind: 'Template',
      slug: 'checkout-screen',
      version: '1.0.0',
    });
    const colorGuide = formatGraphUrn({
      scope: 'project',
      kind: 'Documentation',
      slug: 'color-guide',
      version: '1.0.0',
    });
    const contrastTest = formatGraphUrn({
      scope: 'project',
      kind: 'TestCase',
      slug: 'contrast-check',
      version: '1.0.0',
    });
    const visualTest = formatGraphUrn({
      scope: 'project',
      kind: 'TestCase',
      slug: 'visual-regression-button',
      version: '1.0.0',
    });
    const contrastEvidence = formatGraphUrn({
      scope: 'project',
      kind: 'VerificationEvidence',
      slug: 'ev-contrast',
      version: '1.0.0',
    });
    const unrelatedTest = formatGraphUrn({
      scope: 'project',
      kind: 'TestCase',
      slug: 'date-picker-test',
      version: '1.0.0',
    });

    store.upsertNodes([
      {
        id: primaryColor,
        scope: 'design-system',
        kind: 'DesignToken',
        slug: 'color.primary',
        version: '1.0.0',
        title: 'Primary Color',
        status: 'verified',
        sourcePath: 'tokens/color.json',
      },
      {
        id: button,
        scope: 'design-system',
        kind: 'Component',
        slug: 'button',
        version: '1.0.0',
        title: 'Button',
        status: 'verified',
      },
      {
        id: checkbox,
        scope: 'design-system',
        kind: 'Component',
        slug: 'checkbox',
        version: '1.0.0',
        title: 'Checkbox',
        status: 'verified',
      },
      {
        id: link,
        scope: 'design-system',
        kind: 'Component',
        slug: 'link',
        version: '1.0.0',
        title: 'Link',
        status: 'verified',
      },
      {
        id: loginScreen,
        scope: 'design-system',
        kind: 'Template',
        slug: 'login-screen',
        version: '1.0.0',
        title: 'Login Screen',
        status: 'verified',
        tags: ['screen'],
      },
      {
        id: checkoutScreen,
        scope: 'design-system',
        kind: 'Template',
        slug: 'checkout-screen',
        version: '1.0.0',
        title: 'Checkout Screen',
        status: 'verified',
        tags: ['screen'],
      },
      {
        id: colorGuide,
        scope: 'project',
        kind: 'Documentation',
        slug: 'color-guide',
        version: '1.0.0',
        title: 'Color Guide',
        status: 'verified',
        sourcePath: 'docs/color-guide.md',
      },
      {
        id: contrastTest,
        scope: 'project',
        kind: 'TestCase',
        slug: 'contrast-check',
        version: '1.0.0',
        title: 'Contrast Check',
        status: 'verified',
      },
      {
        id: visualTest,
        scope: 'project',
        kind: 'TestCase',
        slug: 'visual-regression-button',
        version: '1.0.0',
        title: 'Visual Regression Button',
        status: 'verified',
      },
      {
        id: contrastEvidence,
        scope: 'project',
        kind: 'VerificationEvidence',
        slug: 'ev-contrast',
        version: '1.0.0',
        title: 'Contrast Evidence',
        status: 'verified',
      },
      {
        id: unrelatedTest,
        scope: 'project',
        kind: 'TestCase',
        slug: 'date-picker-test',
        version: '1.0.0',
        title: 'DatePicker Test',
        status: 'verified',
      },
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
      expect.arrayContaining([
        'source-file',
        'requirement-event',
        'external-library',
        'figma-readback',
      ]),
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
    expect(store.getIncomingEdges(contrastEvidence, 'invalidates')).toEqual([]);
  });

  it('resolves both oldPath and newPath on git renames and emits added on copies without touching oldPath', () => {
    const { store, primaryColor, button } = createPrimaryColorGraph();
    const renamedDestNode = formatGraphUrn({
      scope: 'design-system',
      kind: 'DesignToken',
      slug: 'color.primary.next',
      version: '1.0.0',
    });
    const copiedDestNode = formatGraphUrn({
      scope: 'design-system',
      kind: 'DesignToken',
      slug: 'color.copy',
      version: '1.0.0',
    });
    store.upsertNodes([
      {
        id: renamedDestNode,
        scope: 'design-system',
        kind: 'DesignToken',
        slug: 'color.primary.next',
        version: '1.0.0',
        title: 'Primary Next',
        status: 'verified',
        sourcePath: 'tokens/color-next.json',
      },
      {
        id: copiedDestNode,
        scope: 'design-system',
        kind: 'DesignToken',
        slug: 'color.copy',
        version: '1.0.0',
        title: 'Color Copy',
        status: 'verified',
        sourcePath: 'tokens/color-copy.json',
      },
    ]);

    const detector = new ChangeDetector();
    const events = detector.detectGitChanges(
      'R095\ttokens/color.json\ttokens/color-next.json\nC100\ttokens/color.json\ttokens/color-copy.json',
      { store },
    );

    expect(events).toHaveLength(2);
    const renameEvent = events[0]!;
    expect(renameEvent.kind).toBe('renamed');
    expect(renameEvent.sourcePath).toBe('tokens/color-next.json');
    expect(renameEvent.targetUrns).toEqual(
      [primaryColor, renamedDestNode].sort((a, b) => a.localeCompare(b)),
    );
    // Downstream impact reaches button via oldPath's primaryColor URN
    const impact = analyzeImpact(store, renameEvent.targetUrns);
    expect(impact.affectedComponents).toContain(button);

    const copyEvent = events[1]!;
    expect(copyEvent.kind).toBe('added');
    expect(copyEvent.sourcePath).toBe('tokens/color-copy.json');
    expect(copyEvent.targetUrns).toEqual([copiedDestNode]);
    expect(copyEvent.targetUrns).not.toContain(primaryColor);
  });

  it('detects true bidirectional offline conflicts, ignores one-sided conflicts, and resolves remote Figma URNs for impact', () => {
    const { store, primaryColor, button, colorGuide } = createPrimaryColorGraph();
    store.upsertNode({
      ...store.getNode(primaryColor)!,
      metadata: { figmaFileKey: 'file-brand-1' },
    });

    const base = {
      capturedAt: '2026-12-06T10:00:00Z',
      fileHashes: {
        'tokens/color.json': 'hash-base-color',
        'docs/color-guide.md': 'hash-base-guide',
        'tokens/shared.json': 'hash-base-shared',
        'tokens/converged.json': 'hash-base-conv',
      },
      nodeFingerprints: {},
      externalVersions: {},
      remoteRevisions: {
        'figma:file-brand-1': 'rev-1',
      },
    };

    const local = {
      capturedAt: '2026-12-06T11:00:00Z',
      fileHashes: {
        'tokens/color.json': 'hash-local-color', // local-only change
        'docs/color-guide.md': 'hash-base-guide', // unchanged locally
        'tokens/shared.json': 'hash-local-shared', // bidirectional conflict!
        'tokens/converged.json': 'hash-same-v2', // same change on both sides
      },
      nodeFingerprints: {},
      externalVersions: {},
      remoteRevisions: {
        'figma:file-brand-1': 'rev-1',
      },
    };

    const remote = {
      capturedAt: '2026-12-06T11:30:00Z',
      fileHashes: {
        'tokens/color.json': 'hash-base-color', // unchanged remotely
        'docs/color-guide.md': 'hash-remote-guide', // remote-only change
        'tokens/shared.json': 'hash-remote-shared', // bidirectional conflict!
        'tokens/converged.json': 'hash-same-v2', // same change on both sides
      },
      nodeFingerprints: {},
      externalVersions: {},
      remoteRevisions: {
        'figma:file-brand-1': 'rev-2', // remote Figma revision update
      },
    };

    const report = reconcileOfflineSnapshots(base, local, remote, { store });

    // Only tokens/shared.json is a true bidirectional conflict
    expect(report.conflicts.map((c) => c.target)).toEqual(['tokens/shared.json']);
    expect(report.conflicts[0]?.status).toBe('conflict');

    const localOnly = report.divergedTargets.find((d) => d.target === 'tokens/color.json');
    expect(localOnly?.status).toBe('local_only');
    const remoteOnly = report.divergedTargets.find((d) => d.target === 'docs/color-guide.md');
    expect(remoteOnly?.status).toBe('remote_only');
    const converged = report.divergedTargets.find((d) => d.target === 'tokens/converged.json');
    expect(converged?.status).toBe('synced');

    // Remote Figma revision event resolves targetUrns and feeds analyzeImpact
    const figmaDiv = report.divergedTargets.find((d) => d.target === 'figma:file-brand-1');
    expect(figmaDiv?.status).toBe('remote_only');
    expect(figmaDiv?.targetUrns).toEqual([primaryColor]);
    expect(report.affectedUrns).toEqual(expect.arrayContaining([primaryColor, colorGuide]));

    const figmaImpact = analyzeImpact(store, figmaDiv!.targetUrns);
    expect(figmaImpact.affectedComponents).toContain(button);
  });

  it('reports only distinct downstream external systems and allows superseding/clearing invalidates edges', () => {
    const store = new TripleGraphStore();
    const req = formatGraphUrn({
      scope: 'project',
      kind: 'Requirement',
      slug: 'req-brand',
      version: '1.0.0',
    });
    const baseToken = formatGraphUrn({
      scope: 'design-system',
      kind: 'DesignToken',
      slug: 'color.base',
      version: '1.0.0',
    });
    const localButton = formatGraphUrn({
      scope: 'design-system',
      kind: 'Component',
      slug: 'local-button',
      version: '1.0.0',
    });
    const extAppSpec = formatGraphUrn({
      scope: 'design-system',
      kind: 'Specification',
      slug: 'consumer-app-spec',
      version: '1.0.0',
    });
    const extAppButton = formatGraphUrn({
      scope: 'design-system',
      kind: 'Component',
      slug: 'consumer-app-button',
      version: '1.0.0',
    });
    const extAdminSpec = formatGraphUrn({
      scope: 'design-system',
      kind: 'Specification',
      slug: 'admin-app-spec',
      version: '1.0.0',
    });
    const evUrn = formatGraphUrn({
      scope: 'project',
      kind: 'VerificationEvidence',
      slug: 'ev-brand',
      version: '1.0.0',
    });

    store.upsertNodes([
      {
        id: req,
        scope: 'project',
        kind: 'Requirement',
        slug: 'req-brand',
        version: '1.0.0',
        title: 'Brand Req',
        status: 'verified',
      },
      {
        id: baseToken,
        scope: 'design-system',
        kind: 'DesignToken',
        slug: 'color.base',
        version: '1.0.0',
        title: 'Base Color',
        status: 'verified',
        metadata: { systemId: 'core-ds' },
      },
      {
        id: localButton,
        scope: 'design-system',
        kind: 'Component',
        slug: 'local-button',
        version: '1.0.0',
        title: 'Local Button',
        status: 'verified',
        metadata: { systemId: 'core-ds' },
      },
      {
        id: extAppSpec,
        scope: 'design-system',
        kind: 'Specification',
        slug: 'consumer-app-spec',
        version: '1.0.0',
        title: 'Consumer App DS',
        status: 'verified',
        metadata: { externalProject: true, systemId: 'consumer-app' },
      },
      {
        id: extAppButton,
        scope: 'design-system',
        kind: 'Component',
        slug: 'consumer-app-button',
        version: '1.0.0',
        title: 'Consumer App Button',
        status: 'verified',
        metadata: { externalProject: true, systemId: 'consumer-app' },
      },
      {
        id: extAdminSpec,
        scope: 'design-system',
        kind: 'Specification',
        slug: 'admin-app-spec',
        version: '1.0.0',
        title: 'Admin App DS',
        status: 'verified',
        metadata: { externalProject: true, systemId: 'admin-app' },
      },
      {
        id: evUrn,
        scope: 'project',
        kind: 'VerificationEvidence',
        slug: 'ev-brand',
        version: '1.0.0',
        title: 'Brand Evidence',
        status: 'verified',
      },
    ]);

    store.addEdges([
      { source: baseToken, relation: 'implements', target: req },
      { source: localButton, relation: 'depends_on', target: baseToken },
      { source: extAppSpec, relation: 'inherits_from', target: baseToken },
      { source: extAppButton, relation: 'depends_on', target: extAppSpec },
      { source: extAdminSpec, relation: 'inherits_from', target: baseToken },
      { source: evUrn, relation: 'verifies', target: baseToken },
    ]);

    // Project origin change must NOT report local design-system nodes (baseToken, localButton) as external systems,
    // and MUST deduplicate consumer-app (spec + button -> single distinct system)
    const projectImpact = analyzeImpact(store, [req]);
    expect(projectImpact.affectedExternalSystems).toEqual([extAdminSpec, extAppSpec]);

    // Local change inside consumer-app itself must NOT treat consumer-app as an external system
    const localExtImpact = analyzeImpact(store, [extAppSpec]);
    expect(localExtImpact.affectedExternalSystems).toEqual([]);

    // Invalidate then supersede upon re-verification
    invalidateEvidence(store, [baseToken], { reason: 'Token updated' });
    expect(store.getIncomingEdges(evUrn, 'invalidates')).toHaveLength(1);

    updateVerificationStatus(store, evUrn, 'verified', {
      invalidationResolution: 'supersede',
    });
    const supersededEdges = store.getIncomingEdges(evUrn, 'invalidates');
    expect(supersededEdges).toHaveLength(1);
    expect(supersededEdges[0]?.metadata?.['superseded']).toBe(true);

    // Even if direct verifies edge is removed, superseded invalidates edge must not propagate impact
    store.removeEdge(store.getOutgoingEdges(evUrn, 'verifies')[0]!.id);
    const postSupersedeImpact = analyzeImpact(store, [baseToken]);
    expect(postSupersedeImpact.affectedEvidence).not.toContain(evUrn);
  });
});
