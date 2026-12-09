import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GraphDocument, KnowledgeCatalog } from '@dss/core-graph';
import { afterEach, describe, expect, it } from 'vitest';
import {
  analyzeOssRepository,
  analyzeRestrictedReference,
  buildCrossComparisonReport,
  CORE_COMPONENTS,
  type CrossComparisonReport,
  DEFAULT_RESTRICTED_REFERENCES,
  inspectRepoLicense,
  inspectRestrictedReference,
  type LibraryAnalysisResult,
  type LicenseInspectionResult,
  type OssRepoBenchmarkTarget,
  publishKnowledgeBundle,
  Q41_DIMENSIONS,
  Q42_COMPARISON_AXES,
  scanKnowledgeForLeaks,
} from '../src/index.js';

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
    mkdirSync(path.join(repoDir, 'packages', 'react', 'src', 'components', 'Button'), {
      recursive: true,
    });
    mkdirSync(path.join(repoDir, 'packages', 'react', 'src', 'components', 'Dialog'), {
      recursive: true,
    });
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

    const catalog = JSON.parse(
      readFileSync(path.join(v1Dir, 'catalog.json'), 'utf8'),
    ) as KnowledgeCatalog;
    const graph = JSON.parse(
      readFileSync(path.join(v1Dir, 'knowledge-graph.json'), 'utf8'),
    ) as GraphDocument;
    const comparisons = JSON.parse(
      readFileSync(path.join(v1Dir, 'comparisons.json'), 'utf8'),
    ) as CrossComparisonReport;
    const licenses = JSON.parse(
      readFileSync(path.join(v1Dir, 'licenses.json'), 'utf8'),
    ) as LicenseInspectionResult[];
    const analyses = JSON.parse(
      readFileSync(path.join(v1Dir, 'analyses.json'), 'utf8'),
    ) as LibraryAnalysisResult[];

    expect(catalog.version).toBe('1.0.0');
    expect(catalog.sources).toHaveLength(9);
    const ossSources = catalog.sources.filter((s) => s.redistributable);
    const restrictedSources = catalog.sources.filter((s) => !s.redistributable);
    expect(ossSources).toHaveLength(7);
    expect(restrictedSources.map((s) => s.id).sort()).toEqual(['line-design-system', 'toss-tds']);
    for (const restricted of restrictedSources) {
      expect(restricted.componentsAnalyzed).toEqual([]);
    }

    const muiAnalysis = analyses.find((a) => a.sourceId === 'material-ui');
    const muiButtonComp = muiAnalysis?.components.find((c) => c.canonicalName === 'Button');
    expect(muiButtonComp?.sizeTokens).toEqual(['small', 'medium', 'large']);

    const buttonRow = comparisons.comparisons
      .find((c) => c.component === 'Button')
      ?.libraries.find((l) => l.sourceId === 'material-ui');
    expect(buttonRow?.axes.sizeScale).toContain('small, medium, large');
    expect(buttonRow?.axes.sizeScale).not.toContain('Consumer-extensible sizing');

    const selectRow = comparisons.comparisons
      .find((c) => c.component === 'Select')
      ?.libraries.find((l) => l.sourceId === 'material-ui');
    expect(selectRow?.axes.accessibility).toContain('Custom Menu/Popover listbox');
    expect(selectRow?.axes.accessibility).toContain('native');
    expect(selectRow?.axes.accessibility).not.toContain('Relies on native semantic HTML');

    const matrixMd = readFileSync(path.join(docsDir, 'COMPARISON_MATRIX.md'), 'utf8');
    expect(matrixMd).toContain('Custom Menu/Popover listbox');

    const radixAnalysis = analyses.find((a) => a.sourceId === 'radix-primitives');
    expect(radixAnalysis?.packageVersion).toBeDefined();
    expect(radixAnalysis?.packageVersion).not.toBe('0.1.0');
    expect(radixAnalysis?.packageVersion).not.toBe('0.0.0');
    const radixDoc = readFileSync(path.join(docsDir, 'libraries', 'radix-primitives.md'), 'utf8');
    expect(radixDoc).not.toContain('root package v0.1.0');
    expect(radixDoc).toContain(`v${radixAnalysis?.packageVersion}`);

    expect(graph.scope).toBe('knowledge');
    expect(graph.nodes.length).toBeGreaterThan(20);
    expect(graph.edges.length).toBeGreaterThan(20);

    const leakResult = scanKnowledgeForLeaks(
      { directories: [v1Dir, docsDir], catalog, graph, comparisons, licenses, analyses },
      { repoRoot },
    );
    expect(leakResult.clean).toBe(true);
    expect(leakResult.findings).toEqual([]);
  });

  it('refuses to clear a knowledge file whose structure it cannot read', () => {
    const dir = createTempDir();
    writeFileSync(path.join(dir, 'catalog.json'), '{"patterns": [');
    const result = scanKnowledgeForLeaks({ directories: [dir] });
    expect(result.clean).toBe(false);
    expect(result.findings).toEqual([
      expect.objectContaining({ code: 'UNREADABLE_JSON', location: 'catalog.json' }),
    ]);
  });

  it('extracts MUI-style Button size tokens, Select Menu/Popover+native prop, and workspace package version', () => {
    const repoDir = createTempDir();
    mkdirSync(path.join(repoDir, 'packages', 'mui-material', 'src', 'Button'), { recursive: true });
    mkdirSync(path.join(repoDir, 'packages', 'mui-material', 'src', 'Select'), { recursive: true });
    mkdirSync(path.join(repoDir, 'packages', 'react', 'dialog'), { recursive: true });

    writeFileSync(
      path.join(repoDir, 'LICENSE'),
      'MIT License\n\nCopyright (c) 2026 Fixture\n\nPermission is hereby granted, free of charge, without restriction.',
    );
    writeFileSync(
      path.join(repoDir, 'package.json'),
      JSON.stringify({ name: 'primitives', private: true, version: '0.1.0', license: 'MIT' }),
    );
    writeFileSync(
      path.join(repoDir, 'packages', 'react', 'dialog', 'package.json'),
      JSON.stringify({ name: '@radix-ui/react-dialog', version: '1.3.2', license: 'MIT' }),
    );
    writeFileSync(
      path.join(repoDir, 'packages', 'mui-material', 'src', 'Button', 'Button.d.ts'),
      `export interface ButtonOwnProps { size?: OverridableStringUnion<'small' | 'medium' | 'large', {}>; variant?: 'text' | 'outlined' | 'contained'; }`,
    );
    writeFileSync(
      path.join(repoDir, 'packages', 'mui-material', 'src', 'Button', 'Button.js'),
      `export default function Button() { const variants = [{ props: { size: 'small' } }, { props: { size: 'medium' } }, { props: { size: 'large' } }]; return null; }`,
    );
    writeFileSync(
      path.join(repoDir, 'packages', 'mui-material', 'src', 'Select', 'Select.js'),
      `export default function Select({ native = false, MenuProps }) { return native ? '<select />' : '<SelectInput MenuProps={MenuProps} />'; }`,
    );
    writeFileSync(
      path.join(repoDir, 'packages', 'mui-material', 'src', 'Select', 'SelectInput.js'),
      `import Menu from '../Menu/Menu'; export default function SelectInput() { const k = ['ArrowUp', 'ArrowDown', 'Enter']; return <div role="combobox" aria-haspopup="listbox" aria-expanded="false" />; }`,
    );

    const target: OssRepoBenchmarkTarget = {
      sourceType: 'oss-git-repo',
      id: 'material-ui',
      slug: 'material-ui',
      name: 'MUI Fixture',
      kind: 'ui-library',
      category: 'component',
      repoUrl: 'https://github.com/mui/material-ui.git',
      summary: 'MUI fixture',
      visibility: 'public',
    };
    const license = inspectRepoLicense(target, repoDir);
    const analysis = analyzeOssRepository(target, repoDir, 'abcdef1234567890', license);

    expect(analysis.packageVersion).toBe('1.3.2');
    const button = analysis.components.find((c) => c.canonicalName === 'Button');
    expect(button?.sizeTokens).toEqual(['small', 'medium', 'large']);
    const report = buildCrossComparisonReport([analysis], { version: '1.0.0' });
    const buttonCell = report.comparisons
      .find((c) => c.component === 'Button')
      ?.libraries.find((l) => l.sourceId === 'material-ui');
    expect(buttonCell?.axes.sizeScale).toContain('small, medium, large');
    expect(buttonCell?.axes.sizeScale).not.toContain('Consumer-extensible sizing');

    const selectCell = report.comparisons
      .find((c) => c.component === 'Select')
      ?.libraries.find((l) => l.sourceId === 'material-ui');
    expect(selectCell?.axes.accessibility).toContain('Custom Menu/Popover listbox');
    expect(selectCell?.axes.accessibility).toContain('native');
    expect(selectCell?.axes.accessibility).not.toContain('Relies on native semantic HTML');
  });

  it('M15 regression: sanitizes dimension evidenceFiles for non-redistributable OSS targets so publishKnowledgeBundle succeeds cleanly', () => {
    const repoDir = createTempDir();
    const outRepoRoot = createTempDir();
    mkdirSync(path.join(repoDir, 'packages', 'ui', 'src', 'Button'), { recursive: true });
    writeFileSync(
      path.join(repoDir, 'LICENSE'),
      `MIT License

Copyright (c) 2026 Mixed UI

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`,
      'utf8',
    );
    writeFileSync(
      path.join(repoDir, 'package.json'),
      JSON.stringify({ name: 'mixed-ui', version: '1.0.0', license: 'MIT AND BUSL-1.1' }),
      'utf8',
    );
    writeFileSync(
      path.join(repoDir, 'packages', 'ui', 'src', 'Button', 'Button.tsx'),
      'export function Button(props: { size?: "sm" | "md" }) { return <button aria-label="go" />; }\n',
      'utf8',
    );

    const target: OssRepoBenchmarkTarget = {
      sourceType: 'oss-git-repo',
      id: 'mixed-busl-ui',
      slug: 'mixed-busl-ui',
      name: 'Mixed BUSL UI',
      kind: 'ui-library',
      category: 'component',
      repoUrl: 'https://github.com/example/mixed-busl-ui.git',
      summary: 'Mixed MIT + BUSL fixture',
      visibility: 'public',
    };

    const license = inspectRepoLicense(target, repoDir);
    expect(license.redistributionAllowed).toBe(false);

    const analysis = analyzeOssRepository(target, repoDir, 'deadbeef12345678', license);
    expect(analysis.redistributable).toBe(false);
    expect(analysis.components).toEqual([]);
    expect(Object.values(analysis.dimensions).every((d) => d.evidenceFiles.length === 0)).toBe(
      true,
    );

    const comparisons = buildCrossComparisonReport([analysis], { version: '1.0.0' });
    const published = publishKnowledgeBundle({
      repoRoot: outRepoRoot,
      version: '1.0.0',
      analyses: [analysis],
      comparisons,
      licenses: [license],
    });

    expect(published.leakScan.clean).toBe(true);
    expect(published.licenses).toHaveLength(1);
    expect(published.licenses[0]?.redistributionAllowed).toBe(false);
    expect(published.catalog.sources).toHaveLength(1);
    expect(published.catalog.sources[0]?.redistributable).toBe(false);
    expect(published.catalog.sources[0]?.componentsAnalyzed).toEqual([]);
  });
});
