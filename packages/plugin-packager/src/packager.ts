import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bundlePluginRuntimes, writeDeterministicPluginIcons } from './bundler.js';
import { scanZipArchiveForLeaks } from './leak-scanner.js';
import type {
  BuildReleaseOptions,
  BuildReleaseResult,
  BundledRuntimeArtifact,
  PackagedArchiveRecord,
  PluginTargetHost,
  ReleaseManifest,
  ZipInputEntry,
} from './types.js';
import { DETERMINISTIC_ZIP_TIMESTAMP_ISO, writeDeterministicZip } from './zip-builder.js';

const KNOWLEDGE_VERSION = '1.0.0';

function walkDirFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    if (name === '.DS_Store' || name === '__MACOSX' || name.startsWith('._')) continue;
    const full = path.join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...walkDirFiles(full));
    } else if (stat.isFile()) {
      results.push(full);
    }
  }
  return results;
}

function toPosixRelative(baseDir: string, absFile: string): string {
  return path.relative(baseDir, absFile).split(path.sep).join('/');
}

function collectPluginArchiveEntries(
  workspaceRoot: string,
  host: PluginTargetHost,
  version: string,
  bundledArtifacts: readonly BundledRuntimeArtifact[],
): ZipInputEntry[] {
  const entries: ZipInputEntry[] = [];
  const pluginSrcDir = path.join(workspaceRoot, 'plugins', host);

  if (!existsSync(pluginSrcDir)) {
    throw new Error(`Plugin source directory missing: ${pluginSrcDir}`);
  }

  // 1. All files from plugins/<host>/ (manifests, .mcp.json, skills/**, README.md, INSTALL_*.ko.md, icons)
  for (const absFile of walkDirFiles(pluginSrcDir)) {
    const rel = toPosixRelative(pluginSrcDir, absFile);
    entries.push({
      archivePath: rel,
      content: readFileSync(absFile),
    });
  }

  // 2. Self-contained bundled ESM runtime files
  for (const artifact of bundledArtifacts) {
    entries.push({
      archivePath: artifact.relativePath,
      content: artifact.content,
      executable:
        artifact.relativePath === 'runtime/mcp-server.mjs' ||
        artifact.relativePath === 'runtime/cli.mjs',
    });
  }

  // 3. Published versioned knowledge catalog (runtime/knowledge/v1.0.0/*)
  const knowledgeDir = path.join(workspaceRoot, 'knowledge', `v${KNOWLEDGE_VERSION}`);
  if (!existsSync(knowledgeDir)) {
    throw new Error(`Published knowledge directory missing: ${knowledgeDir}`);
  }
  for (const absFile of walkDirFiles(knowledgeDir)) {
    const rel = toPosixRelative(knowledgeDir, absFile);
    entries.push({
      archivePath: `runtime/knowledge/v${KNOWLEDGE_VERSION}/${rel}`,
      content: readFileSync(absFile),
    });
  }

  // 4. Root LICENSE and VERSION files
  const licensePath = path.join(workspaceRoot, 'LICENSE');
  if (!existsSync(licensePath)) {
    throw new Error(`Root LICENSE file missing: ${licensePath}`);
  }
  entries.push({
    archivePath: 'LICENSE',
    content: readFileSync(licensePath),
  });
  entries.push({
    archivePath: 'VERSION',
    content: Buffer.from(`${version}\n`, 'utf8'),
  });

  return entries;
}

