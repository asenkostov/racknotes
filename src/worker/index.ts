import { Hono } from 'hono';
import type { Change, SyncRequest, SyncResponse, SyncTable } from '../core/sync.ts';
import { MAX_CHANGES_PER_REQUEST, MAX_PHOTO_BYTES, validateChange } from '../core/sync.ts';
import { backupPhotoList, backupRecords, getBlob, putBlob, sha256Hex, sync } from './store.ts';
import { peek, verifyAccess, verifyAccessClaims } from './access.ts';
import { errorText, logEvent } from './log.ts';

// Cloudflare Worker. Static files come from the ASSETS binding (dist/);
// only /api/* reaches this code (see run_worker_first in wrangler.jsonc).

type Env = {
  ASSETS: Fetcher;
  DB: D1Database;
  PHOTOS: D1Database;
  /** Local development only (.dev.vars): identity when there is no Cloudflare Access. */
  DEV_USER?: string;
  /** Cloudflare Access team URL (https://<team>.cloudflareaccess.com) and application AUD tag(s), comma separated.
   *  When both are set, every API request needs a valid, signed Access token. */
  ACCESS_TEAM?: string;
  ACCESS_AUD?: string;
  /** Client ID of the Access service token used by the nightly copy to Google Drive (not a secret). Empty = no copy. */
  BACKUP_CLIENT_ID?: string;
};
type Vars = { user: string };

const app = new Hono<{ Bindings: Env; Variables: Vars }>().basePath('/api');

app.use('*', async (c, next) => {
  await next();
  if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
});

type Req = { method: string; path: string; header(n: string): string | undefined };
const hasToken = (req: Req) => ({ token: req.header('Cf-Access-Jwt-Assertion') ? 'rejected' : 'missing' });

/**
 * Who is calling. With Access enabled on the Worker, Cloudflare authenticates
 * every request before it reaches this code and exposes the identity on
 * ctx.access. The header is set by Access for hostname-based applications.
 */
async function identify(c: { executionCtx: unknown; req: Req; env: Env }) {
  if (c.env.ACCESS_TEAM && c.env.ACCESS_AUD) {
    // Strict mode: the identity is whatever the signed Access token says, nothing else.
    const cfg = { team: c.env.ACCESS_TEAM.replace(/\/$/, ''), aud: c.env.ACCESS_AUD.split(',').map(a => a.trim()).filter(Boolean) };
    const email = await verifyAccess(c.req.header('Cf-Access-Jwt-Assertion'), cfg).catch(e => {
      logEvent('access_error', c.req, { error: errorText(e) });
      return null;
    });
    return email ? { email, source: 'jwt' as const } : null;
  }
  // Local development only. Never reached in strict mode, so a stray DEV_USER in production cannot bypass Access.
  if (c.env.DEV_USER) return { email: c.env.DEV_USER, source: 'dev' as const };
  try {
    const access = (c.executionCtx as unknown as { access?: { getIdentity(): Promise<{ email?: string } | undefined> } }).access;
    const email = (await access?.getIdentity())?.email;
    if (email) return { email, source: 'access' as const };
  } catch {
    /* Access not enabled on this Worker */
  }
  const header = c.req.header('Cf-Access-Authenticated-User-Email');
  if (header) return { email: header, source: 'header' as const };
  return null;
}

app.get('/health', c => c.json({ app: 'racknotes', ok: true }));

app.get('/me', async c => {
  const who = await identify(c);
  // Which Access application signed the request (not secret); used to configure strict mode.
  const t = peek(c.req.header('Cf-Access-Jwt-Assertion') ?? '');
  return c.json({ email: who?.email ?? null, source: who?.source ?? null, access: t ? { iss: t.iss, aud: t.aud } : null, strict: !!(c.env.ACCESS_TEAM && c.env.ACCESS_AUD) });
});

