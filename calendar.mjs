import { createHash, randomBytes } from 'node:crypto';
import { activeMember } from './accounts.mjs';
import { origin } from './config.mjs';
import { get, run } from './database.mjs';
import { fail } from './http.mjs';
import { readCalendar } from './workspace.mjs';

const hash = token => createHash('sha256').update(token).digest('hex');
export const canExportCalendar = user => Boolean(user && !user.mustChange && user.access.calendar && user.access.calendarExport);

export function hasCalendarSubscription(id) {
  return Boolean(get('SELECT 1 FROM calendar_subscriptions WHERE member_id = ?', id));
}

export function createCalendarSubscription(id) {
  const token = randomBytes(32).toString('base64url');
  run(`INSERT INTO calendar_subscriptions (member_id, token_hash) VALUES (?, ?)
    ON CONFLICT(member_id) DO UPDATE SET token_hash = excluded.token_hash`, id, hash(token));
  return { url: new URL(`/api/calendar/feed/${token}.ics`, origin).href };
}

export function revokeCalendarSubscription(id) {
  run('DELETE FROM calendar_subscriptions WHERE member_id = ?', id);
  return { ok: true };
}

export function calendarSubscriber(token) {
  const entry = get('SELECT member_id FROM calendar_subscriptions WHERE token_hash = ?', hash(token));
  return entry && activeMember(entry.member_id);
}

function escapeText(value) {
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replaceAll('\\', '\\\\').replace(/\r\n|\r|\n/g, '\\n').replaceAll(',', '\\,').replaceAll(';', '\\;');
}

// iCalendar zalamuje dlouhé řádky po nejvýše 75 bajtech, bez dělení znaků UTF-8.
function foldLine(line) {
  if (Buffer.byteLength(line) <= 75) return line;
  let result = '';
  let bytes = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char);
    if (bytes + size > 75) {
      result += '\r\n ';
      bytes = 1;
    }
    result += char;
    bytes += size;
  }
  return result;
}

function eventLines(id, title, day, updatedAt, venue = '') {
  const stamp = new Date(updatedAt).toISOString().replaceAll('-', '').replaceAll(':', '').replace(/\.\d{3}Z$/, 'Z');
  return ['BEGIN:VEVENT', `UID:${id}@${origin.hostname}`, `DTSTAMP:${stamp}`, `LAST-MODIFIED:${stamp}`,
    `DTSTART;VALUE=DATE:${day.replaceAll('-', '')}`, `SUMMARY:${escapeText(title)}`,
    ...(venue ? [`LOCATION:${escapeText(venue)}`] : []), 'END:VEVENT'];
}

export function sendCalendar(req, res, user, download = false) {
  if (!canExportCalendar(user)) fail(download ? 403 : 404, 'Tento kalendář není dostupný.');
  const { event, tasks } = readCalendar(user);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Maturak//Kalendar//CS', 'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${escapeText(event.name)}`];
  if (event.date) lines.push(...eventLines('prom', event.name, event.date, event.updatedAt, event.venue));
  for (const task of tasks) {
    if (task.due) lines.push(...eventLines(`task-${task.id}-deadline`, `Deadline: ${task.title}`, task.due, task.updatedAt));
    if (task.scheduled) lines.push(...eventLines(`task-${task.id}-scheduled`, `Termín: ${task.title}`, task.scheduled, task.updatedAt));
  }
  lines.push('END:VCALENDAR');
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (download) res.setHeader('Content-Disposition', 'attachment; filename="maturak.ics"');
  res.end(req.method === 'HEAD' ? undefined : lines.map(foldLine).join('\r\n') + '\r\n');
}
