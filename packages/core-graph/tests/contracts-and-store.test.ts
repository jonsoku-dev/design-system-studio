import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  formatGraphUrn,
  isGraphUrn,
  parseGraphUrn,
  TripleGraphStore,
  tryParseGraphUrn,
} from '@dss/core-graph';
import { describe, expect, it } from 'vitest';

describe('Graph URN contracts & TripleGraphStore (Q51, Q52)', () => {
  it('formats and parses canonical URNs across all three scopes', () => {
    const projectUrn = formatGraphUrn({
      scope: 'project',
      kind: 'DesignDecision',
      slug: 'Q51',
      version: '1',
    });
    const knowledgeUrn = formatGraphUrn({
      scope: 'knowledge',
      kind: 'BenchmarkSource',
      slug: 'radix-ui/primitives',
      version: '1.2.0',
    });
    const dsUrn = formatGraphUrn({
      scope: 'design-system',
      kind: 'Component',
      slug: 'button.loading',
      version: '2.0.0',
    });

    expect(projectUrn).toBe('urn:dss:project:DesignDecision:Q51@1');
    expect(parseGraphUrn(projectUrn)).toEqual({
      urn: projectUrn,
      scope: 'project',
      kind: 'DesignDecision',
      slug: 'Q51',
      version: '1',
    });
    expect(parseGraphUrn(knowledgeUrn).scope).toBe('knowledge');
    expect(parseGraphUrn(dsUrn).slug).toBe('button.loading');
    expect(isGraphUrn(dsUrn)).toBe(true);
  });

  it('rejects malformed URNs at the boundary', () => {
    expect(tryParseGraphUrn('not-a-urn')).toBeNull();
    expect(tryParseGraphUrn('urn:dss:invalid:Component:button@1')).toBeNull();
    expect(tryParseGraphUrn('urn:dss:project:UnknownKind:foo@1')).toBeNull();
    expect(tryParseGraphUrn('urn:dss:project:Module:foo')).toBeNull();
    expect(() => parseGraphUrn('urn:dss:project:Module:bad slug@1')).toThrow();
  });

  it('links Project, Knowledge, and DesignSystem graphs and traces cross-graph lineage', () => {
    const store = new TripleGraphStore({
      version: '1.0.0',
      scopeVersions: {
        project: '1.0.0',
        knowledge: '2026.12',
        'design-system': '0.1.0',
      },
    });

    const decisionUrn = formatGraphUrn({
      scope: 'project',
      kind: 'DesignDecision',
      slug: 'Q51',
      version: '1',
    });
    const generatorModuleUrn = formatGraphUrn({
      scope: 'project',
      kind: 'Module',
      slug: 'packages/design-intelligence/button-gen',
      version: '1.0.0',
    });
    const benchmarkUrn = formatGraphUrn({
      scope: 'knowledge',
      kind: 'BenchmarkSource',
      slug: 'radix-primitives',
      version: '1.1.0',
    });
    const patternUrn = formatGraphUrn({
      scope: 'knowledge',
      kind: 'KnowledgePattern',
      slug: 'accessible-button',
      version: '1.0.0',
    });
    const buttonUrn = formatGraphUrn({
      scope: 'design-system',
      kind: 'Component',
      slug: 'button',
      version: '0.1.0',
    });

    store.upsertNodes([
      {
        id: decisionUrn,
        scope: 'project',
        kind: 'DesignDecision',
        slug: 'Q51',
        version: '1',
        title: '세 가지 그래프',
        status: 'verified',
      },
      {
        id: generatorModuleUrn,
        scope: 'project',
        kind: 'Module',
        slug: 'packages/design-intelligence/button-gen',
        version: '1.0.0',
        title: 'Button Generator Module',
        status: 'verified',
      },
      {
        id: benchmarkUrn,
        scope: 'knowledge',
        kind: 'BenchmarkSource',
        slug: 'radix-primitives',
        version: '1.1.0',
        title: 'Radix Primitives',
        status: 'verified',
      },
      {
        id: patternUrn,
        scope: 'knowledge',
        kind: 'KnowledgePattern',
        slug: 'accessible-button',
        version: '1.0.0',
        title: 'Accessible Button Pattern',
        status: 'verified',
      },
      {
        id: buttonUrn,
        scope: 'design-system',
        kind: 'Component',
        slug: 'button',
        version: '0.1.0',
        title: 'Button',
        status: 'verified',
      },
    ]);

    store.addEdges([
      { source: generatorModuleUrn, relation: 'implements', target: decisionUrn },
      { source: patternUrn, relation: 'derives_from', target: benchmarkUrn },
      { source: buttonUrn, relation: 'derives_from', target: patternUrn },
      { source: buttonUrn, relation: 'references', target: generatorModuleUrn },
    ]);

    const bundle = store.toBundle();
    expect(bundle.project.nodes).toHaveLength(2);
    expect(bundle.knowledge.nodes).toHaveLength(2);
    expect(bundle.designSystem.nodes).toHaveLength(1);
    expect(bundle.crossLinks).toHaveLength(2);

    const lineage = store.traceCrossGraphLineage(buttonUrn);
    expect(lineage.byScope.project.map((n) => n.id)).toContain(decisionUrn);
    expect(lineage.byScope.knowledge.map((n) => n.id)).toContain(benchmarkUrn);
    expect(lineage.byScope['design-system'].map((n) => n.id)).toContain(buttonUrn);
    expect(lineage.crossEdges).toHaveLength(2);
  });

  it('produces deterministic topological order and persists/reloads JSON cleanly', () => {
    const store = new TripleGraphStore();
    const tokenUrn = formatGraphUrn({
      scope: 'design-system',
      kind: 'DesignToken',
      slug: 'color.primary',
      version: '1.0.0',
    });
    const compUrn = formatGraphUrn({
      scope: 'design-system',
      kind: 'Component',
      slug: 'button',
      version: '1.0.0',
    });
    const tmplUrn = formatGraphUrn({
      scope: 'design-system',
      kind: 'Template',
      slug: 'checkout-screen',
      version: '1.0.0',
    });

    store.upsertNodes([
      {
        id: tmplUrn,
        scope: 'design-system',
        kind: 'Template',
        slug: 'checkout-screen',
        version: '1.0.0',
        title: 'Checkout Screen',
        status: 'verified',
      },
      {
        id: compUrn,
        scope: 'design-system',
        kind: 'Component',
        slug: 'button',
        version: '1.0.0',
        title: 'Button',
        status: 'verified',
      },
      {
        id: tokenUrn,
        scope: 'design-system',
        kind: 'DesignToken',
        slug: 'color.primary',
        version: '1.0.0',
        title: 'Primary Color',
        status: 'verified',
      },
    ]);
    store.addEdges([
      { source: compUrn, relation: 'depends_on', target: tokenUrn },
      { source: tmplUrn, relation: 'depends_on', target: compUrn },
    ]);

    const topo = store.topologicalSort('design-system');
    expect(topo.cycles).toEqual([]);
    expect(topo.ordered).toEqual([tokenUrn, compUrn, tmplUrn]);

    const tempDir = mkdtempSync(path.join(tmpdir(), 'dss-graph-test-'));
    try {
      const filePath = path.join(tempDir, 'bundle.json');
      store.saveToFile(filePath);
      const reloaded = TripleGraphStore.loadFromFile(filePath);
      expect(reloaded.serialize()).toBe(store.serialize());
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('maintains adjacency indexes, validates strictEndpoints while preserving cross-graph links, and isolates true SCC cycles in topologicalSort', () => {
    const strictStore = new TripleGraphStore({ strictEndpoints: true });
    const reqUrn = formatGraphUrn({
      scope: 'project',
      kind: 'Requirement',
      slug: 'req-a',
      version: '1.0.0',
    });
    const compUrn = formatGraphUrn({
      scope: 'design-system',
      kind: 'Component',
      slug: 'comp-a',
      version: '1.0.0',
    });
    const missingUrn = formatGraphUrn({
      scope: 'knowledge',
      kind: 'KnowledgePattern',
      slug: 'missing',
      version: '1.0.0',
    });

    strictStore.upsertNodes([
      {
        id: reqUrn,
        scope: 'project',
        kind: 'Requirement',
        slug: 'req-a',
        version: '1.0.0',
        title: 'Req A',
        status: 'verified',
      },
      {
        id: compUrn,
        scope: 'design-system',
        kind: 'Component',
        slug: 'comp-a',
        version: '1.0.0',
        title: 'Comp A',
        status: 'verified',
      },
    ]);

    // Cross-graph link between existing nodes succeeds and resolves via resolveNode
    strictStore.addEdge({ source: compUrn, relation: 'implements', target: reqUrn });
    expect(strictStore.resolveNode(reqUrn)?.id).toBe(reqUrn);
    expect(strictStore.getOutgoingEdges(compUrn)).toHaveLength(1);
    expect(strictStore.getIncomingEdges(reqUrn)).toHaveLength(1);

    // Missing endpoint rejected when strictEndpoints is true
    expect(() =>
      strictStore.addEdge({ source: compUrn, relation: 'derives_from', target: missingUrn }),
    ).toThrow(/missing endpoint/i);

    // Non-strict fromJSON preserves dangling edges and reports validation warnings
    const looseStore = new TripleGraphStore();
    looseStore.upsertNode({
      id: compUrn,
      scope: 'design-system',
      kind: 'Component',
      slug: 'comp-a',
      version: '1.0.0',
      title: 'Comp A',
      status: 'verified',
    });
    looseStore.addEdge({ source: compUrn, relation: 'derives_from', target: missingUrn });
    const reloadedLoose = TripleGraphStore.fromJSON(looseStore.toJSON());
    expect(reloadedLoose.getDanglingEdges()).toHaveLength(1);
    expect(reloadedLoose.getValidationWarnings().length).toBeGreaterThanOrEqual(1);
    expect(() => TripleGraphStore.fromJSON(looseStore.toJSON(), { strictEndpoints: true })).toThrow(
      /missing endpoint/i,
    );

    // Tarjan SCC isolates ONLY true cycle members (excludes non-cyclic downstream node)
    const cycleStore = new TripleGraphStore();
    const u = formatGraphUrn({
      scope: 'design-system',
      kind: 'DesignToken',
      slug: 'u',
      version: '1.0.0',
    });
    const a = formatGraphUrn({
      scope: 'design-system',
      kind: 'Component',
      slug: 'a',
      version: '1.0.0',
    });
    const b = formatGraphUrn({
      scope: 'design-system',
      kind: 'Component',
      slug: 'b',
      version: '1.0.0',
    });
    const downstream = formatGraphUrn({
      scope: 'design-system',
      kind: 'Template',
      slug: 'downstream',
      version: '1.0.0',
    });
    const selfLoop = formatGraphUrn({
      scope: 'design-system',
      kind: 'Component',
      slug: 'self-loop',
      version: '1.0.0',
    });

    cycleStore.upsertNodes([
      {
        id: u,
        scope: 'design-system',
        kind: 'DesignToken',
        slug: 'u',
        version: '1.0.0',
        title: 'U',
        status: 'verified',
      },
      {
        id: a,
        scope: 'design-system',
        kind: 'Component',
        slug: 'a',
        version: '1.0.0',
        title: 'A',
        status: 'verified',
      },
      {
        id: b,
        scope: 'design-system',
        kind: 'Component',
        slug: 'b',
        version: '1.0.0',
        title: 'B',
        status: 'verified',
      },
      {
        id: downstream,
        scope: 'design-system',
        kind: 'Template',
        slug: 'downstream',
        version: '1.0.0',
        title: 'Downstream',
        status: 'verified',
      },
      {
        id: selfLoop,
        scope: 'design-system',
        kind: 'Component',
        slug: 'self-loop',
        version: '1.0.0',
        title: 'Self Loop',
        status: 'verified',
      },
    ]);
    cycleStore.addEdges([
      { source: a, relation: 'depends_on', target: u },
      { source: a, relation: 'depends_on', target: b },
      { source: b, relation: 'depends_on', target: a },
      { source: downstream, relation: 'depends_on', target: a },
      { source: selfLoop, relation: 'depends_on', target: selfLoop },
    ]);

    const topo = cycleStore.topologicalSort('design-system');
    expect(topo.ordered).toEqual([u]);
    expect(topo.cycles).toEqual([a, b, selfLoop].sort((x, y) => x.localeCompare(y)));
    expect(topo.cycles).not.toContain(downstream);
    expect(topo.cycles).not.toContain(u);

    // Adjacency index cleans up properly on removeNode
    cycleStore.removeNode(a);
    expect(cycleStore.getOutgoingEdges(downstream)).toEqual([]);
    expect(cycleStore.getIncomingEdges(u)).toEqual([]);
  });
});
