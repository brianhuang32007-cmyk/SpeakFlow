// Direct connection to the person's own ChatGPT account ("Sign in with
// ChatGPT", the flow OpenAI documents for open-source and locally run apps).
// The person signs in in their browser and allows SpeakFlow to use their
// ChatGPT plan; requests then go straight to api.openai.com with their token.
// No API key, no client secret, nothing passes through a SpeakFlow server.
// Docs: https://developers.openai.com/siwc/token-sharing-open-source
const { app, net, safeStorage, shell } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');

const ISSUER = 'https://auth.openai.com';
const AUTHORIZE_URL = ISSUER + '/api/accounts/authorize';
const TOKEN_URL = ISSUER + '/api/accounts/oauth/token';
const REVOKE_URL = ISSUER + '/api/accounts/oauth/revoke';
const JWKS_URL = ISSUER + '/.well-known/jwks.json';
const API = 'https://api.openai.com/v1';
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const SCOPE = 'openid profile email offline_access resource.invoke ' + PLAN_SCOPE;
const FIRST_CLIENT = 'dynamic_agent_client'; // first sign-in registers this install
const PORT = 1455;                           // the redirect must be 127.0.0.1, this path
const CALLBACK = '/auth/callback';
const SIGN_IN_TIMEOUT = 5 * 60 * 1000;

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const form = (fields) => ({
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields).toString(),
});

// ------------------------------------------------------------------ storage

// One small file in the app's data folder. Tokens are encrypted with the
// operating system's protected storage when it is available, and the file is
// readable by this user only. The host id and issued client id are kept when
// signing out, as the docs ask, so the next sign-in reuses the registration.
const storeFile = () => path.join(app.getPath('userData'), 'chatgpt.json');
let store = null;

function load() {
  if (store) return store;
  try { store = JSON.parse(fs.readFileSync(storeFile(), 'utf8')); } catch { store = {}; }
  if (!store.hostId) store.hostId = 'urn:uuid:' + crypto.randomUUID();
  return store;
}

function save() {
  const file = storeFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(store), { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
}

function readTokens() {
  const s = load();
  try {
    if (s.sealed && safeStorage.isEncryptionAvailable()) {
      return JSON.parse(safeStorage.decryptString(Buffer.from(s.sealed, 'base64')));
    }
    return s.tokens || null;
  } catch {
    return null;
  }
}

function writeTokens(tokens) {
  const s = load();
  delete s.sealed;
  delete s.tokens;
  if (tokens) {
    if (safeStorage.isEncryptionAvailable()) s.sealed = safeStorage.encryptString(JSON.stringify(tokens)).toString('base64');
    else s.tokens = tokens;
  }
  save();
}

const hasTokens = () => !!readTokens();
const email = () => load().email || '';

// ------------------------------------------------------------------ sign-in

async function verifyIdToken(idToken, clientId, nonce) {
  const [head, body, sig] = String(idToken || '').split('.');
  if (!sig) throw new Error('No ID token');
  const header = JSON.parse(Buffer.from(head, 'base64url'));
  const claims = JSON.parse(Buffer.from(body, 'base64url'));
  if (header.alg !== 'RS256') throw new Error('Unexpected signature type');
  const jwks = await (await net.fetch(JWKS_URL)).json();
  const jwk = (jwks.keys || []).find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('Signing key not found');
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const good = crypto.verify('RSA-SHA256', Buffer.from(head + '.' + body), key, Buffer.from(sig, 'base64url'));
  const audience = [].concat(claims.aud || []);
  if (!good || claims.iss !== ISSUER || !audience.includes(clientId)
    || claims.exp * 1000 < Date.now() || claims.nonce !== nonce) {
    throw new Error('ID token did not check out');
  }
  return claims;
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server.address().port));
  });
}

const page = (title, text) => `<!doctype html><meta charset="utf-8"><title>SpeakFlow</title>
<body style="margin:0;height:100vh;display:grid;place-items:center;background:#0a1420;color:#fff;font:16px -apple-system,Segoe UI,sans-serif">
<div style="text-align:center"><h1 style="font-size:22px;margin:0 0 8px">${title}</h1><p style="margin:0;color:#b7c4d4">${text}</p></div>`;

let pending = null; // a sign-in that is waiting for the browser

// Opens the browser to sign in. Resolves to { ok: true } or
// { ok: false, reason } where reason is denied, no-plan, port-busy, timeout
// or failed.
function connect() {
  if (pending) {
    shell.openExternal(pending.url);
    return pending.promise;
  }
  const attempt = {};
  attempt.promise = runSignIn(attempt).finally(() => { pending = null; });
  pending = attempt;
  return attempt.promise;
}

