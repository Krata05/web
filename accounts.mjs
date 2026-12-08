import { createHash, randomBytes, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { passwordMailAvailable, sendTemporaryPassword } from './account-mail.mjs';
import { origin } from './config.mjs';
import { get, run, transaction } from './database.mjs';
import { fail } from './http.mjs';
import { adminRole, memberFields, protectFounderAccount } from './workspace.mjs';

const derive = promisify(scrypt);
export const randomPassword = () => randomBytes(18).toString('base64url');
const hashToken = token => createHash('sha256').update(token).digest('hex');
const sessionAge = 7 * 86400;
const cookieName = origin.protocol === 'https:' ? '__Host-maturak' : 'maturak';
const dummyHash = `missing:${scryptSync(randomPassword(), 'missing', 64).toString('hex')}`;

export async function passwordHash(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = await derive(password, salt, 64);
  return `${salt}:${hash.toString('hex')}`;
}

async function verifyPassword(password, hash) {
  const [salt, digest] = hash.split(':');
  return timingSafeEqual(await derive(password, salt, 64), Buffer.from(digest, 'hex'));
}

// Prohlížeč dostane náhodný token. V databázi zůstává pouze jeho hash.
function writeCookie(res, token, age) {
  const secure = origin.protocol === 'https:' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure}`);
}

export function signIn(res, id) {
  const token = randomBytes(32).toString('hex');
  run('DELETE FROM sessions WHERE expires <= ?', Date.now());
  run('INSERT INTO sessions VALUES (?, ?, ?)', hashToken(token), id, Date.now() + sessionAge * 1000);
  writeCookie(res, token, sessionAge);
}

export function getToken(req) {
  const pair = (req.headers.cookie || '').split('; ').find(part => part.startsWith(`${cookieName}=`));
  const raw = pair?.slice(cookieName.length + 1);
  return raw && /^[a-f0-9]{64}$/.test(raw) ? hashToken(raw) : '';
}

const attempts = new Map();
let activeChecks = 0;
export async function login(res, data) {
  const address = typeof data.email === 'string' ? data.email.trim().toLowerCase().slice(0, 254) : '';
  const password = typeof data.password === 'string' ? data.password : '';
  if (!address || !password || password.length > 128) fail(401, 'Nesprávný e-mail nebo heslo.');
  const now = Date.now();
  for (const [key, entry] of attempts) if (entry.until <= now) attempts.delete(key);
  const account = attempts.get(address) || { count: 0, until: now + 60_000 };
  if (account.count >= 8 || activeChecks >= 4 || attempts.size >= 3000) fail(429, 'Příliš mnoho pokusů. Zkuste to za minutu.');
  account.count++;
  attempts.set(address, account);
  const member = get('SELECT * FROM members WHERE email = ? AND active = 1', address);
  activeChecks++;
  let matches;
  try {
    matches = await verifyPassword(password, member?.password || dummyHash);
  } finally {
    activeChecks--;
  }
  const current = member && get('SELECT password, active FROM members WHERE id = ?', member.id);
  if (!matches || !member?.password || !current?.active || current.password !== member.password) {
    fail(401, 'Nesprávný e-mail nebo heslo.');
  }
  attempts.delete(address);
  signIn(res, member.id);
  return { ok: true };
}

export function currentUser(token) {
  const user = token && get(`SELECT ${memberFields} FROM members WHERE id = (
    SELECT member_id FROM sessions WHERE token = ? AND expires > ?
  ) AND active = 1 AND deleted_at IS NULL`, token, Date.now());
  return withAccess(user);
}

export function activeMember(id) {
  return withAccess(get(`SELECT ${memberFields} FROM members WHERE id = ? AND active = 1 AND deleted_at IS NULL`, id));
}

function withAccess(user) {
  if (!user) return null;
  const access = user.role === 'admin' ? adminRole : get('SELECT * FROM roles WHERE id = ?', user.role);
  return access ? { ...user, access } : null;
}

export function setTemporaryPassword(id, hash, expected) {
  transaction(() => {
    const updated = expected ? run(`UPDATE members SET password = ?, must_change = 1
      WHERE id = ? AND deleted_at IS NULL AND active = 1 AND email = ? AND password IS ?`, hash, id, expected.email, expected.password) :
      run('UPDATE members SET password = ?, must_change = 1 WHERE id = ? AND deleted_at IS NULL', hash, id);
    if (expected && !updated.changes) fail(409, 'E-mail byl předán, ale účet se mezitím změnil. Zkontroluj člena a pošli nové údaje.');
    if (!updated.changes) fail(404, 'Člen už neexistuje.');
    run('DELETE FROM sessions WHERE member_id = ?', id);
    run('DELETE FROM calendar_subscriptions WHERE member_id = ?', id);
  });
}

export function revokeAccount(id, user) {
  protectFounderAccount(id, user);
  if (id === user.id) fail(400, 'Vlastní účet správce tady zrušit nejde.');
  transaction(() => {
    const changed = run('UPDATE members SET password = NULL, must_change = 0 WHERE id = ? AND password IS NOT NULL', id);
    if (!changed.changes) fail(404, 'Přihlašovací účet už neexistuje.');
    run('DELETE FROM sessions WHERE member_id = ?', id);
    run('DELETE FROM calendar_subscriptions WHERE member_id = ?', id);
  });
  return { ok: true };
}


export function signOut(res, token) {
  run('DELETE FROM sessions WHERE token = ?', token);
  writeCookie(res, '', 0);
  return { ok: true };
}

// Po výpočtu nového hashe znovu ověříme relaci a původní heslo kvůli souběžným změnám účtu.
export async function changePassword(res, token, user, data) {
  if (!currentUser(token)) fail(401, 'Přihlaste se.');
  const old = data.current;
  const next = data.password;
  if (typeof old !== 'string' || old.length > 128 || typeof next !== 'string' || next.trim().length < 12 ||
      next.length > 128 || old === next) fail(400, 'Nové heslo musí být jiné a mít 12 až 128 znaků.');
  const record = get('SELECT password FROM members WHERE id = ?', user.id);
  if (!record.password || !await verifyPassword(old, record.password)) fail(400, 'Současné heslo nesouhlasí.');
  const hash = await passwordHash(next);
  if (!currentUser(token)) fail(401, 'Přihlaste se.');
  transaction(() => {
    const updated = run('UPDATE members SET password = ?, must_change = 0 WHERE id = ? AND password = ? AND active = 1',
      hash, user.id, record.password);
    if (!updated.changes) fail(409, 'Účet se mezitím změnil. Přihlaste se znovu.');
    run('DELETE FROM sessions WHERE member_id = ?', user.id);
    signIn(res, user.id);
  });
  return { ok: true };
}

export async function issueMemberPassword(token, user, id, method, data) {
  if (id === user.id) fail(400, 'Vlastní heslo změníte v nabídce Můj účet.');
  const password = randomPassword();
  const hash = await passwordHash(password);
  const admin = currentUser(token);
  if (admin?.role !== 'admin' || admin.mustChange) fail(403, 'Tuto změnu může provést správce.');
  protectFounderAccount(id, admin);
  const member = get('SELECT email, active, password IS NOT NULL AS hasAccount FROM members WHERE id = ? AND deleted_at IS NULL', id);
  if (!member) fail(404, 'Člen už neexistuje.');
  if (!member.email) fail(400, 'Člen musí mít vyplněný e-mail.');
  if (method === 'PATCH' && !member.hasAccount) fail(404, 'Přihlašovací účet už neexistuje.');
  if (data?.create === true && member.hasAccount) fail(409, 'Přihlašovací účet už existuje. Obnovte jeho heslo.');
  if (!member.active && !member.hasAccount) fail(400, 'Pro založení účtu člena nejdřív aktivujte.');
  setTemporaryPassword(id, hash);
  attempts.delete(member.email);
  return { email: member.email, password };
}

const pendingPasswordEmails = new Set();
export async function emailMemberPassword(token, user, { id, email, mode }) {
  if (!passwordMailAvailable) fail(503, 'Na serveru zatím chybí nastavení odesílání e-mailů.');
  if (!Number.isSafeInteger(id) || id < 1 || typeof email !== 'string' || !['create', 'reset'].includes(mode)) {
    fail(400, 'Vyber člena a způsob předání hesla.');
  }
  if (id === user.id) fail(400, 'Vlastní heslo změníš v nabídce Můj účet.');
  if (pendingPasswordEmails.has(id) || pendingPasswordEmails.size >= 3) fail(429, 'Právě se odesílají jiné údaje. Zkus to znovu.');
  pendingPasswordEmails.add(id);
  try {
    const password = randomPassword();
    const hash = await passwordHash(password);
    const admin = currentUser(token);
    if (!admin || admin.mustChange) fail(401, 'Přihlaste se.');
    if (admin.role !== 'admin') fail(403, 'Hesla může odesílat správce.');
    protectFounderAccount(id, admin);
    const member = get('SELECT email, password FROM members WHERE id = ? AND active = 1 AND deleted_at IS NULL', id);
    if (!member) fail(404, 'Aktivní člen už není dostupný.');
    if (!member.email || member.email !== email) fail(409, 'E-mail se změnil. Znovu vyber příjemce.');
    if (Boolean(member.password) !== (mode === 'reset')) fail(409, 'Stav účtu se změnil. Znovu vyber způsob předání.');
    await sendTemporaryPassword(member.email, password);
    setTemporaryPassword(id, hash, member);
    attempts.delete(member.email);
    return { id };
  } finally { pendingPasswordEmails.delete(id); }
}
