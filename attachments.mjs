import { randomBytes } from 'node:crypto';
import { openAsBlob } from 'node:fs';
import { mkdtemp, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { backup, DatabaseSync } from 'node:sqlite';
import { currentUser } from './accounts.mjs';
import { demo, origin } from './config.mjs';
import { all, db, get, run } from './database.mjs';
import { bytes, fail } from './http.mjs';
import { demoFiles, oneDrive } from './onedrive.mjs';
import { canContribute, field, taskAccess } from './workspace.mjs';

const storage = demo ? demoFiles() : oneDrive({
  origin,
  load: () => get('SELECT driveId, folderId, refresh FROM onedrive WHERE singleton = 1'),
  save: ({ driveId, folderId, refresh }) => run('INSERT OR REPLACE INTO onedrive VALUES (1, ?, ?, ?)', driveId, folderId, refresh),
  hasFiles: () => Boolean(get('SELECT 1 FROM attachments LIMIT 1')) || uploads > 0
});
const maxFileSize = 10 * 1024 * 1024;
let uploads = 0;
const oauthFlows = new Map();
const oauthCookie = 'maturak-onedrive';
const oauthAge = 600;
export function storageStatus() {
  return { connected: storage.connected(), configured: storage.configured, maxBytes: maxFileSize };
}

function setOAuthCookie(res, nonce, age) {
  const secure = origin.protocol === 'https:' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${oauthCookie}=${nonce}; Path=/api/onedrive/callback; HttpOnly; SameSite=Lax; Max-Age=${age}${secure}`);
}

export function beginOneDrive(res, token) {
  if (!storage.configured) fail(503, 'V nastavení serveru chybí registrace OneDrivu.');
  const now = Date.now();
  for (const [state, flow] of oauthFlows) if (flow.expires <= now) oauthFlows.delete(state);
  if (oauthFlows.size >= 100) fail(429, 'Zkuste připojení za chvíli.');
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const nonce = randomBytes(32).toString('base64url');
  // Návrat z Microsoftu se páruje s původní relací a prohlížečem.
  oauthFlows.set(state, { token, nonce, verifier, expires: now + oauthAge * 1000 });
  setOAuthCookie(res, nonce, oauthAge);
  return { url: storage.authorizationUrl(state, verifier) };
}

export async function oneDriveCallback(req, res, params) {
  const state = params.get('state');
  const flow = oauthFlows.get(state);
  const nonce = (req.headers.cookie || '').split(/;\s*/).find(pair => pair.startsWith(`${oauthCookie}=`))?.slice(oauthCookie.length + 1);
  const stillAuthorized = () => {
    const user = flow && currentUser(flow.token);
    return user?.role === 'admin' && !user.mustChange;
  };
  if (!flow || flow.expires <= Date.now() || nonce !== flow.nonce || !stillAuthorized()) {
    fail(403, 'Připojení vypršelo. Spusťte ho znovu ze stránky Úložiště.');
  }
  oauthFlows.delete(state);
  setOAuthCookie(res, '', 0);
  const code = params.get('code');
  let result = 'cancelled';
  if (code) {
    try {
      await storage.authorize(code, flow.verifier, stillAuthorized);
      result = 'connected';
    } catch (error) {
      result = error.status === 409 ? 'wrong-account' : 'error';
    }
  }
  res.writeHead(303, { Location: `/?onedrive=${result}` }).end();
  if (result === 'connected') void backUpIfDue();
}

function attachmentName(req) {
  try {
    const value = decodeURIComponent(req.headers['x-maturak-filename'] || '');
    const name = field(value, 160, 'Název souboru', true);
    if (/[\u0000-\u001f\u007f/\\]/.test(name) || name === '.' || name === '..') fail(400, 'Neplatný název souboru.');
    return name;
  } catch {
    fail(400, 'Neplatný název souboru.');
  }
}

export async function handleAttachments(req, res, token, user, taskId, fileId) {
  const access = taskAccess(taskId, user);
  if (!access) fail(404, 'Úkol není dostupný.');
  if (!user.access.files) fail(403, 'Tato role nemá přístup k přílohám.');
  const canRemove = uploader => user.role === 'admin' ||
    canContribute(user, access, uploader === user.id ? 'removeOwnFiles' : 'removeOtherFiles');
  if (!fileId && req.method === 'GET') {
    return all('SELECT id, name, size, created, uploader FROM attachments WHERE taskId = ? ORDER BY created DESC', taskId)
      .map(({ uploader, ...row }) => ({ ...row, ownFile: uploader === user.id, canRemove: canRemove(uploader) }));
  }
  if (!fileId && req.method === 'POST') {
    if (!canContribute(user, access, 'uploadFiles')) fail(403, 'Přílohy může přidat správce nebo řešitel s příslušným oprávněním.');
    if (!storage.connected()) fail(503, 'Správce musí nejdřív připojit OneDrive.');
    if (uploads >= 4) fail(429, 'Probíhá více nahrávání. Zkuste to za chvíli.');
    const name = attachmentName(req);
    const size = Number(req.headers['content-length']);
    if (!Number.isSafeInteger(size) || size < 1) fail(400, 'Vyberte soubor s nenulovou velikostí.');
    if (size > maxFileSize) fail(413, 'Soubor může mít nejvýše 10 MB.');
    const id = randomBytes(16).toString('hex');
    const remoteName = `${id}-${name.replace(/[^\p{L}\p{N}. _()-]/gu, '_').slice(0, 100)}`;
    uploads++;
    try {
      const content = await bytes(req, maxFileSize);
      if (content.length !== size) fail(400, 'Nahrání souboru se přerušilo.');
      const stillMayWrite = () => {
        const fresh = currentUser(token);
        const access = fresh && !fresh.mustChange && taskAccess(taskId, fresh);
        return fresh?.access.files && access && canContribute(fresh, access, 'uploadFiles');
      };
      if (!stillMayWrite()) fail(403, 'Přístup k úkolu se změnil.');
      // Obsah patří na OneDrive, do SQLite ukládáme metadata přílohy.
      const remote = await storage.upload(remoteName, content);
      try {
        if (!stillMayWrite()) fail(403, 'Přístup k úkolu se změnil.');
        run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          id, taskId, user.id, name, size, remote.driveId, remote.itemId, Date.now());
      } catch (error) {
        await storage.remove(remote).catch(() => console.error('Nepodařilo se vrátit nahrání přílohy.', id));
        throw error;
      }
      return { id };
    } finally { uploads--; }
  }
  if (fileId) {
    const file = get('SELECT * FROM attachments WHERE id = ? AND taskId = ?', fileId, taskId);
    if (!file) fail(404, 'Příloha není dostupná.');
    if (req.method === 'GET') {
      if (!user.access.downloadFiles) fail(403, 'Tato role nemůže stahovat přílohy.');
      const content = await storage.download(file);
      const fresh = currentUser(token);
      if (!fresh?.access.files || !fresh.access.downloadFiles || fresh.mustChange || !taskAccess(taskId, fresh)) {
        await content.cancel?.();
        fail(403, 'Přístup k úkolu se změnil.');
      }
      const filename = encodeURIComponent(file.name).replace(/['()*]/g, character => '%' + character.charCodeAt(0).toString(16));
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="priloha"; filename*=UTF-8''${filename}`);
      await pipeline(content, res);
      return;
    }
    if (req.method === 'DELETE') {
      if (!canRemove(file.uploader)) fail(403, 'Tato role nemůže odebrat tuto přílohu.');
      await storage.remove(file);
      run('DELETE FROM attachments WHERE id = ?', fileId);
      return { ok: true };
    }
  }
  fail(404, 'Tato stránka neexistuje.');
}

