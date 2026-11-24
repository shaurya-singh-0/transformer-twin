import { z } from 'zod';

export const ERROR_CODES = [
  'validation_error',
  'not_found',
  'conflict',
  'unavailable_parameter',
  'upstream_unavailable',
  'internal_error',
] as const;
export const ErrorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

/** Body of every non-2xx API response. */
export const ApiErrorSchema = z.object({
  error: z.object({
    code: ErrorCodeSchema,
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

/** HTTP status for each error code. */
export const ERROR_HTTP_STATUS: Record<ErrorCode, number> = {
  validation_error: 400,
  not_found: 404,
  conflict: 409,
  unavailable_parameter: 422,
  upstream_unavailable: 502,
  internal_error: 500,
};

/** Base class for errors that are safe to show to API clients. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details: unknown;

  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.status = ERROR_HTTP_STATUS[code];
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: unknown) {
    super('validation_error', message, details);
  }
}

export class NotFoundError extends AppError {
  constructor(message: string, details?: unknown) {
    super('not_found', message, details);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, details?: unknown) {
    super('conflict', message, details);
  }
}

/** A parameter the model needs is blank in the spec (build plan section 6). */
export class UnavailableParameterError extends AppError {
  constructor(message: string, details?: unknown) {
    super('unavailable_parameter', message, details);
  }
}

export class UpstreamUnavailableError extends AppError {
  constructor(message: string, details?: unknown) {
    super('upstream_unavailable', message, details);
  }
}

/** Converts a zod failure into a `ValidationError` with a compact issue list. */
export function fromZodError(err: z.ZodError, message = 'Invalid request'): ValidationError {
  return new ValidationError(message, {
    issues: err.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
  });
}

/**
 * Maps any thrown value to an HTTP status and body. Unknown errors become a generic
 * `internal_error` so internal messages never leak to clients.
 */
export function toApiError(err: unknown): { status: number; body: ApiError } {
  if (err instanceof AppError) {
    const error: ApiError['error'] = { code: err.code, message: err.message };
    if (err.details !== undefined) error.details = err.details;
    return { status: err.status, body: { error } };
  }
  if (err instanceof z.ZodError) {
    const mapped = fromZodError(err);
    return toApiError(mapped);
  }
  return {
    status: ERROR_HTTP_STATUS.internal_error,
    body: { error: { code: 'internal_error', message: 'Internal server error' } },
  };
}
