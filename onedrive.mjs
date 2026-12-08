import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const graphUrl = 'https://graph.microsoft.com/v1.0';
const segment = value => encodeURIComponent(value);
const deadline = (ms = 20_000) => AbortSignal.timeout(ms);

function storageError(status, message) {
  return Object.assign(new Error(message), { status });
}

export function oneDrive({ origin, load, save, hasFiles }) {
  const { ONEDRIVE_CLIENT_ID: clientId, ONEDRIVE_CLIENT_SECRET: clientSecret,
    ONEDRIVE_TENANT: tenant = 'common', ONEDRIVE_SCOPE: permission = 'Files.ReadWrite.AppFolder' } = process.env;
  const configured = Boolean(clientId && clientSecret);
  if (configured && (!/^[a-z0-9.-]+$/i.test(tenant) || !['Files.ReadWrite.AppFolder', 'Files.ReadWrite'].includes(permission))) {
    throw new Error('Zkontrolujte hodnoty ONEDRIVE_TENANT a ONEDRIVE_SCOPE.');
  }
  const identity = `https://login.microsoftonline.com/${tenant}/oauth2/v2.0`;
  const redirectUri = new URL('/api/onedrive/callback', origin).href;
  const scope = `https://graph.microsoft.com/${permission} offline_access`;
  const key = createHash('sha256').update('maturak-onedrive\0').update(clientSecret || '').digest();
  let cached;
  let refreshing;

  function encrypt(token) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const value = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), value]).toString('base64url');
  }

  function decrypt(value) {
    try {
      const data = Buffer.from(value, 'base64url');
      const cipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
      cipher.setAuthTag(data.subarray(12, 28));
      return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString('utf8');
    } catch {
      throw storageError(503, 'Připojení OneDrivu je nutné obnovit.');
    }
  }

  async function getTokens(fields) {
    const response = await fetch(`${identity}/token`, {
      method: 'POST', redirect: 'error', signal: deadline(),
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, scope, ...fields })
    });
    const result = await response.json();
    if (!response.ok || !result.access_token) {
      throw storageError(503, 'Microsoft autorizaci odmítl. Zkontrolujte nastavení a znovu připojte OneDrive.');
    }
    return result;
  }

  function cache(tokens, connection) {
    cached = { connection, token: tokens.access_token, expires: Date.now() + Number(tokens.expires_in) * 1000 };
    return cached;
  }

  async function validConnection() {
    const connection = configured && load();
    if (!connection) throw storageError(503, 'Správce musí nejdřív připojit OneDrive.');
    if (cached?.connection.refresh === connection.refresh && cached.expires > Date.now() + 60_000) return cached;
    if (!refreshing) {
      refreshing = (async () => {
        const tokens = await getTokens({ grant_type: 'refresh_token', refresh_token: decrypt(connection.refresh) });
        if (load()?.refresh !== connection.refresh) return null;
        if (tokens.refresh_token) {
          connection.refresh = encrypt(tokens.refresh_token);
          save(connection);
        }
        return cache(tokens, connection);
      })().finally(() => { refreshing = null; });
    }
    return await refreshing || validConnection();
  }

  async function graph(token, path, init = {}) {
    return fetch(`${graphUrl}${path}`, { ...init, redirect: 'manual', signal: deadline(60_000),
      headers: { Authorization: `Bearer ${token}`, ...init.headers } });
  }

  async function graphJson(token, path, init) {
    const response = await graph(token, path, init);
    if (!response.ok) {
      await response.body?.cancel();
      throw storageError(502, 'OneDrive požadavek odmítl. Zkontrolujte připojení a dostupné místo.');
    }
    return response.json();
  }

  async function authorize(code, verifier, stillAuthorized) {
    const tokens = await getTokens({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri });
    if (!tokens.refresh_token) throw storageError(502, 'Microsoft nepovolil dlouhodobý přístup k OneDrivu.');
    const folder = await graphJson(tokens.access_token, '/me/drive/special/approot?$select=id,parentReference');
    const driveId = folder.parentReference?.driveId;
    if (!folder.id || !driveId) throw storageError(502, 'OneDrive neposkytl složku aplikace.');
    if (!stillAuthorized()) throw storageError(403, 'Přístup správce vypršel.');
    const previous = load();
    if (hasFiles() && (previous?.driveId !== driveId || previous.folderId !== folder.id)) {
      throw storageError(409, 'Připojte původní OneDrive. Už jsou v něm uložené přílohy.');
    }
    const connection = { driveId, folderId: folder.id, refresh: encrypt(tokens.refresh_token) };
    save(connection);
    cache(tokens, connection);
  }

  function authorizationUrl(state, verifier) {
    const url = new URL(`${identity}/authorize`);
    url.search = new URLSearchParams({ client_id: clientId, response_type: 'code', response_mode: 'query',
      redirect_uri: redirectUri, scope, state, prompt: 'select_account',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
    return url.href;
  }

  async function upload(name, bytes) {
    const { token, connection } = await validConnection();
    const folder = `/drives/${segment(connection.driveId)}/items/${segment(connection.folderId)}`;
    const item = await graphJson(token, `${folder}:/${segment(name)}:/content`, {
      method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes
    });
    if (!item.id) throw storageError(502, 'OneDrive nepotvrdil uložení souboru.');
    return { driveId: connection.driveId, itemId: item.id };
  }

  async function itemRequest(file, suffix, method = 'GET') {
    const { token, connection } = await validConnection();
    if (connection.driveId !== file.driveId) throw storageError(503, 'Příloha patří k jinému připojení OneDrivu.');
    const url = `/drives/${segment(file.driveId)}/items/${segment(file.itemId)}${suffix}`;
    return graph(token, url, { method });
  }

  async function download(file) {
    let response = await itemRequest(file, '/content');
    if (response.status === 302) {
      const target = new URL(response.headers.get('location') || '');
      await response.body?.cancel();
      if (target.protocol !== 'https:') throw storageError(502, 'OneDrive vrátil neplatnou adresu přílohy.');
      response = await fetch(target, { redirect: 'follow', signal: deadline(90_000) });
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw storageError(response.status === 404 ? 404 : 502, 'Přílohu se nepodařilo stáhnout z OneDrivu.');
    }
    return response.body;
  }

  async function remove(file) {
    const response = await itemRequest(file, '', 'DELETE');
    await response.body?.cancel();
    if (!response.ok && response.status !== 404) throw storageError(502, 'Přílohu se nepodařilo odstranit z OneDrivu.');
  }

  return { configured, connected: () => configured && Boolean(load()), authorize, authorizationUrl, upload, download, remove };
}

export function demoFiles() {
  const files = new Map();
  let used = 0;
  return {
    configured: false,
    connected: () => true,
    async upload(name, content) {
      const size = content.size;
      if (used + size > 64 * 1024 * 1024) throw storageError(413, 'Ukázka dosáhla limitu velikosti příloh.');
      used += size;
      let bytes;
      try { bytes = Buffer.from(await content.arrayBuffer()); } catch (error) { used -= size; throw error; }
      files.set(name, bytes);
      return { driveId: 'demo', itemId: name };
    },
    async download(file) {
      const bytes = files.get(file.itemId);
      if (!bytes) throw storageError(404, 'Příloha není dostupná.');
      return [bytes];
    },
    async remove(file) {
      used -= files.get(file.itemId)?.length || 0;
      files.delete(file.itemId);
    }
  };
}
