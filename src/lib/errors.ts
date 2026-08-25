export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (msg = "Bad request", details?: unknown) =>
  new HttpError(400, "BAD_REQUEST", msg, details);
export const unauthorized = (msg = "Authentication required") =>
  new HttpError(401, "UNAUTHORIZED", msg);
export const forbidden = (msg = "You do not have permission to perform this action") =>
  new HttpError(403, "FORBIDDEN", msg);
export const notFound = (msg = "Resource not found") =>
  new HttpError(404, "NOT_FOUND", msg);
export const conflict = (msg = "Conflict") => new HttpError(409, "CONFLICT", msg);
