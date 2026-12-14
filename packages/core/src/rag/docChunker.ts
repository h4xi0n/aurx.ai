import type {
  DocumentChunk,
  DocumentVisibility,
  UserRole,
} from '../schema/entities.js';
import type { KnowledgeEdgeCandidate } from './codeChunker.js';

export interface DocFrontmatter {
  title?: string;
  status?: string;
  date?: string;
  authors?: string[];
  supersedes?: string;
}

export interface ChunkDocParams {
  documentId: string;
  title: string;
  content: string;
  filePath?: string;
  maxChars?: number;
  overlapChars?: number;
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

export interface DocChunkResult {
  chunks: DocumentChunk[];
  frontmatter: DocFrontmatter;
  edges: KnowledgeEdgeCandidate[];
}

const HEADING_REGEX = /^(#{1,6})\s+(.+?)\s*$/;
const FENCE_REGEX = /^(`{3,}|~{3,})/;

export function parseDocFrontmatter(content: string): {
  frontmatter: DocFrontmatter;
  body: string;
  bodyStartLine: number;
} {
  const normalized = content.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    return { frontmatter: {}, body: normalized, bodyStartLine: 1 };
  }
  const endIdx = normalized.indexOf('\n---', 4);
  if (endIdx < 0) {
    return { frontmatter: {}, body: normalized, bodyStartLine: 1 };
  }

  const rawYaml = normalized.slice(4, endIdx);
  const body = normalized.slice(endIdx + 4).replace(/^\n/, '');
  const frontmatterLines = normalized.slice(0, endIdx + 4).split('\n').length;
  const fm: DocFrontmatter = {};

  for (const line of rawYaml.split('\n')) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.+)$/.exec(line.trim());
    if (!kv) continue;
    const key = kv[1].toLowerCase();
    const val = kv[2].replace(/^['"]|['"]$/g, '').trim();
    if (key === 'title') fm.title = val;
    else if (key === 'status') fm.status = val;
    else if (key === 'date') fm.date = val;
    else if (key === 'supersedes') fm.supersedes = val;
    else if (key === 'authors') {
      fm.authors = val
        .replace(/^\[|\]$/g, '')
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean);
    }
  }

  return { frontmatter: fm, body, bodyStartLine: frontmatterLines + 1 };
}

interface DocBlock {
  location: string;
  text: string;
  startLine: number;
  endLine: number;
  atomic: boolean;
}

function extractSectionsAndBlocks(body: string, baseLine: number): DocBlock[] {
  const lines = body.split('\n');
  const headingStack: Array<{ level: number; text: string }> = [];
  const blocks: DocBlock[] = [];
  let currentLocation = '';
  let proseBuf: string[] = [];
  let proseStart = baseLine;

  const flushProse = (endLine: number) => {
    const text = proseBuf.join('\n').trim();
    if (text.length > 0) {
      blocks.push({
        location: currentLocation,
        text,
        startLine: proseStart,
        endLine,
        atomic: false,
      });
    }
    proseBuf = [];
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const lineNo = baseLine + i;

    // 1. Fenced code block (atomic — never split mid-fence)
    const fenceMatch = FENCE_REGEX.exec(line.trim());
    if (fenceMatch) {
      flushProse(lineNo - 1);
      const fenceChar = fenceMatch[1][0];
      const fenceLen = fenceMatch[1].length;
      const codeLines = [line];
      const start = lineNo;
      i++;
      while (i < lines.length) {
        codeLines.push(lines[i]);
        const closeMatch = FENCE_REGEX.exec(lines[i].trim());
        if (closeMatch && closeMatch[1][0] === fenceChar && closeMatch[1].length >= fenceLen) {
          i++;
          break;
        }
        i++;
      }
      blocks.push({
        location: currentLocation,
        text: codeLines.join('\n'),
        startLine: start,
        endLine: baseLine + i - 1,
        atomic: true,
      });
      proseStart = baseLine + i;
      continue;
    }

    // 2. Markdown table (atomic — never split mid-table)
    if (line.trim().startsWith('|') && i + 1 < lines.length && /^\s*\|[\s:-]+\|/.test(lines[i + 1])) {
      flushProse(lineNo - 1);
      const tableLines = [line];
      const start = lineNo;
      i++;
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        tableLines.push(lines[i]);
        i++;
      }
      blocks.push({
        location: currentLocation,
        text: tableLines.join('\n'),
        startLine: start,
        endLine: baseLine + i - 1,
        atomic: true,
      });
      proseStart = baseLine + i;
      continue;
    }

    // 3. Heading
    const headingMatch = HEADING_REGEX.exec(line);
    if (headingMatch) {
      flushProse(lineNo - 1);
      const level = headingMatch[1].length;
      const headingText = headingMatch[2].trim();
      while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= level) {
        headingStack.pop();
      }
      headingStack.push({ level, text: headingText });
      currentLocation = headingStack.map((h) => h.text).join(' > ');
      proseStart = lineNo;
      proseBuf.push(line);
      i++;
      continue;
    }

    if (proseBuf.length === 0) proseStart = lineNo;
    proseBuf.push(line);
    i++;
  }

  flushProse(baseLine + lines.length - 1);
  return blocks;
}

function splitProseText(text: string, maxChars: number, overlapChars: number): string[] {
  if (text.length <= maxChars) return [text];
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    const hardEnd = Math.min(text.length, start + maxChars);
    let end = hardEnd;
    if (hardEnd < text.length) {
      const para = text.lastIndexOf('\n\n', hardEnd);
      if (para > start + Math.floor(maxChars * 0.4)) {
        end = para;
      } else {
        let pos = hardEnd;
        while (pos > start && !/\s/.test(text[pos])) pos--;
        if (pos > start) end = pos;
      }
    }
    const piece = text.slice(start, end).trim();
    if (piece) chunks.push(piece);
    if (end >= text.length) break;
    const nextStart = Math.max(start + 1, end - overlapChars);
    start = nextStart;
  }
  return chunks;
}

/**
 * Engineering-aware documentation chunker: preserves Markdown heading hierarchy,
 * keeps fenced code blocks and Markdown tables intact, and extracts ADR/spec
 * frontmatter and relational edge candidates.
 */
export function chunkEngineeringDoc(params: ChunkDocParams): DocChunkResult {
  const {
    documentId,
    title,
    content,
    filePath,
    maxChars = 900,
    overlapChars = 80,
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

  if (!content.trim()) {
    return { chunks: [], frontmatter: {}, edges: [] };
  }

  const { frontmatter, body, bodyStartLine } = parseDocFrontmatter(content);
  const blocks = extractSectionsAndBlocks(body, bodyStartLine);
  const chunks: DocumentChunk[] = [];
  let chunkIndex = 0;

  for (const block of blocks) {
    const pieces = block.atomic ? [block.text] : splitProseText(block.text, maxChars, overlapChars);
    for (const piece of pieces) {
      const fmPrefix =
        chunkIndex === 0 && frontmatter.status
          ? `[Status: ${frontmatter.status}${frontmatter.date ? ` | Date: ${frontmatter.date}` : ''}]\n`
          : '';
      const chunk: DocumentChunk = {
        id: `${documentId}#chunk-${chunkIndex}`,
        documentId,
        chunkIndex,
        title: frontmatter.title ?? title,
        location: block.location || (filePath ? `${filePath}:${block.startLine}-${block.endLine}` : `chunk ${chunkIndex}`),
        content: `${fmPrefix}${piece}`,
        createdAt,
        symbolKind: 'doc',
        startLine: block.startLine,
        endLine: block.endLine,
        status: 'active',
      };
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
      chunks.push(chunk);
      chunkIndex++;
    }
  }

  const edges: KnowledgeEdgeCandidate[] = [];
  if (frontmatter.supersedes) {
    edges.push({
      edgeType: 'supersedes',
      toTarget: frontmatter.supersedes,
      confidence: 0.95,
    });
  }
  const refMatches = body.match(/\bADR-\d+\b/gi) ?? [];
  for (const ref of new Set(refMatches)) {
    edges.push({ edgeType: 'references', toTarget: ref.toUpperCase(), confidence: 0.85 });
  }
  const routeMatches = body.match(/\/api\/v\d+\/[A-Za-z0-9_/:.-]+/g) ?? [];
  for (const rawRoute of routeMatches) {
    const route = rawRoute.replace(/[.,;:!?]+$/, '');
    if (route) {
      edges.push({ edgeType: 'documents', toTarget: route, confidence: 0.9 });
    }
  }

  return { chunks, frontmatter, edges };
}
