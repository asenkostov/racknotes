// What the Worker writes to Cloudflare Workers Logs (kept 7 days) when something goes wrong.
// The weekly review counts these lines (docs/DEPLOY.md → „Наблюдение“), so the event names are a contract.
// Never logged: emails, tokens, request bodies, record or photo ids — only what failed and where.

export type LogEvent =
  /** An unhandled error: the caller got a 500. */
  | 'http_5xx'
  /** The Access token could not be checked at all (e.g. the team keys did not load). */
  | 'access_error'
  /** A request without a valid Access token reached the API (it should have been stopped by Access). */
  | 'access_denied'
  /** The nightly copy to Google Drive was refused. */
  | 'backup_denied';

/** The path without anything that identifies a record: photo hashes and ids become `:id`. */
export const safePath = (path: string) => path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{32,}/gi, ':id');

/** Error text that is safe to keep. JSON errors quote the input, so only their name is logged. */
export function errorText(e: unknown): string {
  if (!(e instanceof Error)) return 'unknown';
  return e instanceof SyntaxError ? e.name : `${e.name}: ${e.message}`.slice(0, 200);
}

export function logEvent(event: LogEvent, at: { method: string; path: string }, more: Record<string, string> = {}) {
  console.error({ event, method: at.method, path: safePath(at.path), ...more });
}
