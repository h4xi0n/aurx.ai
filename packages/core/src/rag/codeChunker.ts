import type {
  DocumentChunk,
  DocumentVisibility,
  SymbolKind,
  UserRole,
} from '../schema/entities.js';
import type { KnowledgeEdgeType } from '../schema/platform.js';

export interface KnowledgeEdgeCandidate {
  fromSymbol?: string;
  edgeType: KnowledgeEdgeType;
  toTarget: string;
  confidence: number;
}

export interface ChunkCodeParams {
  documentId: string;
  title: string;
  filePath: string;
  content: string;
  maxChars?: number;
  createdAt?: number;
  visibility?: DocumentVisibility;
  allowedRoles?: UserRole[];
  organizationId?: string;
  projectId?: string;
  sourceId?: string;
  externalPath?: string;
  contentHash?: string;
  revision?: string;
  sourceProvider?: string;
  repoFullName?: string;
  branch?: string;
  commitSha?: string;
  externalUrl?: string;
}

export interface CodeChunkResult {
  chunks: DocumentChunk[];
  edges: KnowledgeEdgeCandidate[];
  language: string;
  imports: string[];
  exports: string[];
}

const EXTENSION_LANGUAGE_MAP: Record<string, string> = {
  '.ts': 'typescript',
  '.tsx': 'tsx',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.js': 'javascript',
  '.jsx': 'jsx',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.py': 'python',
  '.go': 'go',
  '.java': 'java',
  '.rs': 'rust',
  '.json': 'json',
  '.yaml': 'yaml',
  '.yml': 'yaml',
};

export function detectCodeLanguage(filePath: string): string {
  const lower = filePath.toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  if (dotIdx < 0) return 'text';
  return EXTENSION_LANGUAGE_MAP[lower.slice(dotIdx)] ?? 'text';
}

interface ParsedBlock {
  symbolName?: string;
  symbolKind: SymbolKind;
  startLine: number;
  endLine: number;
  lines: string[];
}

function extractImportsAndExports(lines: string[], language: string): {
  imports: string[];
  exports: string[];
} {
  const imports = new Set<string>();
  const exports = new Set<string>();

  for (const line of lines) {
    const trimmed = line.trim();
    if (language === 'typescript' || language === 'tsx' || language === 'javascript' || language === 'jsx') {
      const esImport = /^import\s+(?:type\s+)?(?:[^'"]*from\s+)?['"]([^'"]+)['"]/.exec(trimmed);
      if (esImport) imports.add(esImport[1]);
      const reqImport = /require\(\s*['"]([^'"]+)['"]\s*\)/.exec(trimmed);
      if (reqImport) imports.add(reqImport[1]);
      const esExport = /^export\s+(?:async\s+)?(?:function|class|interface|type|const|let|enum)\s+([A-Za-z_$][\w$]*)/.exec(trimmed);
      if (esExport) exports.add(esExport[1]);
    } else if (language === 'python') {
      const pyFrom = /^from\s+([A-Za-z0-9_.]+)\s+import\s+/.exec(trimmed);
      if (pyFrom) imports.add(pyFrom[1]);
      const pyImp = /^import\s+([A-Za-z0-9_.]+)/.exec(trimmed);
      if (pyImp) imports.add(pyImp[1]);
      const pyDef = /^(?:async\s+)?(?:def|class)\s+([A-Za-z_]\w*)/.exec(trimmed);
      if (pyDef && !pyDef[1].startsWith('_')) exports.add(pyDef[1]);
    } else if (language === 'go') {
      const goImp = /^\s*(?:[A-Za-z_]\w*\s+)?"([^"]+)"/.exec(line);
      if (goImp && trimmed.includes('"')) imports.add(goImp[1]);
      const goSym = /^(?:func\s+(?:\([^)]+\)\s+)?|type\s+)([A-Z]\w*)/.exec(trimmed);
      if (goSym) exports.add(goSym[1]);
    } else if (language === 'java') {
      const javaImp = /^import\s+(?:static\s+)?([A-Za-z0-9_.*]+);/.exec(trimmed);
      if (javaImp) imports.add(javaImp[1]);
      const javaSym = /^public\s+(?:abstract\s+|final\s+)?(?:class|interface|enum|record)\s+([A-Za-z_]\w*)/.exec(trimmed);
      if (javaSym) exports.add(javaSym[1]);
    } else if (language === 'rust') {
      const rsUse = /^(?:pub\s+)?use\s+([A-Za-z0-9_:{}*,\s]+);/.exec(trimmed);
      if (rsUse) imports.add(rsUse[1].trim());
      const rsPub = /^pub\s+(?:async\s+)?(?:fn|struct|enum|trait|type)\s+([A-Za-z_]\w*)/.exec(trimmed);
      if (rsPub) exports.add(rsPub[1]);
    }
  }

  return {
    imports: Array.from(imports),
    exports: Array.from(exports),
  };
}

