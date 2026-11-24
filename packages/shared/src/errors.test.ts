import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  ApiErrorSchema,
  type AppError,
  ConflictError,
  ERROR_CODES,
  ERROR_HTTP_STATUS,
  fromZodError,
  NotFoundError,
  toApiError,
  UnavailableParameterError,
  UpstreamUnavailableError,
  ValidationError,
} from './errors';

describe('errors', () => {
  it('maps each error class to its code and HTTP status', () => {
    const cases: [AppError, string, number][] = [
      [new ValidationError('v'), 'validation_error', 400],
      [new NotFoundError('n'), 'not_found', 404],
      [new ConflictError('c'), 'conflict', 409],
      [new UnavailableParameterError('u'), 'unavailable_parameter', 422],
      [new UpstreamUnavailableError('s'), 'upstream_unavailable', 502],
    ];
    for (const [err, code, status] of cases) {
      expect(err).toBeInstanceOf(Error);
      expect(err.code).toBe(code);
      expect(err.status).toBe(status);
    }
  });

  it('has an HTTP status for every error code', () => {
    for (const code of ERROR_CODES) {
      expect(ERROR_HTTP_STATUS[code]).toBeGreaterThanOrEqual(400);
    }
  });

  it('keeps the class name', () => {
    expect(new NotFoundError('x').name).toBe('NotFoundError');
  });

  it('produces an API error body that matches the schema', () => {
    const { status, body } = toApiError(
      new NotFoundError('Asset TR-99 not found', { id: 'TR-99' }),
    );
    expect(status).toBe(404);
    expect(ApiErrorSchema.safeParse(body).success).toBe(true);
    expect(body.error.details).toEqual({ id: 'TR-99' });
  });

  it('omits details when there are none', () => {
    const { body } = toApiError(new ConflictError('dup'));
    expect('details' in body.error).toBe(false);
  });

  it('converts a zod error into a validation error with issue paths', () => {
    const result = z.object({ a: z.object({ b: z.number() }) }).safeParse({ a: { b: 'x' } });
    expect(result.success).toBe(false);
    if (result.success) return;
    const err = fromZodError(result.error);
    expect(err.code).toBe('validation_error');
    expect(err.details).toMatchObject({ issues: [{ path: 'a.b' }] });
    expect(toApiError(result.error).status).toBe(400);
  });

  it('hides the message of unknown errors', () => {
    const { status, body } = toApiError(new Error('mongo password is hunter2'));
    expect(status).toBe(500);
    expect(body.error.code).toBe('internal_error');
    expect(JSON.stringify(body)).not.toContain('hunter2');
    expect(toApiError('a string').status).toBe(500);
  });
});