export function renderReleaseInstallGuideKo(manifest: ReleaseManifest): string {
  const claude = manifest.archives.claude;
  const codex = manifest.archives.codex;
  return [
    `# Design System Studio v${manifest.version} 설치 및 운영 가이드`,
    '',
    `> 릴리스 일자: \`${manifest.releaseDate}\` · 번들 지식 버전: \`v${manifest.knowledgeVersion}\` · 외부 런타임 npm 의존성: \`0\``,
    '',
    '이 문서는 **Claude Code**와 **Codex** 환경에 Design System Studio 배포 아카이브(`.zip`)를 설치하고, MCP 서버·CLI·로컬 Studio 워크벤치를 안전하게 운영하는 방법을 안내합니다.',
    '',
    '---',
    '',
    '## 1. 배포 아카이브 및 무결성(SHA-256) 확인',
    '',
    '| 대상 호스트 | 아카이브 파일 | 크기 (bytes) | 포함 파일 수 | SHA-256 |',
    '| --- | --- | ---: | ---: | --- |',
    `| Claude Code | \`${claude.fileName}\` | ${claude.sizeBytes.toLocaleString('en-US')} | ${claude.fileCount} | \`${claude.sha256}\` |`,
    `| Codex | \`${codex.fileName}\` | ${codex.sizeBytes.toLocaleString('en-US')} | ${codex.fileCount} | \`${codex.sha256}\` |`,
    '',
    '압축 해제 전 체크섬을 검증하세요:',
    '',
    '```bash',
    'shasum -a 256 -c CHECKSUMS.sha256',
    '```',
    '',
    '### 사전 요구사항',
    '- **Node.js 20 이상** (`node -v`로 확인)',
    '- Claude Code CLI 또는 Codex CLI 최신 버전',
    '- 별도의 `npm install`이나 빌드 단계는 필요하지 않습니다(`runtime/mcp-server.mjs`, `runtime/cli.mjs`, `runtime/studio-server.mjs`, `runtime/knowledge/v1.0.0/*` 포함).',
    '- **(선택) `npm publish` 실행 시**: Opt-in `npm publish`의 TypeScript 검증(`tsc`)을 사용하려면 호스트/워크스페이스 툴체인에 `typescript`가 설치되어 있어야 합니다(의존성 0 독립 플러그인 아카이브 단독 실행 시 `tsc`를 해석할 수 없으면 fail-closed로 배포가 차단됩니다).',
    '',
    '---',
    '',
    '## 2. Claude Code 설치 방법',
    '',
    '### 압축 해제 및 검증',
    '```bash',
    `unzip ${claude.fileName} -d ./design-system-studio-claude`,
    'claude plugin validate --strict --json ./design-system-studio-claude',
    '```',
    '',
    '### 방법 A: `--plugin-dir`로 즉시 로드 (프로젝트 단위 실행 권장)',
    '```bash',
    'claude --plugin-dir ./design-system-studio-claude',
    '```',
    '',
    '### 방법 B: 로컬 마켓플레이스로 영구 설치',
    '```bash',
    'claude plugin marketplace add ./design-system-studio-claude',
    'claude plugin install design-system-studio@design-system-studio-local',
    '```',
    '',
    '---',
    '',
    '## 3. Codex 설치 방법',
    '',
    '### 압축 해제 및 로컬 마켓플레이스 등록',
    '```bash',
    `unzip ${codex.fileName} -d ./design-system-studio-codex`,
    'codex plugin marketplace add ./design-system-studio-codex',
    'codex plugin list',
    'codex plugin add design-system-studio@design-system-studio-local',
    '```',
    '',
    '### Codex MCP 필수 환경 변수 (`DSS_WORKSPACE`)',
    'Codex가 플러그인 루트에서 `.mcp.json`을 실행할 때 `DSS_WORKSPACE`는 **필수(Required)** 입니다. 미설정 시 플러그인 디렉터리 보호를 위해 임시 격리 샌드박스로 폴백되며 프로젝트 경로 접근이 거부됩니다.',
    '```json',
    '{',
    '  "mcpServers": {',
    '    "design-system-studio": {',
    '      "command": "node",',
    '      "args": ["./runtime/mcp-server.mjs"],',
    '      "env": {',
    '        "DSS_WORKSPACE": "/abs/path/to/your-project"',
    '      }',
    '    }',
    '  }',
    '}',
    '```',
    '',
    '### 비대화형 Codex CLI (`codex exec`) 자동화 참고',
    '비대화형 `codex exec`에서는 대화형 승인 프롬프트가 없으므로 MCP 도구 호출을 허용하려면 `--sandbox workspace-write`를 유지한 채 `--approve-for-me`를 함께 지정하세요(샌드박스는 절대 해제하지 마세요):',
    '```bash',
    'codex exec --sandbox workspace-write --approve-for-me "디자인 시스템을 생성해줘"',
    '```',
    '',
    '---',
    '',
    '## 4. MCP · CLI · 로컬 Studio 워크벤치 사용',
    '',
    'Claude와 Codex 모두 동일한 공용 MCP 서버(`runtime/mcp-server.mjs`), CLI(`runtime/cli.mjs`), 로컬 Studio(`runtime/studio-server.mjs`)를 사용합니다.',
    '',
    '### 로컬 Studio 실행 및 운영자 시크릿 (`DSS_STUDIO_OPERATOR_SECRET`)',
    '- **대화형 MCP 도구**: 에이전트에게 "로컬 Studio 워크벤치를 열어줘"라고 요청하면 `dss_studio_start`가 `http://127.0.0.1:<port>`를 반환합니다 (보안상 `operatorSecret` 값은 MCP 응답·HTML·`/api/state`에 절대 노출되지 않습니다).',
    '- **CLI 직접 실행 (고권한 승인·배포 게이트용 Out-of-Band 시크릿 지정)**:',
    '```bash',
    'DSS_STUDIO_OPERATOR_SECRET="replace-with-your-local-secret" \\',
    'node ./design-system-studio-codex/runtime/cli.mjs studio --port 4173 --workspace .',
    '```',
    '- 승인 토큰 발급(`/api/approvals/issue-token`), npm 배포 토큰 발급·실행(`/api/npm/issue-publish-token`, `/api/npm/publish`), Scope B 외부 Opt-In(`/api/self-improvement/external-opt-in`) 호출 시 `DSS_STUDIO_OPERATOR_SECRET` 값을 `X-DSS-Operator-Secret` 헤더로 전달해야 합니다.',
    '',
    '### 주요 CLI 명령 예시',
    '```bash',
    '# 3가지 디자인 방향 프로토타입 제안',
    'node ./design-system-studio-codex/runtime/cli.mjs directions --prompt "일본 20대 여성 대상 뷰티 커머스" --locale ja-JP',
    '',
    '# 전체 디자인 시스템 번들 생성 (토큰, React TSX, 문서 사이트, Figma 자산, 예제)',
    'node ./design-system-studio-codex/runtime/cli.mjs generate --prompt "B2B SaaS 대시보드" --scale adaptive --out-dir ./design-system',
    '',
    '# 기존 프로젝트 위반 감사 및 Graph SSOT 일관성 검증',
    'node ./design-system-studio-codex/runtime/cli.mjs audit --project-dir ./src --spec ./design-system/spec/design-system.spec.json',
    'node ./design-system-studio-codex/runtime/cli.mjs graph consistency',
    '```',
    '',
    '---',
    '',
    '## 5. 제거 방법',
    '',
    '> 제거하기 전에 `.dss/generated/`를 확인하세요. 출력 폴더를 따로 지정하지 않았다면 만든 디자인 시스템이 여기에 있습니다. `.dss`를 지우면 함께 지워집니다.',
    '',
    '**Claude Code**',
    '```bash',
    'claude plugin uninstall design-system-studio@design-system-studio-local',
    'claude plugin marketplace remove design-system-studio-local',
    'rm -rf ~/.claude/plugins/cache/design-system-studio-local',
    '```',
    '',
    '**Codex**',
    '```bash',
    'codex plugin remove design-system-studio@design-system-studio-local',
    'codex plugin marketplace remove design-system-studio-local',
    'rm -rf ~/.codex/plugins/cache/design-system-studio-local',
    '```',
    '',
    '그다음 압축을 푼 폴더를 지우세요. 데이터까지 지우려면 각 프로젝트의 `.dss` 폴더를 지우세요. 확인 방법과 문제 해결은 [제거 안내](https://jonsoku-dev.github.io/design-system-studio/ko/getting-started/uninstall)에 있습니다.',
    '',
    '---',
    '',
    '## 6. Figma Flow Opt-In 권한 및 개인정보 경계',
    '',
    '1. **Figma Flow 기본 전면 차단(Deny-All)**: `readEnabled`, `writeEnabled`, `liveSyncEnabled`는 모두 기본 `false`입니다. 허용된 `fileKey`와 명시적 권한 승인이 없으면 어떠한 읽기·쓰기·실시간 동기화도 실행되지 않으며 `PermissionDeniedError`를 반환합니다.',
    '2. **비공개 자료 및 취향 격리**: 개인(`personal`), 조직(`organization`), 프로젝트(`project`) 취향과 사내 비공개(`private`) 벤치마크는 물리적으로 분리되며 공용 배포 아카이브에 포함되지 않습니다.',
    '3. **라이선스 경계 준수(Q44)**: Toss TDS, LINE Design System 등 재배포 불가 대상은 `runtime/knowledge/v1.0.0/licenses.json`에 참조 메타데이터(`redistributionAllowed: false`)만 기록하며, 원본 코드·토큰·아이콘·이미지는 일절 포함하지 않습니다.',
    '4. **자가개선 거버넌스(Q61–Q67)**: 외부 프로젝트 디자인 시스템 자가개선(Scope B)은 해당 프로젝트에서 명시적 Opt-In을 켜기 전까지 실행되지 않으며, 주요 변경·배포·권한 규칙 변경은 반드시 사용자의 Q62 승인 보고서 결정을 거칩니다.',
    '',
  ].join('\n');
}