function matchBoundary(line: string, language: string): { symbolName: string; symbolKind: SymbolKind } | null {
  if (language === 'typescript' || language === 'tsx' || language === 'javascript' || language === 'jsx') {
    const route = /^(?:export\s+)?(?:app|router|route)\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/.exec(line);
    if (route) return { symbolName: `${route[1].toUpperCase()} ${route[2]}`, symbolKind: 'route' };

    const cls = /^(?:export\s+(?:default\s+)?)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/.exec(line);
    if (cls) return { symbolName: cls[1], symbolKind: 'class' };

    const iface = /^(?:export\s+)?interface\s+([A-Za-z_$][\w$]*)/.exec(line);
    if (iface) return { symbolName: iface[1], symbolKind: 'interface' };

    const typeAlias = /^(?:export\s+)?type\s+([A-Za-z_$][\w$]*)\s*=/.exec(line);
    if (typeAlias) return { symbolName: typeAlias[1], symbolKind: 'type' };

    const fn = /^(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/.exec(line);
    if (fn) return { symbolName: fn[1], symbolKind: 'function' };

    const arrow = /^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]+)?=>/.exec(line);
    if (arrow) return { symbolName: arrow[1], symbolKind: 'function' };
  } else if (language === 'python') {
    const cls = /^class\s+([A-Za-z_]\w*)/.exec(line);
    if (cls) return { symbolName: cls[1], symbolKind: 'class' };

    const fn = /^(?:async\s+)?def\s+([A-Za-z_]\w*)/.exec(line);
    if (fn) return { symbolName: fn[1], symbolKind: 'function' };

    const route = /^@(?:app|router)\.(get|post|put|patch|delete|route)\(\s*['"]([^'"]+)['"]/.exec(line);
    if (route) return { symbolName: `${route[1].toUpperCase()} ${route[2]}`, symbolKind: 'route' };
  } else if (language === 'go') {
    const fn = /^func\s+(?:\([^)]+\)\s+)?([A-Za-z_]\w*)\s*\(/.exec(line);
    if (fn) return { symbolName: fn[1], symbolKind: 'function' };

    const st = /^type\s+([A-Za-z_]\w*)\s+(?:struct|interface)\b/.exec(line);
    if (st) return { symbolName: st[1], symbolKind: line.includes('interface') ? 'interface' : 'class' };
  } else if (language === 'java') {
    const cls = /^(?:public|private|protected)?\s*(?:abstract\s+|final\s+)?(?:class|interface|enum|record)\s+([A-Za-z_]\w*)/.exec(line);
    if (cls) {
      return {
        symbolName: cls[1],
        symbolKind: line.includes('interface') ? 'interface' : 'class',
      };
    }
  } else if (language === 'rust') {
    const fn = /^(?:pub(?:\([^)]+\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/.exec(line);
    if (fn) return { symbolName: fn[1], symbolKind: 'function' };

    const st = /^(?:pub(?:\([^)]+\))?\s+)?(?:struct|enum|trait|impl)\s+(?:<[^>]+>\s+)?([A-Za-z_]\w*)/.exec(line);
    if (st) return { symbolName: st[1], symbolKind: line.includes('trait') ? 'interface' : 'class' };
  }
  return null;
}

function splitOversizedClassBlock(block: ParsedBlock, language: string, maxChars: number): ParsedBlock[] {
  const fullText = block.lines.join('\n');
  if (fullText.length <= maxChars || block.symbolKind !== 'class') {
    return [block];
  }

  const headerLine = block.lines[0] ?? '';
  const methodPattern =
    language === 'python'
      ? /^\s{2,}(?:async\s+)?def\s+([A-Za-z_]\w*)/
      : language === 'java'
        ? /^\s{2,}(?:public|private|protected)\s+(?:static\s+)?[\w<>[\]]+\s+([A-Za-z_]\w*)\s*\(/
        : /^\s{2,}(?:(?:public|private|protected|static|async|override|readonly)\s+)*([A-Za-z_$][\w$]*)\s*\([^)]*\)/;

  const subBlocks: ParsedBlock[] = [];
  let currentLines: string[] = [];
  let currentMethodName: string | undefined;
  let currentStart = block.startLine;

  const flush = (endLine: number) => {
    if (currentLines.length === 0) return;
    const contentLines =
      subBlocks.length === 0 && !currentMethodName
        ? currentLines
        : [`// Class context: ${headerLine.trim()}`, ...currentLines];
    subBlocks.push({
      symbolName: currentMethodName ? `${block.symbolName}.${currentMethodName}` : block.symbolName,
      symbolKind: currentMethodName ? 'method' : 'class',
      startLine: currentStart,
      endLine,
      lines: contentLines,
    });
    currentLines = [];
  };

  for (let i = 0; i < block.lines.length; i++) {
    const line = block.lines[i];
    const lineNo = block.startLine + i;
    const m = methodPattern.exec(line);
    if (m && i > 0 && currentLines.join('\n').length > 120) {
      flush(lineNo - 1);
      currentStart = lineNo;
      currentMethodName = m[1];
    }
    currentLines.push(line);
  }
  flush(block.endLine);

  return subBlocks.length > 0 ? subBlocks : [block];
}

function splitByMaxCharsFallback(block: ParsedBlock, maxChars: number): ParsedBlock[] {
  const fullText = block.lines.join('\n');
  if (fullText.length <= maxChars) return [block];

  const out: ParsedBlock[] = [];
  let buf: string[] = [];
  let bufLen = 0;
  let partStart = block.startLine;

  for (let i = 0; i < block.lines.length; i++) {
    const line = block.lines[i];
    const lineNo = block.startLine + i;
    if (buf.length > 0 && bufLen + line.length + 1 > maxChars) {
      out.push({
        symbolName: block.symbolName,
        symbolKind: block.symbolKind,
        startLine: partStart,
        endLine: lineNo - 1,
        lines: buf,
      });
      buf = [];
      bufLen = 0;
      partStart = lineNo;
    }
    buf.push(line);
    bufLen += line.length + 1;
  }
  if (buf.length > 0) {
    out.push({
      symbolName: block.symbolName,
      symbolKind: block.symbolKind,
      startLine: partStart,
      endLine: block.endLine,
      lines: buf,
    });
  }
  return out;
}

/**
 * Splits source code files at logical symbol boundaries (functions, classes,
 * methods, interfaces, types, and routes) with 1-based line numbers, import/export
 * metadata, and lightweight KnowledgeEdge candidates.
 */
export function chunkCode(params: ChunkCodeParams): CodeChunkResult {
  const {
    documentId,
    title,
    filePath,
    content,
    maxChars = 1600,
    createdAt = Date.now(),
    visibility,
    allowedRoles,
    organizationId,
    projectId,
    sourceId,
    externalPath = filePath,
    contentHash,
    revision,
    sourceProvider,
    repoFullName,
    branch,
    commitSha,
    externalUrl,
  } = params;

  const language = detectCodeLanguage(filePath);
  const trimmed = content.replace(/\r\n/g, '\n');
  if (!trimmed.trim()) {
    return { chunks: [], edges: [], language, imports: [], exports: [] };
  }

  const lines = trimmed.split('\n');
  const { imports, exports } = extractImportsAndExports(lines, language);

  const rawBlocks: ParsedBlock[] = [];
  let currentLines: string[] = [];
  let currentSymbol: string | undefined;
  let currentKind: SymbolKind = language === 'json' || language === 'yaml' ? 'config' : 'doc';
  let currentStart = 1;

  const flushRaw = (endLine: number) => {
    let actualEnd = endLine;
    const trimmedLines = [...currentLines];
    while (trimmedLines.length > 0 && trimmedLines[trimmedLines.length - 1].trim() === '') {
      trimmedLines.pop();
      actualEnd--;
    }
    const joined = trimmedLines.join('\n').trim();
    if (joined.length > 0) {
      rawBlocks.push({
        symbolName: currentSymbol,
        symbolKind: currentKind,
        startLine: currentStart,
        endLine: Math.max(currentStart, actualEnd),
        lines: trimmedLines,
      });
    }
    currentLines = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;
    // Only split at top-level (zero leading indentation) or Python/Java/Rust declarations
    const isTopLevel = line.length > 0 && !/^\s/.test(line);
    const matched = isTopLevel ? matchBoundary(line, language) : null;

    if (matched) {
      flushRaw(lineNo - 1);
      currentStart = lineNo;
      currentSymbol = matched.symbolName;
      currentKind = matched.symbolKind;
    }
    currentLines.push(line);
  }
  flushRaw(lines.length);

  const expandedBlocks: ParsedBlock[] = [];
  for (const b of rawBlocks) {
    const classSplit = splitOversizedClassBlock(b, language, maxChars);
    for (const sb of classSplit) {
      expandedBlocks.push(...splitByMaxCharsFallback(sb, maxChars));
    }
  }

  const chunks: DocumentChunk[] = expandedBlocks.map((block, chunkIndex) => {
    const chunk: DocumentChunk = {
      id: `${documentId}#chunk-${chunkIndex}`,
      documentId,
      chunkIndex,
      title,
      location: block.symbolName
        ? `${filePath}:${block.startLine}-${block.endLine} (${block.symbolName})`
        : `${filePath}:${block.startLine}-${block.endLine}`,
      content: block.lines.join('\n').trim(),
      createdAt,
      language,
      symbolKind: block.symbolKind,
      startLine: block.startLine,
      endLine: block.endLine,
      status: 'active',
    };
    if (block.symbolName) chunk.symbolName = block.symbolName;
    if (imports.length > 0) chunk.imports = imports;
    if (exports.length > 0) chunk.exports = exports;
    if (visibility !== undefined) chunk.visibility = visibility;
    if (allowedRoles !== undefined) chunk.allowedRoles = [...allowedRoles];
    if (organizationId) chunk.organizationId = organizationId;
    if (projectId) chunk.projectId = projectId;
    if (sourceId) chunk.sourceId = sourceId;
    if (externalPath) chunk.externalPath = externalPath;
    if (contentHash) chunk.contentHash = contentHash;
    if (revision) chunk.revision = revision;
    if (sourceProvider) chunk.sourceProvider = sourceProvider;
    if (repoFullName) chunk.repoFullName = repoFullName;
    if (branch) chunk.branch = branch;
    if (commitSha) chunk.commitSha = commitSha;
    if (externalUrl) chunk.externalUrl = externalUrl;
    return chunk;
  });

  // Extract lightweight KnowledgeEdge candidates
  const edges: KnowledgeEdgeCandidate[] = [];
  for (const imp of imports) {
    edges.push({ edgeType: 'imports', toTarget: imp, confidence: 0.95 });
  }
  const seenSymbols = new Set<string>();
  for (const block of expandedBlocks) {
    if (block.symbolName && !seenSymbols.has(block.symbolName)) {
      seenSymbols.add(block.symbolName);
      edges.push({
        fromSymbol: block.symbolName,
        edgeType: block.symbolKind === 'route' ? 'calls_endpoint' : 'defines',
        toTarget: block.symbolName,
        confidence: 0.95,
      });
    }
  }
  const routeCalls = trimmed.match(/['"`](\/api\/[A-Za-z0-9_/:.-]+)['"`]/g) ?? [];
  const seenRoutes = new Set<string>();
  for (const raw of routeCalls) {
    const route = raw.slice(1, -1);
    if (!seenRoutes.has(route)) {
      seenRoutes.add(route);
      edges.push({ edgeType: 'calls_endpoint', toTarget: route, confidence: 0.85 });
    }
  }

  return { chunks, edges, language, imports, exports };
}