let backingUp = false;

async function backUpIfDue() {
  if (backingUp) return;
  backingUp = true;
  try {
    if (!storage.connected()) return;
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    if (get('SELECT last_day FROM onedrive_backup WHERE singleton = 1')?.last_day === day) return;
    const scratch = await mkdtemp(resolve(tmpdir(), 'maturak-backup-'));
    const snapshotPath = resolve(scratch, 'maturak.sqlite');
    try {
      // SQLite pořídí konzistentní kopii za běhu serveru.
      await backup(db, snapshotPath);
      const snapshot = new DatabaseSync(snapshotPath);
      try {
        snapshot.exec('PRAGMA journal_mode = DELETE; PRAGMA secure_delete = ON; DELETE FROM sessions');
      } finally {
        snapshot.close();
      }
      const name = `maturak-zaloha-${now.getUTCDay()}.sqlite`;
      await storage.upload(name, await openAsBlob(snapshotPath));
      run('INSERT OR REPLACE INTO onedrive_backup VALUES (1, ?)', day);
      console.log(`Záloha uložena na OneDrive: ${name}`);
    } finally {
      for (const suffix of ['', '-wal', '-shm', '-journal']) await rm(snapshotPath + suffix, { force: true });
      await rmdir(scratch);
    }
  } catch (error) {
    console.error('Záloha na OneDrive selhala:', error.message);
  } finally {
    backingUp = false;
  }
}

export function startBackups() {
  if (demo || !storage.configured) return;
  void backUpIfDue();
  setInterval(backUpIfDue, 5 * 60_000).unref();
}
