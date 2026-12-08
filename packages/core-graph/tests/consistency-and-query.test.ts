import {
  checkConsistency,
  compareSemverOrString,
  formatGraphUrn,
  getExplorerSummary,
  getNodeDetails,
  parseGuardedDocument,
  queryNaturalLanguage,
  TripleGraphStore,
  updateGuardedBlocks,
} from '@dss/core-graph';
import { describe, expect, it } from 'vitest';

describe('ConsistencyChecker (Q55) and QueryEngine (Q56)', () => {
  it('updates guarded auto-blocks while preserving human prose verbatim and flagging review on source changes', () => {
    const original = [
      '# Button Guide',
      '',
      'Human-authored rationale explaining why buttons use pill radius for consumer flows.',
      '',
      '<!-- dss:auto:start:props-table -->',
      '| Prop | Type |',
      '| --- | --- |',
      '| variant | primary |',
      '<!-- dss:auto:end:props-table -->',
      '',
      '## Design Notes',
      'Always keep primary CTA count to 1 per viewport.',
    ].join('\n');

    const parsed = parseGuardedDocument(original);
    expect(parsed.autoBlocks).toHaveLength(1);
    expect(parsed.autoBlocks[0]?.id).toBe('props-table');
    expect(parsed.humanSections).toHaveLength(2);

    const updated = updateGuardedBlocks(
      original,
      {
        'props-table':
          '| Prop | Type |\n| --- | --- |\n| variant | primary \\| secondary |\n| loading | boolean |',
      },
      {
        flagHumanSectionsForReview: true,
        reviewReason: 'Button.loading property added',
      },
    );

    expect(updated.updatedBlockIds).toEqual(['props-table']);
    expect(updated.humanSectionsPreserved).toBe(2);
    expect(updated.humanSectionsFlaggedForReview).toEqual([0, 1]);
    expect(updated.markdown).toContain(
      'Human-authored rationale explaining why buttons use pill radius',
    );
    expect(updated.markdown).toContain('Always keep primary CTA count to 1 per viewport.');
    expect(updated.markdown).toContain('| loading | boolean |');
    expect(updated.markdown).toContain(
      '<!-- dss:review-required: Button.loading property added -->',
    );
  });

  it('detects all Q55 mismatches and blocks release gate until resolved', () => {
    const store = new TripleGraphStore();
    const unimplReq = formatGraphUrn({
      scope: 'project',
      kind: 'Requirement',
      slug: 'req-dark-mode',
      version: '1.0.0',
    });
    const docUnimpl = formatGraphUrn({
      scope: 'project',
      kind: 'Documentation',
      slug: 'doc-dark-mode',
      version: '1.0.0',
    });
    const undocModule = formatGraphUrn({
      scope: 'project',
      kind: 'Module',
      slug: 'mod-hidden',
      version: '1.0.0',
    });
    const orphanTest = formatGraphUrn({
      scope: 'project',
      kind: 'TestCase',
      slug: 'test-orphan',
      version: '1.0.0',
    });
    const deletedApi = formatGraphUrn({
      scope: 'project',
      kind: 'PublicAPI',
      slug: 'legacy-open',
      version: '1.0.0',
    });
    const docDeletedApi = formatGraphUrn({
      scope: 'project',
      kind: 'Documentation',
      slug: 'doc-legacy',
      version: '1.0.0',
    });
    const comp = formatGraphUrn({
      scope: 'design-system',
      kind: 'Component',
      slug: 'card',
      version: '2.0.0',
    });
    const staleDoc = formatGraphUrn({
      scope: 'project',
      kind: 'Documentation',
      slug: 'doc-card',
      version: '1.0.0',
    });
    const staleEv = formatGraphUrn({
      scope: 'project',
      kind: 'VerificationEvidence',
      slug: 'ev-card',
      version: '1.0.0',
    });

    store.upsertNodes([
      {
        id: unimplReq,
        scope: 'project',
        kind: 'Requirement',
        slug: 'req-dark-mode',
        version: '1.0.0',
        title: 'Dark Mode',
        status: 'unknown',
      },
      {
        id: docUnimpl,
        scope: 'project',
        kind: 'Documentation',
        slug: 'doc-dark-mode',
        version: '1.0.0',
        title: 'Dark Mode Doc',
        status: 'verified',
      },
      {
        id: undocModule,
        scope: 'project',
        kind: 'Module',
        slug: 'mod-hidden',
        version: '1.0.0',
        title: 'Undocumented Module',
        status: 'verified',
      },
      {
        id: orphanTest,
        scope: 'project',
        kind: 'TestCase',
        slug: 'test-orphan',
        version: '1.0.0',
        title: 'Orphan Test',
        status: 'verified',
      },
      {
        id: deletedApi,
        scope: 'project',
        kind: 'PublicAPI',
        slug: 'legacy-open',
        version: '1.0.0',
        title: 'legacyOpen()',
        status: 'stale',
        metadata: { deleted: true },
      },
      {
        id: docDeletedApi,
        scope: 'project',
        kind: 'Documentation',
        slug: 'doc-legacy',
        version: '1.0.0',
        title: 'Legacy API Guide',
        status: 'verified',
      },
      {
        id: comp,
        scope: 'design-system',
        kind: 'Component',
        slug: 'card',
        version: '2.0.0',
        title: 'Card',
        status: 'verified',
        metadata: { implemented: true },
      },
      {
        id: staleDoc,
        scope: 'project',
        kind: 'Documentation',
        slug: 'doc-card',
        version: '1.0.0',
        title: 'Card Guide',
        status: 'verified',
        metadata: { screenshotVersion: '1.0.0' },
      },
      {
        id: staleEv,
        scope: 'project',
        kind: 'VerificationEvidence',
        slug: 'ev-card',
        version: '1.0.0',
        title: 'Card Verification',
        status: 'stale',
      },
    ]);

    store.addEdges([
      { source: docUnimpl, relation: 'documents', target: unimplReq },
      { source: docDeletedApi, relation: 'references', target: deletedApi },
      { source: staleDoc, relation: 'documents', target: comp },
      { source: staleEv, relation: 'verifies', target: comp },
    ]);

    const report = checkConsistency(store, { changedSourceUrns: [comp] });
    expect(report.verdict).toBe('blocked');
    expect(report.summary.byCategory.documented_not_implemented).toBe(1);
    expect(report.summary.byCategory.implemented_not_documented).toBeGreaterThanOrEqual(1);
    expect(report.summary.byCategory.orphan_test).toBe(1);
    expect(report.summary.byCategory.doc_references_deleted_api).toBe(1);
    expect(report.summary.byCategory.stale_media_or_guide).toBe(1);
    expect(report.summary.byCategory.stale_verification_after_change).toBe(1);
    expect(report.humanSectionsNeedingReview.some((r) => r.docUrn === staleDoc)).toBe(true);
  });

  it('supports Graph Explorer summaries and Korean/English Q56 natural language queries', () => {
    const store = new TripleGraphStore();
    const u2 = formatGraphUrn({
      scope: 'project',
      kind: 'UserDirective',
      slug: 'U2',
      version: '1',
    });
    const q28 = formatGraphUrn({
      scope: 'project',
      kind: 'DesignDecision',
      slug: 'Q28',
      version: '1',
    });
    const loadingProp = formatGraphUrn({
      scope: 'design-system',
      kind: 'Property',
      slug: 'Button.loading',
      version: '1.0.0',
    });
    const button = formatGraphUrn({
      scope: 'design-system',
      kind: 'Component',
      slug: 'Button',
      version: '1.0.0',
    });
    const ev = formatGraphUrn({
      scope: 'project',
      kind: 'VerificationEvidence',
      slug: 'ev-button',
      version: '1.0.0',
    });

    store.upsertNodes([
      {
        id: u2,
        scope: 'project',
        kind: 'UserDirective',
        slug: 'U2',
        version: '1',
        title: '2라운드 채택',
        status: 'verified',
        createdAt: '2026-12-06',
      },
      {
        id: q28,
        scope: 'project',
        kind: 'DesignDecision',
        slug: 'Q28',
        version: '1',
        title: '디자인 원본',
        summary: '독립된 디자인 명세를 원본으로 두고 병합한다.',
        status: 'verified',
        createdAt: '2026-12-06',
      },
      {
        id: loadingProp,
        scope: 'design-system',
        kind: 'Property',
        slug: 'Button.loading',
        version: '1.0.0',
        title: 'Button.loading',
        status: 'unknown',
      },
      {
        id: button,
        scope: 'design-system',
        kind: 'Component',
        slug: 'Button',
        version: '1.0.0',
        title: 'Button',
        status: 'verified',
      },
      {
        id: ev,
        scope: 'project',
        kind: 'VerificationEvidence',
        slug: 'ev-button',
        version: '1.0.0',
        title: 'Button Tests',
        status: 'stale',
      },
    ]);

    store.addEdges([
      { source: q28, relation: 'derives_from', target: u2 },
      { source: button, relation: 'depends_on', target: loadingProp },
      { source: ev, relation: 'verifies', target: button },
    ]);

    const summary = getExplorerSummary(store);
    expect(summary.counts.designDecisions).toBe(1);
    expect(summary.statusCounts.verified).toBe(3);
    expect(summary.statusCounts.unknown).toBe(1);
    expect(summary.statusCounts.stale).toBe(1);

    const details = getNodeDetails(store, loadingProp);
    expect(details?.dependents).toHaveLength(1);
    expect(details?.impact.allImpactedUrns).toContain(button);
    expect(details?.evidence.map((e) => e.id)).toContain(ev);

    // 1. Changes since last version (KR + EN)
    const changesKr = queryNaturalLanguage(store, '지난 버전 이후 무엇이 바뀌었어?', {
      changeHistory: [
        {
          id: 'chg_1',
          channel: 'studio-edit',
          kind: 'modified',
          timestamp: '2026-12-06T12:00:00Z',
          actor: 'studio',
          targetUrns: [loadingProp],
          summary: 'Updated Button.loading spinner token',
        },
      ],
    });
    expect(changesKr.intent).toBe('changes_since_version');
    expect(changesKr.matchedNodes.map((n) => n.id)).toContain(loadingProp);

    const changesEn = queryNaturalLanguage(store, 'What changed since v0.9.0?');
    expect(changesEn.intent).toBe('changes_since_version');

    // 2. Deletion impact (KR + EN)
    const delKr = queryNaturalLanguage(store, 'Button.loading을 삭제하면 어디가 깨져?');
    expect(delKr.intent).toBe('deletion_impact');
    expect(delKr.impact?.allImpactedUrns).toContain(button);

    const delEn = queryNaturalLanguage(store, 'What breaks if I delete Button.loading?');
    expect(delEn.intent).toBe('deletion_impact');
    expect(delEn.impact?.allImpactedUrns).toContain(button);

    // 3. Doc vs code mismatch (KR + EN)
    const mismatchKr = queryNaturalLanguage(store, '문서와 실제 구현이 다른 부분을 전부 찾아줘.');
    expect(mismatchKr.intent).toBe('doc_code_mismatch');
    expect(mismatchKr.consistency).toBeDefined();

    // 4. Unverified features (KR + EN)
    const unverifiedKr = queryNaturalLanguage(store, '검증되지 않은 기능만 보여줘.');
    expect(unverifiedKr.intent).toBe('unverified_features');
    expect(unverifiedKr.matchedNodes.map((n) => n.id)).toEqual(
      expect.arrayContaining([loadingProp, ev]),
    );

    const unverifiedEn = queryNaturalLanguage(store, 'Show unverified features');
    expect(unverifiedEn.intent).toBe('unverified_features');

    // 5. Design decision rationale (KR + EN)
    const decisionKr = queryNaturalLanguage(store, 'Q28 설계 결정은 언제 왜 내려졌어?');
    expect(decisionKr.intent).toBe('decision_rationale');
    expect(decisionKr.rationaleDetails?.[0]?.decision.slug).toBe('Q28');
    expect(decisionKr.rationaleDetails?.[0]?.approvedBy[0]?.slug).toBe('U2');

    const decisionEn = queryNaturalLanguage(store, 'Why was Q28 decided?');
    expect(decisionEn.intent).toBe('decision_rationale');
    expect(decisionEn.rationaleDetails?.[0]?.decision.slug).toBe('Q28');
  });

  it('ignores auto-block markers inside fenced code blocks, escapes forged end markers, preserves YAML frontmatter, and compares prerelease semver numerically', () => {
    const docWithFencesAndFrontmatter = [
      '---',
      'title: Guarded Block Guide',
      'version: 1.0.0',
      '---',
      '# Guarded Block Guide',
      '',
      'Example syntax inside backtick fence (unclosed start marker must not throw):',
      '```markdown',
      '<!-- dss:auto:start:example-block -->',
      'Unclosed example inside code fence',
      '```',
      '',
      'Example syntax inside tilde fence (must never be overwritten):',
      '~~~markdown',
      '<!-- dss:auto:start:props-table -->',
      'Example props table inside fence',
      '<!-- dss:auto:end:props-table -->',
      '~~~',
      '',
      '<!-- dss:auto:start:props-table -->',
      '| Prop | Type |',
      '<!-- dss:auto:end:props-table -->',
    ].join('\n');

    const parsed = parseGuardedDocument(docWithFencesAndFrontmatter);
    expect(parsed.autoBlocks).toHaveLength(1);
    expect(parsed.autoBlocks[0]?.id).toBe('props-table');
    expect(parsed.autoBlocks[0]?.content).toBe('| Prop | Type |');

    const updated = updateGuardedBlocks(
      docWithFencesAndFrontmatter,
      {
        'props-table': '| Prop | Type |\n<!-- dss:auto:end:props-table -->\n| injected | string |',
      },
      {
        flagHumanSectionsForReview: true,
        reviewReason: 'Props updated',
      },
    );

    expect(updated.updatedBlockIds).toEqual(['props-table']);
    // YAML frontmatter MUST remain at line 1 and banner MUST be inserted right after closing ---
    const lines = updated.markdown.split('\n');
    expect(lines[0]).toBe('---');
    expect(lines[3]).toBe('---');
    expect(lines[4]).toBe('<!-- dss:review-required: Props updated -->');
    // Tilde-fenced example must remain completely untouched
    expect(updated.markdown).toContain('Example props table inside fence');
    // Forged end marker inside replacement must be escaped so re-parsing stays intact
    const reparsed = parseGuardedDocument(updated.markdown);
    expect(reparsed.autoBlocks).toHaveLength(1);
    expect(reparsed.autoBlocks[0]?.content).toContain('| injected | string |');
    expect(reparsed.autoBlocks[0]?.content).toContain('&lt;!-- dss:auto:end:props-table --&gt;');

    // Prerelease semver numeric comparison
    expect(compareSemverOrString('1.10.0-beta', '1.9.0')).toBeGreaterThan(0);
    expect(compareSemverOrString('1.9.0', '1.10.0-beta')).toBeLessThan(0);
    expect(compareSemverOrString('1.0.0', '1.0.0-beta')).toBeGreaterThan(0);
    expect(compareSemverOrString('1.0.0-beta', '1.0.0')).toBeLessThan(0);
    expect(compareSemverOrString('1.0.0-beta.10', '1.0.0-beta.2')).toBeGreaterThan(0);

    // Consistency check with prerelease screenshotVersion vs release target version
    const semverStore = new TripleGraphStore();
    const compUrn = formatGraphUrn({
      scope: 'design-system',
      kind: 'Component',
      slug: 'modal',
      version: '1.10.0-beta',
    });
    const docUrn = formatGraphUrn({
      scope: 'project',
      kind: 'Documentation',
      slug: 'doc-modal',
      version: '1.0.0',
    });
    semverStore.upsertNodes([
      {
        id: compUrn,
        scope: 'design-system',
        kind: 'Component',
        slug: 'modal',
        version: '1.10.0-beta',
        title: 'Modal',
        status: 'verified',
        metadata: { implemented: true },
      },
      {
        id: docUrn,
        scope: 'project',
        kind: 'Documentation',
        slug: 'doc-modal',
        version: '1.0.0',
        title: 'Modal Guide',
        status: 'verified',
        metadata: { screenshotVersion: '1.9.0' },
      },
    ]);
    semverStore.addEdge({ source: docUrn, relation: 'documents', target: compUrn });
    const report = checkConsistency(semverStore);
    expect(report.summary.byCategory.stale_media_or_guide).toBe(1);
  });

  it('filters changes since vX strictly after baseline and separates stale/failed status queries', () => {
    const store = new TripleGraphStore();
    const oldNode = formatGraphUrn({
      scope: 'design-system',
      kind: 'DesignToken',
      slug: 'tok.old',
      version: '0.9.0',
    });
    const baseNode = formatGraphUrn({
      scope: 'design-system',
      kind: 'DesignToken',
      slug: 'tok.base',
      version: '1.0.0',
    });
    const newNode = formatGraphUrn({
      scope: 'design-system',
      kind: 'DesignToken',
      slug: 'tok.new',
      version: '1.2.0',
    });
    const preNode = formatGraphUrn({
      scope: 'design-system',
      kind: 'DesignToken',
      slug: 'tok.pre',
      version: '1.10.0-beta',
    });
    const staleEv = formatGraphUrn({
      scope: 'project',
      kind: 'VerificationEvidence',
      slug: 'ev-stale',
      version: '1.0.0',
    });
    const failedEv = formatGraphUrn({
      scope: 'project',
      kind: 'VerificationEvidence',
      slug: 'ev-failed',
      version: '1.0.0',
    });
    const unknownNode = formatGraphUrn({
      scope: 'project',
      kind: 'Requirement',
      slug: 'req-unknown',
      version: '1.0.0',
    });

    store.upsertNodes([
      {
        id: oldNode,
        scope: 'design-system',
        kind: 'DesignToken',
        slug: 'tok.old',
        version: '0.9.0',
        title: 'Old Token',
        status: 'verified',
      },
      {
        id: baseNode,
        scope: 'design-system',
        kind: 'DesignToken',
        slug: 'tok.base',
        version: '1.0.0',
        title: 'Base Token',
        status: 'verified',
      },
      {
        id: newNode,
        scope: 'design-system',
        kind: 'DesignToken',
        slug: 'tok.new',
        version: '1.2.0',
        title: 'New Token',
        status: 'verified',
      },
      {
        id: preNode,
        scope: 'design-system',
        kind: 'DesignToken',
        slug: 'tok.pre',
        version: '1.10.0-beta',
        title: 'Pre Token',
        status: 'verified',
      },
      {
        id: staleEv,
        scope: 'project',
        kind: 'VerificationEvidence',
        slug: 'ev-stale',
        version: '1.0.0',
        title: 'Stale Evidence',
        status: 'stale',
      },
      {
        id: failedEv,
        scope: 'project',
        kind: 'VerificationEvidence',
        slug: 'ev-failed',
        version: '1.0.0',
        title: 'Failed Evidence',
        status: 'failed',
      },
      {
        id: unknownNode,
        scope: 'project',
        kind: 'Requirement',
        slug: 'req-unknown',
        version: '1.0.0',
        title: 'Unknown Req',
        status: 'unknown',
      },
    ]);

    // 1. Node fallback strictly > sinceVersion (excludes 0.9.0 and 1.0.0)
    const fallbackRes = queryNaturalLanguage(store, 'changes since v1.0.0');
    expect(fallbackRes.intent).toBe('changes_since_version');
    expect(fallbackRes.matchedNodes.map((n) => n.id).sort()).toEqual([newNode, preNode].sort());

    // 2. Change history filtered strictly after sinceVersion (metadata version & baseline timestamp)
    const historyRes = queryNaturalLanguage(store, 'What changed since v1.0.0?', {
      changeHistory: [
        {
          id: 'chg_old',
          channel: 'studio-edit',
          kind: 'modified',
          timestamp: '2026-12-01T10:00:00Z',
          actor: 'dev',
          targetUrns: [oldNode],
          summary: 'Old change',
          metadata: { version: '0.9.0' },
        },
        {
          id: 'chg_base',
          channel: 'studio-edit',
          kind: 'modified',
          timestamp: '2026-12-02T10:00:00Z',
          actor: 'dev',
          targetUrns: [baseNode],
          summary: 'Release 1.0.0 baseline',
          metadata: { version: '1.0.0' },
        },
        {
          id: 'chg_after_ver',
          channel: 'studio-edit',
          kind: 'modified',
          timestamp: '2026-12-03T10:00:00Z',
          actor: 'dev',
          targetUrns: [newNode],
          summary: 'Post-1.0.0 versioned change',
          metadata: { version: '1.2.0' },
        },
        {
          id: 'chg_after_ts',
          channel: 'studio-edit',
          kind: 'modified',
          timestamp: '2026-12-04T10:00:00Z',
          actor: 'dev',
          targetUrns: [preNode],
          summary: 'Post-1.0.0 unversioned change after baseline timestamp',
        },
      ],
    });
    expect(historyRes.changes?.map((c) => c.id)).toEqual(['chg_after_ver', 'chg_after_ts']);
    expect(historyRes.matchedNodes.map((n) => n.id).sort()).toEqual([newNode, preNode].sort());

    // 3. Separate status filter intents: stale ONLY returns stale, failed ONLY returns failed
    const staleOnly = queryNaturalLanguage(store, 'Show stale nodes');
    expect(staleOnly.intent).toBe('stale_features');
    expect(staleOnly.matchedNodes.map((n) => n.id)).toEqual([staleEv]);

    const failedOnly = queryNaturalLanguage(store, 'Show failed checks');
    expect(failedOnly.intent).toBe('failed_features');
    expect(failedOnly.matchedNodes.map((n) => n.id)).toEqual([failedEv]);

    const failedShort = queryNaturalLanguage(store, 'failed');
    expect(failedShort.intent).toBe('failed_features');
    expect(failedShort.matchedNodes.map((n) => n.id)).toEqual([failedEv]);

    const allUnverified = queryNaturalLanguage(store, 'Show unverified features');
    expect(allUnverified.intent).toBe('unverified_features');
    expect(allUnverified.matchedNodes.map((n) => n.id).sort()).toEqual(
      [failedEv, staleEv, unknownNode].sort(),
    );
  });
});