// ---- Nightly copy to Google Drive (scripts/drive-backup.gs, docs/DEPLOY.md) -------------------------
// Read-only, and only for the one Access service token named in BACKUP_CLIENT_ID — never for a person's
// session, and the service token gets nothing else (the routes below need an email).
async function backupCaller(c: { req: Req; env: Env }) {
  const id = c.env.BACKUP_CLIENT_ID?.trim();
  if (!id) return false;
  if (c.env.ACCESS_TEAM && c.env.ACCESS_AUD) {
    const cfg = { team: c.env.ACCESS_TEAM.replace(/\/$/, ''), aud: c.env.ACCESS_AUD.split(',').map(a => a.trim()).filter(Boolean) };
    const claims = await verifyAccessClaims(c.req.header('Cf-Access-Jwt-Assertion'), cfg).catch(e => {
      logEvent('access_error', c.req, { error: errorText(e) });
      return null;
    });
    return !!claims && !claims.email && claims.common_name === id;
  }
  // Local development (no Access): same rule as DEV_USER.
  return !!c.env.DEV_USER;
}
app.use('/backup/*', async (c, next) => {
  if (!(await backupCaller(c))) {
    logEvent('backup_denied', c.req, hasToken(c.req));
    return c.json({ error: 'Само за нощното копие.' }, 403);
  }
  await next();
});
app.get('/backup/records', async c => c.json(await backupRecords(c.env.DB)));
app.get('/backup/photos', async c => c.json(await backupPhotoList(c.env.PHOTOS)));
app.get('/backup/photos/:hash{[0-9a-f]{64}}', async c => {
  const blob = await getBlob(c.env.PHOTOS, c.req.param('hash'));
  if (!blob) return c.json({ error: 'Няма такава снимка.' }, 404);
  return new Response(blob.bytes, { headers: { 'Content-Type': blob.mime, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
});

// Everything below requires a known user.
app.use('*', async (c, next) => {
  // Sign-in landing: the app sends the browser here when the Access session has expired.
  // /api is never served from the service worker cache, so the request reaches Cloudflare
  // Access, which shows its login page and comes back here; then we return to the app.
  if (c.req.path === '/api/login' && c.req.method === 'GET') {
    const who = await identify(c);
    if (!who) {
      logEvent('access_denied', c.req, hasToken(c.req));
      return c.text('Нужен е вход през Cloudflare Access.', 401);
    }
    const to = c.req.query('to') ?? '';
    // Only a route inside the app (#/...), never another site.
    return c.redirect(/^#\/[\w\-/?=&.%]*$/.test(to) ? '/' + to : '/', 302);
  }
  const who = await identify(c);
  if (!who) {
    logEvent('access_denied', c.req, hasToken(c.req));
    return c.json({ error: 'Нужен е вход.' }, 401);
  }
  c.set('user', who.email);
  await next();
});

app.post('/sync', async c => {
  let body: SyncRequest;
  try {
    body = await c.req.json<SyncRequest>();
  } catch {
    return c.json({ error: 'Невалидна заявка.' }, 400);
  }
  if (!Number.isInteger(body?.cursor) || body.cursor < 0 || !Array.isArray(body.changes))
    return c.json({ error: 'Невалидна заявка.' }, 400);
  if (body.changes.length > MAX_CHANGES_PER_REQUEST) return c.json({ error: 'Твърде много промени наведнъж.' }, 413);
  // An invalid record is reported back on its own; it must not hold up the others.
  const valid: Change[] = [];
  const invalid: SyncResponse['rejected'] = [];
  for (const ch of body.changes) {
    const err = validateChange(ch);
    if (!err) valid.push(ch);
    else {
      const x = ch as { table?: unknown; id?: unknown };
      invalid.push({ table: String(x?.table ?? '') as SyncTable, id: String(x?.id ?? ''), reason: err });
    }
  }
  const res = await sync(c.env.DB, c.env.PHOTOS, c.get('user'), body.cursor, valid);
  res.rejected.push(...invalid);
  return c.json(res);
});

app.put('/blobs/:hash{[0-9a-f]{64}}', async c => {
  const hash = c.req.param('hash');
  const mime = c.req.header('Content-Type') ?? '';
  if (!/^image\/(jpeg|png|webp)$/.test(mime)) return c.json({ error: 'Позволени са само снимки.' }, 415);
  const bytes = await c.req.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_PHOTO_BYTES) return c.json({ error: 'Снимката е твърде голяма.' }, 413);
  if ((await sha256Hex(bytes)) !== hash) return c.json({ error: 'Съдържанието не съвпада с отпечатъка.' }, 400);
  await putBlob(c.env.PHOTOS, hash, mime, bytes, c.get('user'));
  return c.body(null, 204);
});

app.get('/blobs/:hash{[0-9a-f]{64}}', async c => {
  const blob = await getBlob(c.env.PHOTOS, c.req.param('hash'));
  if (!blob) return c.json({ error: 'Няма такава снимка.' }, 404);
  return new Response(blob.bytes, {
    headers: {
      'Content-Type': blob.mime,
      // Client drawings and photos must not linger in the browser's HTTP cache (lost phone, deleted survey).
      // The app keeps its own copy in IndexedDB, so nothing is lost by not caching here.
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  });
});

app.notFound(c => c.json({ error: 'Непознат API адрес.' }, 404));
app.onError((err, c) => {
  logEvent('http_5xx', c.req, { error: errorText(err) });
  return c.json({ error: 'Грешка в сървъра.' }, 500);
});

export default app;