async function runSignIn(attempt) {
  const s = load();
  let server = http.createServer();
  let port;
  try {
    port = await listen(server, PORT);
  } catch {
    // The first sign-in must use the documented port. Later ones may use any.
    if (!s.clientId) return { ok: false, reason: 'port-busy' };
    server = http.createServer();
    try { port = await listen(server, 0); }
    catch { return { ok: false, reason: 'port-busy' }; }
  }
  const redirect = `http://127.0.0.1:${port}${CALLBACK}`;
  const verifier = b64url(crypto.randomBytes(48));
  const state = b64url(crypto.randomBytes(24));
  const nonce = b64url(crypto.randomBytes(24));
  const query = new URLSearchParams({
    client_id: s.clientId || FIRST_CLIENT,
    ext_agent_host_id: s.hostId,
    response_type: 'code',
    redirect_uri: redirect,
    scope: SCOPE,
    resource: API,
    state,
    nonce,
    code_challenge: b64url(crypto.createHash('sha256').update(verifier).digest()),
    code_challenge_method: 'S256',
  });
  if (!s.clientId) query.set('agent_name_hint', 'SpeakFlow');
  else if (s.email) query.set('login_hint', s.email);
  attempt.url = AUTHORIZE_URL + '?' + query;

  const callback = new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ reason: 'timeout' }), SIGN_IN_TIMEOUT);
    server.on('request', (req, res) => {
      const url = new URL(req.url, redirect);
      if (url.pathname !== CALLBACK) { res.writeHead(404).end(); return; }
      const q = url.searchParams;
      const fine = q.get('state') === state && q.get('code');
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(fine
        ? page('Signed in', 'Go back to SpeakFlow. You can close this tab.')
        : page('Sign-in did not finish', 'Go back to SpeakFlow and click Connect to try again.'));
      clearTimeout(timer);
      if (q.get('state') !== state) resolve({ reason: 'failed' });
      else if (q.get('error')) resolve({ reason: q.get('error') === 'access_denied' ? 'denied' : 'failed' });
      else resolve({ code: q.get('code'), clientId: q.get('client_id') });
    });
  });

  shell.openExternal(attempt.url);
  const back = await callback;
  server.close();
  if (!back.code) return { ok: false, reason: back.reason || 'failed' };

  try {
    const clientId = back.clientId || s.clientId;
    if (!clientId) return { ok: false, reason: 'failed' };
    const res = await net.fetch(TOKEN_URL, form({
      grant_type: 'authorization_code', client_id: clientId, code: back.code,
      code_verifier: verifier, redirect_uri: redirect, resource: API,
    }));
    const json = await res.json();
    if (!res.ok || !json.access_token) return { ok: false, reason: 'failed' };
    const claims = await verifyIdToken(json.id_token, clientId, nonce);
    s.clientId = clientId;
    s.email = claims.email || s.email || '';
    save();
    // Signing in and using the plan are separate permissions.
    if (!String(json.scope || '').split(' ').includes(PLAN_SCOPE)) return { ok: false, reason: 'no-plan' };
    writeTokens({
      access_token: json.access_token,
      refresh_token: json.refresh_token,
      id_token: json.id_token,
      expires_at: Date.now() + (json.expires_in || 3600) * 1000,
    });
    modelSlug = null;
    return { ok: true };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

// ------------------------------------------------------------------- tokens

const DEAD_REFRESH = ['invalid_grant', 'invalid_refresh_token', 'token_expired',
  'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused'];
let refreshing = null; // one refresh at a time: the refresh token rotates

async function accessToken() {
  const tokens = readTokens();
  if (!tokens) return null;
  if (Date.now() < tokens.expires_at - 60000) return tokens.access_token;
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const res = await net.fetch(TOKEN_URL, form({
          grant_type: 'refresh_token', client_id: load().clientId,
          refresh_token: tokens.refresh_token, resource: API,
        }));
        const json = await res.json().catch(() => ({}));
        if (res.ok && json.access_token) {
          writeTokens({
            access_token: json.access_token,
            refresh_token: json.refresh_token || tokens.refresh_token,
            id_token: json.id_token || tokens.id_token,
            expires_at: Date.now() + (json.expires_in || 3600) * 1000,
          });
          return json.access_token;
        }
        const code = json.error && (json.error.code || json.error);
        if (DEAD_REFRESH.includes(code)) writeTokens(null); // must sign in again
        return null;
      } catch {
        return null; // offline: keep the tokens and try again later
      } finally {
        refreshing = null;
      }
    })();
  }
  return refreshing;
}

// ----------------------------------------------------------------- requests

let modelSlug = null;

async function pickModel(token) {
  if (modelSlug) return modelSlug;
  const res = await net.fetch(API + '/models', { headers: { authorization: 'Bearer ' + token } });
  if (!res.ok) return null;
  const json = await res.json();
  const listed = (json.models || []).filter((m) => m.visibility === 'list');
  modelSlug = listed.length ? listed[0].slug : null;
  return modelSlug;
}

// Sends one request on the person's ChatGPT plan and returns the reply text,
// or '' if it did not complete.
async function ask(instructions, input) {
  const token = await accessToken();
  if (!token) return '';
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 60000);
  try {
    const model = await pickModel(token);
    if (!model) return '';
    const res = await net.fetch(API + '/responses', {
      method: 'POST',
      signal: abort.signal,
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', accept: 'text/event-stream' },
      // This flow requires store: false and stream: true on every request.
      body: JSON.stringify({ model, instructions, input: [{ role: 'user', content: input }], store: false, stream: true }),
    });
    if (!res.ok || !res.body) return '';
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '', text = '', completed = false;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        let event;
        try { event = JSON.parse(line.slice(5)); } catch { continue; }
        if (event.type === 'response.output_text.delta') text += event.delta || '';
        else if (event.type === 'response.completed') completed = true;
        else if (event.type === 'response.failed' || event.type === 'response.incomplete' || event.type === 'error') return '';
      }
    }
    return completed ? text.trim() : '';
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

// Signs out: asks OpenAI to revoke the sign-in, then forgets the tokens.
async function signOut() {
  const tokens = readTokens();
  writeTokens(null);
  modelSlug = null;
  if (!tokens || !tokens.refresh_token) return;
  try {
    await net.fetch(REVOKE_URL, form({
      token: tokens.refresh_token, token_type_hint: 'refresh_token', client_id: load().clientId,
    }));
  } catch {}
}

module.exports = { connect, ask, signOut, hasTokens, email };