function buildBothHostsOnce(
  workspaceRoot: string,
  version: string,
  targetDir: string,
  bundledArtifacts: readonly BundledRuntimeArtifact[],
): Record<
  PluginTargetHost,
  { zipPath: string; sha256: string; sizeBytes: number; fileCount: number; entries: string[] }
> {
  const hosts: PluginTargetHost[] = ['claude', 'codex'];
  const out = {} as Record<
    PluginTargetHost,
    { zipPath: string; sha256: string; sizeBytes: number; fileCount: number; entries: string[] }
  >;

  for (const host of hosts) {
    const entries = collectPluginArchiveEntries(workspaceRoot, host, version, bundledArtifacts);
    const fileName = `design-system-studio-${host}-v${version}.zip`;
    const zipPath = path.join(targetDir, fileName);
    const built = writeDeterministicZip(entries, zipPath);
    out[host] = {
      zipPath: built.archivePath,
      sha256: built.sha256,
      sizeBytes: built.sizeBytes,
      fileCount: built.fileCount,
      entries: built.entries,
    };
  }

  return out;
}

/**
 * Builds reproducible Claude & Codex plugin distribution archives, verifies
 * dual-build byte-identical SHA-256 reproducibility and zero archive leaks,
 * and emits CHECKSUMS.sha256, RELEASE_MANIFEST.json, and INSTALL_GUIDE.ko.md.
 */
