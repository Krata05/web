import { all, get, run } from './database.mjs';
import { fail } from './http.mjs';
import { field, version } from './workspace.mjs';

const docsOrigin = 'https://docs.google.com';
const shortOrigin = 'https://forms.gle';

function responderUrl(url) {
  const form = /^\/forms\/(?:u\/\d+\/)?d\/(e\/)?([A-Za-z0-9_-]+)\/viewform\/?$/.exec(url.pathname);
  if (url.origin !== docsOrigin || url.username || url.password || !form) return null;
  return `${docsOrigin}/forms/d/${form[1] || ''}${form[2]}/viewform`;
}

export async function resolveFormLink(value) {
  const link = field(value, 2048, 'Odkaz pro respondenty', true);
  let url;
  try { url = new URL(link); } catch { fail(400, 'Vlož platný odkaz na Google Forms.'); }
  const direct = responderUrl(url);
  if (direct) return direct;
  if (url.origin !== shortOrigin || url.username || url.password || !/^\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)) {
    fail(400, 'V Google Forms zkopíruj odkaz pro respondenty, ne odkaz pro úpravy.');
  }
  let result;
  try {
    const response = await fetch(shortOrigin + url.pathname, { redirect: 'manual', signal: AbortSignal.timeout(6000) });
    const location = response.headers.get('location');
    await response.body?.cancel();
    if (response.status >= 300 && response.status < 400 && location) result = responderUrl(new URL(location));
  } catch { /* Při nedostupnosti zkracovače lze použít dlouhý odkaz přímo. */ }
  if (!result) fail(400, 'Krátký odkaz se nepodařilo rozbalit. Vlož celý odkaz z Google Forms.');
  return result;
}

const canManage = (user, creatorId) => Boolean(user.access.managePolls || (user.access.createPolls && creatorId === user.id));

export function readPolls(user) {
  return all('SELECT * FROM google_forms ORDER BY id DESC').map(({ created_by, ...form }) => ({
    ...form, ownPoll: created_by === user.id, canManage: canManage(user, created_by)
  }));
}

export function savePoll(data, id, url, user) {
  if (id) {
    const previous = get('SELECT created_by FROM google_forms WHERE id = ?', id);
    if (!previous) fail(404, 'Formulář už není v Maturáku.');
    if (!canManage(user, previous.created_by)) fail(403, 'Tato role nemůže tento formulář upravovat.');
  } else if (!user.access.createPolls) fail(403, 'Tato role nemůže přidávat formuláře.');
  const fields = [field(data.title, 150, 'Název', true), field(data.description, 2000, 'Popis'), url];
  if (!id) return { id: run('INSERT INTO google_forms(title, description, url, created_by) VALUES (?, ?, ?, ?)',
    ...fields, user.id).lastInsertRowid };
  if (!run(`UPDATE google_forms SET title = ?, description = ?, url = ?, version = version + 1
      WHERE id = ? AND version = ?`, ...fields, id, version(data.version)).changes) {
    fail(409, 'Odkaz se mezitím změnil. Otevři formulář znovu.');
  }
  return { id };
}

export function removePoll(id, user, expectedVersion) {
  const previous = get('SELECT created_by FROM google_forms WHERE id = ?', id);
  if (!previous) fail(404, 'Formulář už není v Maturáku.');
  if (!canManage(user, previous.created_by)) fail(403, 'Tato role nemůže tento formulář odebrat.');
  if (!run('DELETE FROM google_forms WHERE id = ? AND version = ?', id, version(expectedVersion)).changes) {
    fail(409, 'Odkaz se mezitím změnil. Obnov seznam a zkus to znovu.');
  }
  return { id };
}
