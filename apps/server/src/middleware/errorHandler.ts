import type { ErrorHandler } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { ZodError } from 'zod';
import { redactSecrets } from '@aurx/core/security';

export class AppError extends Error {
  readonly status: ContentfulStatusCode;
  readonly code: string;
  readonly retryable: boolean;

  constructor(
    status: ContentfulStatusCode,
    code: string,
    message: string,
    retryable = false
  ) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

export const errorHandler: ErrorHandler = (err, c) => {
  if (err instanceof AppError) {
    return c.json(
      {
        code: err.code,
        message: redactSecrets(err.message),
      },
      err.status
    );
  }

  if (err instanceof ZodError) {
    const summary = err.issues
      .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
      .join('; ');
    return c.json(
      {
        code: 'VALIDATION_ERROR',
        message: redactSecrets(summary || 'Invalid request payload.'),
      },
      400
    );
  }

  const safeMessage = err instanceof Error ? redactSecrets(err.message) : 'Unknown error';
  console.error(`[aurx-server] Unhandled error: ${safeMessage}`);

  return c.json(
    {
      code: 'INTERNAL_ERROR',
      message: 'An internal server error occurred.',
    },
    500
  );
};
