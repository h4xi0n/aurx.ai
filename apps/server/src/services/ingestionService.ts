import { createHash, randomUUID } from 'node:crypto';
import { basename, extname } from 'node:path';
import type {
  DocumentParserAdapter,
  EmbeddingAdapter,
  VectorStoreAdapter,
} from '@aurx/core/adapters';
import { chunkDocument } from '@aurx/core/rag';
import {
  ALLOWED_UPLOAD_EXTENSIONS,
  MAX_UPLOAD_SIZE_BYTES,
  resolveAllowedRoles,
  type DocumentVisibility,
  type IngestedDocument,
  type SupportedExtension,
  type UserRole,
} from '@aurx/core/schema';
import { AppError } from '../middleware/errorHandler.js';

/** Payload accepted by {@link IngestionService.ingestDocument}. */
export interface IngestDocumentInput {
  filename: string;
  data: Uint8Array | string;
  documentId?: string;
  visibility?: DocumentVisibility;
  allowedRoles?: UserRole[];
}

function isAllowedExtension(ext: string): ext is SupportedExtension {
  return (ALLOWED_UPLOAD_EXTENSIONS as readonly string[]).includes(ext);
}

/** Parses, chunks, embeds, and persists uploaded or seeded documents into a {@link VectorStoreAdapter}. */
export class IngestionService {
  constructor(
    private readonly vectorStore: VectorStoreAdapter,
    private readonly parser: DocumentParserAdapter,
    private readonly embedding: EmbeddingAdapter
  ) {}

  /** Probes the active embedding adapter with a sentinel string to detect its vector dimension. */
  async probeEmbeddingDimension(): Promise<number | null> {
    const vectors = await this.embedding.embed(['aurx-dimension-probe']);
    const dim = vectors[0]?.length ?? 0;
    return dim > 0 ? dim : null;
  }

  async ingestDocument(input: IngestDocumentInput): Promise<IngestedDocument> {
    const safeFilename = basename(input.filename || '').trim();
    if (!safeFilename) {
      throw new AppError(400, 'INVALID_FILENAME', 'Document filename is required.');
    }

    const ext = extname(safeFilename).toLowerCase();
    if (!isAllowedExtension(ext)) {
      throw new AppError(
        400,
        'UNSUPPORTED_FILE_TYPE',
        `Unsupported file type "${ext || 'unknown'}". Allowed extensions: ${ALLOWED_UPLOAD_EXTENSIONS.join(', ')}.`
      );
    }

    const sizeBytes =
      typeof input.data === 'string'
        ? Buffer.byteLength(input.data, 'utf8')
        : input.data.byteLength;

    if (sizeBytes > MAX_UPLOAD_SIZE_BYTES) {
      throw new AppError(
        413,
        'FILE_TOO_LARGE',
        `File exceeds maximum allowed size of ${MAX_UPLOAD_SIZE_BYTES} bytes.`
      );
    }

    if (sizeBytes === 0) {
      throw new AppError(400, 'EMPTY_DOCUMENT', 'Uploaded document is empty.');
    }

    const extractedText = await this.parser.parse(safeFilename, input.data);
    if (extractedText.trim().length === 0) {
      throw new AppError(400, 'EMPTY_DOCUMENT', 'Document contains no extractable text.');
    }

    const documentId = input.documentId ?? `doc_${randomUUID()}`;
    const title = safeFilename.replace(/\.[^.]+$/, '');
    const now = Date.now();
    // Hash extracted text so seeders and sync checks can detect content changes idempotently.
    const contentHash = createHash('sha256').update(extractedText, 'utf8').digest('hex');
    const visibility: DocumentVisibility = input.visibility ?? 'public';
    const allowedRoles = resolveAllowedRoles(visibility, input.allowedRoles);

    const chunks = chunkDocument({
      documentId,
      title,
      content: extractedText,
      createdAt: now,
    });

    if (chunks.length === 0) {
      throw new AppError(400, 'EMPTY_DOCUMENT', 'Document produced zero indexable chunks.');
    }

    const embeddings = await this.embedding.embed(chunks.map((c) => c.content));
    const embeddedChunks = chunks.map((chunk, idx) => ({
      ...chunk,
      contentHash,
      embedding: embeddings[idx] ?? [],
      visibility,
      allowedRoles,
    }));

    const doc: IngestedDocument = {
      id: documentId,
      filename: safeFilename,
      ext,
      sizeBytes,
      chunkCount: embeddedChunks.length,
      status: 'indexed',
      contentHash,
      indexedAt: now,
      visibility,
      allowedRoles,
    };

    await this.vectorStore.upsertChunks(doc, embeddedChunks);
    return doc;
  }
}
