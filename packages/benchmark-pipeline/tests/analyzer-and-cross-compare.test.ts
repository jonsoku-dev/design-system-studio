import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  analyzeOssRepository,
  analyzeRestrictedReference,
  buildCrossComparisonReport,
  CORE_COMPONENTS,
  DEFAULT_RESTRICTED_REFERENCES,
  inspectRepoLicense,
  inspectRestrictedReference,
  Q41_DIMENSIONS,
  Q42_COMPARISON_AXES,
  scanKnowledgeForLeaks,
  type OssRepoBenchmarkTarget,
} from '../src/index.js';
import type { GraphDocument, KnowledgeCatalog } from '@dss/core-graph';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dss-bench-an-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Q41 12-dimension analyzer & Q42 cross-library comparison', () => {
  it('extracts all 12 Q41 dimensions, component signals, patterns, and commit-linked evidence without local paths', () => {
    const repoDir = createTempDir();
    mkdirSync(path.join(repoDir, 'packages', 'react', 'src', 'components', 'Button'), { recursive: true });
    mkdirSync(path.join(repoDir, 'packages', 'react', 'src', 'components', 'Dialog'), { recursive: true });
    mkdirSync(path.join(repoDir, 'docs'), { recursive: true });

    writeFileSync(
      path.join(repoDir, 'LICENSE'),
      'MIT License\n\nCopyright (c) 2026 Fixture UI\n\nPermission is hereby granted, free of charge, without restriction.',
    );
    writeFileSync(
      path.join(repoDir, 'package.json'),
      JSON.stringify({
        name: 'fixture-ui',
        version: '2.3.0',
        license: 'MIT',
        devDependencies: { vitest: '^2.0.0', tailwindcss: '^4.0.0' },
      }),
    );
    writeFileSync(path.join(repoDir, 'vitest.config.ts'), 'export default {};');
    writeFileSync(path.join(repoDir, 'README.md'), '# Fixture UI\n');
    writeFileSync(path.join(repoDir, 'CHANGELOG.md'), '# Changelog\n');

    writeFileSync(
      path.join(repoDir, 'packages', 'react', 'src', 'components', 'Button', 'Button.tsx'),
      `
import { cva } from 'class-variance-authority';
export interface ButtonProps {
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  asChild?: boolean;
  startIcon?: unknown;
  disabled?: boolean;
}
const styles = cva('inline-flex rounded-md px-3', {
  variants: {
    variant: { primary: 'bg-blue-600', secondary: 'bg-gray-200', ghost: 'bg-transparent' },
    size: { sm: 'h-8', md: 'h-10', lg: 'h-12' },
  },
});
export function Button({ variant, size, isLoading, asChild, disabled }: ButtonProps) {
  return <button data-state={isLoading ? 'loading' : 'idle'} aria-busy={isLoading} aria-disabled={disabled} onKeyDown={(e) => e.key === 'Enter'} />;
}
`,
    );

    writeFileSync(
      path.join(repoDir, 'packages', 'react', 'src', 'components', 'Dialog', 'Dialog.tsx'),
      `
export function Dialog({ open, defaultOpen, onOpenChange, modal }: { open?: boolean; defaultOpen?: boolean; onOpenChange?: () => void; modal?: boolean }) {
  const state = useControllableState(open, defaultOpen, onOpenChange);
  const FocusScope = 'div';
  const Portal = 'div';
  const DismissableLayer = 'div';
  return <div role="dialog" aria-modal="true" aria-labelledby="dlg-title" data-state={state ? 'open' : 'closed'} onKeyDown={(e) => e.key === 'Escape'} />;
}
`,
    );
    writeFileSync(
      path.join(repoDir, 'packages', 'react', 'src', 'components', 'Button', 'Button.test.tsx'),
      'it("renders button", () => {});',
    );

    const target: OssRepoBenchmarkTarget = {
      sourceType: 'oss-git-repo',
      id: 'fixture-ui',
      slug: 'fixture-ui',
      name: 'Fixture UI',
      kind: 'ui-library',
      category: 'source-distribution',
      repoUrl: 'https://github.com/example/fixture-ui.git',
      summary: 'Fixture UI component library',
      visibility: 'public',
    };

    const license = inspectRepoLicense(target, repoDir);
    const analysis = analyzeOssRepository(
      target,
      repoDir,
      '1234567890abcdef1234567890abcdef12345678',
      license,
      { branch: 'main' },
    );

    // All 12 Q41 dimensions must be populated
    for (const dim of Q41_DIMENSIONS) {
      expect(analysis.dimensions[dim]).toBeDefined();
      expect(analysis.dimensions[dim].summary.length).toBeGreaterThan(10);
      for (const fileRef of analysis.dimensions[dim].evidenceFiles) {
        expect(path.isAbsolute(fileRef)).toBe(false);
        expect(fileRef).not.toContain('/Users/');
      }
    }

    const button = analysis.components.find((c) => c.canonicalName === 'Button');
    const dialog = analysis.components.find((c) => c.canonicalName === 'Dialog');
    expect(button).toBeDefined();
    expect(dialog).toBeDefined();
    expect(button?.propsDetected).toEqual(
      expect.arrayContaining(['variant', 'size', 'isLoading', 'asChild', 'startIcon', 'disabled']),
    );
    expect(button?.supportsLoading).toBe(true);
    expect(button?.supportsAsChildOrPolymorphic).toBe(true);
    expect(button?.stylingMechanisms).toEqual(expect.arrayContaining(['cva', 'data-attributes']));
    expect(button?.sizeTokens).toEqual(expect.arrayContaining(['sm', 'md', 'lg']));
    expect(dialog?.ariaAttributes).toEqual(
      expect.arrayContaining(['aria-modal', 'aria-labelledby', 'role=dialog']),
    );
    expect(dialog?.keyboardInteractions).toContain('Escape');
    expect(analysis.patterns.length).toBeGreaterThanOrEqual(4);
    expect(analysis.antiPatterns.length).toBeGreaterThanOrEqual(1);
    expect(analysis.decisions[0]?.sources?.some((s) => s.includes('1234567890ab'))).toBe(true);

    // Cross-library comparison including a restricted reference
    const tossRef = DEFAULT_RESTRICTED_REFERENCES[0]!;
    const tossLicense = inspectRestrictedReference(tossRef);
    const tossAnalysis = analyzeRestrictedReference(tossRef, tossLicense);
    expect(tossAnalysis.redistributable).toBe(false);
    expect(tossAnalysis.components).toEqual([]);
    expect(tossAnalysis.patterns).toEqual([]);

    const report = buildCrossComparisonReport([analysis, tossAnalysis], { version: '1.0.0' });
    expect(report.coreComponents).toEqual([...CORE_COMPONENTS]);
    expect(report.axes).toEqual([...Q42_COMPARISON_AXES]);
    expect(report.comparisons).toHaveLength(CORE_COMPONENTS.length);

    const buttonComparison = report.comparisons.find((c) => c.component === 'Button')!;
    const fixtureCell = buttonComparison.libraries.find((l) => l.sourceId === 'fixture-ui')!;
    const tossCell = buttonComparison.libraries.find((l) => l.sourceId === 'toss-tds')!;
    expect(fixtureCell.supported).toBe(true);
    expect(fixtureCell.axes.loadingFeedback).toContain('Explicit loading');
    expect(tossCell.supported).toBe(false);
    expect(tossCell.redistributable).toBe(false);
    expect(tossCell.axes.apiDesign).toContain('Restricted reference-only');
    expect(report.overallRecommendations.map((r) => r.purpose)).toEqual([
      'headless',
      'styled-component',
      'source-distribution',
      'creative-marketing',
      'product-design-system',
    ]);
  });

  it('verifies real published knowledge/v1.0.0 and docs/benchmarks artifacts pass leak scanner and contracts', () => {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
    const v1Dir = path.join(repoRoot, 'knowledge', 'v1.0.0');
    const docsDir = path.join(repoRoot, 'docs', 'benchmarks');

    expect(existsSync(path.join(v1Dir, 'catalog.json'))).toBe(true);
    expect(existsSync(path.join(v1Dir, 'knowledge-graph.json'))).toBe(true);
    expect(existsSync(path.join(v1Dir, 'comparisons.json'))).toBe(true);
    expect(existsSync(path.join(v1Dir, 'licenses.json'))).toBe(true);
    expect(existsSync(path.join(docsDir, 'README.md'))).toBe(true);
    expect(existsSync(path.join(docsDir, 'COMPARISON_MATRIX.md'))).toBe(true);
    expect(existsSync(path.join(docsDir, 'LICENSES.md'))).toBe(true);

    const catalog = JSON.parse(readFileSync(path.join(v1Dir, 'catalog.json'), 'utf8')) as KnowledgeCatalog;
    const graph = JSON.parse(readFileSync(path.join(v1Dir, 'knowledge-graph.json'), 'utf8')) as GraphDocument;

    expect(catalog.version).toBe('1.0.0');
    expect(catalog.sources).toHaveLength(9);
    const ossSources = catalog.sources.filter((s) => s.redistributable);
    const restrictedSources = catalog.sources.filter((s) => !s.redistributable);
    expect(ossSources).toHaveLength(7);
    expect(restrictedSources.map((s) => s.id).sort()).toEqual(['line-design-system', 'toss-tds']);
    for (const restricted of restrictedSources) {
      expect(restricted.componentsAnalyzed).toEqual([]);
    }

    expect(graph.scope).toBe('knowledge');
    expect(graph.nodes.length).toBeGreaterThan(20);
    expect(graph.edges.length).toBeGreaterThan(20);

    const leakResult = scanKnowledgeForLeaks(
      { directories: [v1Dir, docsDir], catalog, graph },
      { repoRoot },
    );
    expect(leakResult.clean).toBe(true);
    expect(leakResult.findings).toEqual([]);
  });
});
