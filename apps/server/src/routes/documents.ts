import { Hono } from 'hono';
import { z } from 'zod';
import type { VectorStoreAdapter } from '@aurx/core/adapters';
import {
  DocumentVisibilitySchema,
  resolveAllowedRoles,
  UserRoleSchema,
  type DocumentVisibility,
  type UserRole,
} from '@aurx/core/schema';
import { getAuthContext, type AuthContext } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import type { IngestionService } from '../services/ingestionService.js';

const JsonDocumentUploadSchema = z.object({
  filename: z.string().min(1),
  content: z.string(),
  visibility: DocumentVisibilitySchema.optional(),
  allowedRoles: z.array(UserRoleSchema).optional(),
});

function parseMultipartAllowedRoles(raw: unknown): UserRole[] | undefined {
  if (typeof raw !== 'string' || !raw.trim()) {
    return undefined;
  }
  const trimmed = raw.trim();
  let candidate: unknown;
  if (trimmed.startsWith('[')) {
    try {
      candidate = JSON.parse(trimmed);
    } catch {
      throw new AppError(400, 'INVALID_ALLOWED_ROLES', 'allowedRoles must be valid JSON array.');
    }
  } else {
    candidate = trimmed.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return z.array(UserRoleSchema).parse(candidate);
}

function assertUploadAuthorized(
  auth: AuthContext,
  visibility: DocumentVisibility,
  effectiveRoles: UserRole[]
): void {
  const isPrivileged = auth.roles.includes('staff') || auth.roles.includes('admin');
  if (auth.authConfigured && (!auth.authenticated || !isPrivileged)) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Staff or admin authentication is required to upload documents.'
    );
  }
  if (!isPrivileged && (visibility !== 'public' || !effectiveRoles.includes('patient'))) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Patient role cannot upload internal or restricted documents.'
    );
  }
  if (visibility === 'restricted' && !auth.roles.includes('admin')) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Admin authentication is required to upload restricted documents.'
    );
  }
}

export function createDocumentRoutes(options: {
  vectorStore: VectorStoreAdapter;
  ingestionService: IngestionService;
}): Hono {
  const router = new Hono();
  const { vectorStore, ingestionService } = options;

  router.get('/documents', async (c) => {
    const auth = getAuthContext(c);
    const allDocs = await vectorStore.listDocuments();
    const documents = allDocs.filter((doc) => {
      const effectiveRoles = resolveAllowedRoles(doc.visibility, doc.allowedRoles);
      return auth.roles.some((role) => effectiveRoles.includes(role));
    });
    return c.json({ documents }, 200);
  });

  router.post('/documents', async (c) => {
    const auth = getAuthContext(c);
    const contentType = c.req.header('content-type') ?? '';

    if (contentType.includes('multipart/form-data')) {
      const body = await c.req.parseBody();
      const file = body['file'];
      if (!file || typeof file === 'string') {
        throw new AppError(400, 'MISSING_FILE', 'Multipart form field "file" is required.');
      }

      const rawVisibility = body['visibility'];
      const visibility =
        typeof rawVisibility === 'string' && rawVisibility.trim()
          ? DocumentVisibilitySchema.parse(rawVisibility.trim())
          : 'public';
      const allowedRoles = parseMultipartAllowedRoles(body['allowedRoles']);
      const effectiveRoles = resolveAllowedRoles(visibility, allowedRoles);

      assertUploadAuthorized(auth, visibility, effectiveRoles);

      const arrayBuffer = await file.arrayBuffer();
      const document = await ingestionService.ingestDocument({
        filename: file.name || 'upload.txt',
        data: new Uint8Array(arrayBuffer),
        visibility,
        allowedRoles: effectiveRoles,
      });
      return c.json({ document }, 201);
    }

    let rawJson: unknown;
    try {
      rawJson = await c.req.json();
    } catch {
      throw new AppError(400, 'INVALID_JSON', 'Request body must be valid JSON or multipart/form-data.');
    }

    const parsed = JsonDocumentUploadSchema.parse(rawJson);
    const visibility: DocumentVisibility = parsed.visibility ?? 'public';
    const effectiveRoles = resolveAllowedRoles(visibility, parsed.allowedRoles);

    assertUploadAuthorized(auth, visibility, effectiveRoles);

    const document = await ingestionService.ingestDocument({
      filename: parsed.filename,
      data: parsed.content,
      visibility,
      allowedRoles: effectiveRoles,
    });
    return c.json({ document }, 201);
  });

  router.delete('/documents/:id', async (c) => {
    const auth = getAuthContext(c);
    const isPrivileged = auth.roles.includes('staff') || auth.roles.includes('admin');
    if (auth.authConfigured && (!auth.authenticated || !isPrivileged)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Staff or admin authentication is required to delete documents.'
      );
    }

    const id = c.req.param('id');
    const allDocs = await vectorStore.listDocuments();
    const existing = allDocs.find((doc) => doc.id === id);

    if (existing) {
      const docVisibility = existing.visibility ?? 'public';
      const docRoles = resolveAllowedRoles(existing.visibility, existing.allowedRoles);
      if (!isPrivileged && (docVisibility !== 'public' || !docRoles.includes('patient'))) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Patient role cannot delete non-public documents.'
        );
      }
      if (docVisibility === 'restricted' && !auth.roles.includes('admin')) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Admin authentication is required to delete restricted documents.'
        );
      }
    }

    const deleted = await vectorStore.deleteDocument(id);
    if (!deleted) {
      throw new AppError(404, 'NOT_FOUND', `Document "${id}" was not found.`);
    }
    return c.json({ deleted: true }, 200);
  });

  return router;
}
