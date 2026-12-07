import { all, get, run } from './database.mjs';
import { fail } from './http.mjs';
import { date, field, option, version } from './workspace.mjs';

// Částky ukládáme v haléřích, aby se při sčítání nezaokrouhlovaly.
function money(value, label, optional = false) {
  const clean = typeof value === 'string' ? value.trim() : value;
  if (optional && (clean === '' || clean == null)) return null;
  const parts = typeof clean === 'string' && /^(\d{1,8})(?:[,.](\d{1,2}))?$/.exec(clean);
  if (!parts) fail(400, `Zadejte platnou částku v poli „${label}“.`);
  return Number(parts[1]) * 100 + Number((parts[2] || '').padEnd(2, '0'));
}

export function readBudget() {
  return {
    ...get('SELECT expenseLimit, version FROM budget_settings WHERE singleton = 1'),
    entries: all('SELECT * FROM budget_entries ORDER BY date IS NULL, date DESC, id DESC')
  };
}

export function saveBudgetLimit(data) {
  const result = run('UPDATE budget_settings SET expenseLimit = ?, version = version + 1 WHERE singleton = 1 AND version = ?',
    money(data.expenseLimit, 'Limit výdajů', true), version(data.version));
  if (!result.changes) fail(409, 'Limit se mezitím změnil. Otevřete formulář znovu.');
  return { ok: true };
}

export function saveBudgetEntry(data, id) {
  const planned = money(data.planned, 'Plánovaná částka');
  const actual = money(data.actual, 'Skutečná částka', true);
  const status = Object.hasOwn(data, 'paymentStatus') ? option(data.paymentStatus, ['pending', 'paid'], 'Stav platby') :
    actual !== null && actual >= planned ? 'paid' : 'pending';
  const fields = [field(data.title, 120, 'Název položky', true), field(data.category, 70, 'Kategorie', true),
    option(data.direction, ['income', 'expense'], 'Typ položky'), date(data.date), planned,
    actual ?? (status === 'paid' ? planned : null), field(data.note, 1000, 'Poznámka'), status];
  if (!id) {
    return { id: run(`INSERT INTO budget_entries (title, category, direction, date, planned, actual, note, paymentStatus)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, ...fields).lastInsertRowid };
  }
  const result = run(`UPDATE budget_entries SET title = ?, category = ?, direction = ?, date = ?,
    planned = ?, actual = ?, note = ?, paymentStatus = ?, version = version + 1 WHERE id = ? AND version = ?`, ...fields, id, version(data.version));
  if (!result.changes) fail(409, 'Položka se mezitím změnila nebo byla smazána. Otevřete přehled znovu.');
  return { id };
}

export function deleteBudgetEntry(id, data) {
  if (!run('DELETE FROM budget_entries WHERE id = ? AND version = ?', id, version(data.version)).changes) {
    fail(409, 'Položka se mezitím změnila nebo byla smazána. Otevřete přehled znovu.');
  }
  return { ok: true };
}

export function markBudgetPaid(id, data) {
  const result = run(`UPDATE budget_entries SET paymentStatus = 'paid', actual = COALESCE(actual, planned),
    version = version + 1 WHERE id = ? AND version = ?`, id, version(data.version));
  if (!result.changes) fail(409, 'Položka se mezitím změnila nebo byla smazána. Otevřete přehled znovu.');
  return { id };
}
