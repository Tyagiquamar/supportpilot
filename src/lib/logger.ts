import { ZodError } from "zod";
import { HttpError } from "./errors";

type Level = "info" | "warn" | "error";

function emit(level: Level, event: string, fields: Record<string, unknown>): void {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...fields,
  };
  const line = JSON.stringify(entry);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export function logInfo(event: string, fields: Record<string, unknown> = {}): void {
  emit("info", event, fields);
}
export function logWarn(event: string, fields: Record<string, unknown> = {}): void {
  emit("warn", event, fields);
}
export function logError(event: string, fields: Record<string, unknown> = {}): void {
  emit("error", event, fields);
}

export function newRequestId(): string {
  return crypto.randomUUID();
}

export function jsonOk(body: unknown, init?: ResponseInit): Response {
  return Response.json(body, init);
}

export async function handleRoute(
  req: Request,
  fn: () => Promise<Response>,
): Promise<Response> {
  const requestId = req.headers.get("x-request-id") ?? newRequestId();
  const started = Date.now();
  const url = new URL(req.url);
  try {
    const res = await fn();
    logInfo("http.request", {
      requestId,
      method: req.method,
      path: url.pathname,
      status: res.status,
      ms: Date.now() - started,
    });
    res.headers.set("x-request-id", requestId);
    return res;
  } catch (err) {
    let status = 500;
    let code = "INTERNAL";
    let message = "Internal server error";
    let details: unknown;
    if (err instanceof HttpError) {
      status = err.status;
      code = err.code;
      message = err.message;
      details = err.details;
    } else if (err instanceof ZodError) {
      status = 422;
      code = "VALIDATION_ERROR";
      message = "Request payload failed validation";
      details = err.flatten();
    } else if (err instanceof Error) {
      message = err.message;
    }
    logError("http.request.failed", {
      requestId,
      method: req.method,
      path: url.pathname,
      status,
      code,
      ms: Date.now() - started,
      err: err instanceof Error ? err.stack : String(err),
    });
    return Response.json(
      { error: { code, message, details } },
      { status, headers: { "x-request-id": requestId } },
    );
  }
}

export async function readJson<T>(req: Request, schema: { parse: (v: unknown) => T }): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new HttpError(400, "BAD_REQUEST", "Request body must be valid JSON");
  }
  return schema.parse(raw);
}