export async function buildReleaseArtifacts(
  options: BuildReleaseOptions,
): Promise<BuildReleaseResult> {
  const workspaceRoot = path.resolve(options.workspaceRoot);
  const version = options.version;
  const outputDir = path.resolve(
    options.outputDir ?? path.join(workspaceRoot, 'dist', 'releases', `v${version}`),
  );
  const docsReleaseDir = options.docsReleaseDir ? path.resolve(options.docsReleaseDir) : undefined;
  const verifyReproducibility = options.verifyReproducibility ?? true;

  if (options.syncPluginIcons ?? true) {
    writeDeterministicPluginIcons(workspaceRoot);
  }

  mkdirSync(outputDir, { recursive: true });

  // Pass 1: Bundle runtimes and build final archives into outputDir
  const bundlePass1 = await bundlePluginRuntimes({ workspaceRoot });
  const pass1 = buildBothHostsOnce(workspaceRoot, version, outputDir, bundlePass1.artifacts);

  // Pass 2 (Reproducibility Proof): Re-bundle & rebuild in isolated temp directory and verify identical SHA-256
  const reproducibilityMatch: Record<PluginTargetHost, boolean> = {
    claude: true,
    codex: true,
  };

  if (verifyReproducibility) {
    const tempDir = mkdtempSync(path.join(os.tmpdir(), 'dss-repro-check-'));
    try {
      const bundlePass2 = await bundlePluginRuntimes({ workspaceRoot });
      const pass2 = buildBothHostsOnce(workspaceRoot, version, tempDir, bundlePass2.artifacts);

      for (const host of ['claude', 'codex'] as const) {
        const match = pass1[host].sha256 === pass2[host].sha256;
        reproducibilityMatch[host] = match;
        if (!match) {
          throw new Error(
            `Reproducibility check failed for ${host}: pass1=${pass1[host].sha256} vs pass2=${pass2[host].sha256}`,
          );
        }
      }
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  }

  // Leak scan both final archives directly from their .zip bytes
  const archives = {} as Record<PluginTargetHost, PackagedArchiveRecord>;
  const checksumLines: string[] = [];

  for (const host of ['claude', 'codex'] as const) {
    const built = pass1[host];
    const fileName = `design-system-studio-${host}-v${version}.zip`;
    const sha256FileName = `${fileName}.sha256`;
    const leakScan = scanZipArchiveForLeaks(built.zipPath, fileName);

    if (!leakScan.passed) {
      const summary = leakScan.violations
        .map((v) => `[${v.ruleId}] ${v.archivePath}: ${v.detail}`)
        .join('\n  - ');
      throw new Error(`Archive leak scan failed for ${fileName}:\n  - ${summary}`);
    }

    const shaLine = `${built.sha256}  ${fileName}\n`;
    writeFileSync(path.join(outputDir, sha256FileName), shaLine, 'utf8');
    checksumLines.push(`${built.sha256}  ${fileName}`);

    archives[host] = {
      host,
      fileName,
      relativePath: `dist/releases/v${version}/${fileName}`,
      sha256FileName,
      sha256: built.sha256,
      sizeBytes: built.sizeBytes,
      fileCount: built.fileCount,
      entries: built.entries,
      leakScan,
      reproducibleMatch: reproducibilityMatch[host],
    };
  }

  const checksumsText = `${checksumLines.join('\n')}\n`;
  writeFileSync(path.join(outputDir, 'CHECKSUMS.sha256'), checksumsText, 'utf8');

  const manifest: ReleaseManifest = {
    schemaVersion: '1.0.0',
    name: 'design-system-studio',
    version,
    releaseDate: DETERMINISTIC_ZIP_TIMESTAMP_ISO.slice(0, 10),
    knowledgeVersion: KNOWLEDGE_VERSION,
    buildConfig: {
      nodeTarget: 'node20',
      format: 'esm',
      deterministicTimestamp: DETERMINISTIC_ZIP_TIMESTAMP_ISO,
      normalizedUnixPermissions: {
        regular: '0644',
        executable: '0755',
      },
      esbuildVersion: bundlePass1.esbuildVersion,
      externalRuntimeDependencies: 0,
    },
    reproducibility: {
      dualBuildVerified: verifyReproducibility,
      allArchivesByteIdentical: reproducibilityMatch.claude && reproducibilityMatch.codex,
      buildsCompared: 2,
    },
    leakScan: {
      allPassed: archives.claude.leakScan.passed && archives.codex.leakScan.passed,
      totalViolations:
        archives.claude.leakScan.violations.length + archives.codex.leakScan.violations.length,
      archivesChecked: 2,
    },
    archives,
  };

  const manifestJson = `${JSON.stringify(manifest, null, 2)}\n`;
  writeFileSync(path.join(outputDir, 'RELEASE_MANIFEST.json'), manifestJson, 'utf8');

  const installGuideMarkdown = renderReleaseInstallGuideKo(manifest);
  writeFileSync(path.join(outputDir, 'INSTALL_GUIDE.ko.md'), installGuideMarkdown, 'utf8');

  if (docsReleaseDir) {
    mkdirSync(docsReleaseDir, { recursive: true });
    writeFileSync(path.join(docsReleaseDir, 'CHECKSUMS.sha256'), checksumsText, 'utf8');
    writeFileSync(path.join(docsReleaseDir, 'RELEASE_MANIFEST.json'), manifestJson, 'utf8');
    writeFileSync(path.join(docsReleaseDir, 'INSTALL_GUIDE.ko.md'), installGuideMarkdown, 'utf8');
  }

  return {
    outputDir,
    docsReleaseDir,
    manifest,
    checksumsText,
    installGuideMarkdown,
  };
}
