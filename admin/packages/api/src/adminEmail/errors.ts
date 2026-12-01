import type { TAdminEmailErrorCode } from 'librechat-data-provider';

/**
 * Expected Admin email failure carrying the stable machine code and HTTP status the route returns
 * as `{ code }`. Its message is the code itself so no user data or internals can leak through it.
 */
export class AdminEmailError extends Error {
  readonly code: TAdminEmailErrorCode;
  readonly status: number;

  constructor(code: TAdminEmailErrorCode, status: number) {
    super(code);
    this.name = 'AdminEmailError';
    this.code = code;
    this.status = status;
  }
}

export function isAdminEmailError(error: unknown): error is AdminEmailError {
  return error instanceof AdminEmailError;
}
