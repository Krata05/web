import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { database, demo } from './config.mjs';

// Ukázka používá vlastní databázi v paměti.
if (!demo) mkdirSync(dirname(database), { recursive: true, mode: 0o700 });
export const db = new DatabaseSync(demo ? ':memory:' : database, { timeout: 5000 });
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS members (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE COLLATE NOCASE,
    role TEXT NOT NULL CHECK (role IN ('admin','member')), password TEXT,
    must_change INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS workspace_founder (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    member_id INTEGER NOT NULL UNIQUE REFERENCES members(id)
  );
  CREATE INDEX IF NOT EXISTS sessions_member ON sessions(member_id);
  CREATE TABLE IF NOT EXISTS teams (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT NOT NULL, color TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS team_members (
    team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    member_id INTEGER NOT NULL REFERENCES members(id), PRIMARY KEY (team_id, member_id)
  );
  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT NOT NULL,
    status TEXT NOT NULL, priority TEXT NOT NULL, due TEXT, scheduled TEXT
  );
  CREATE TABLE IF NOT EXISTS task_members (
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    member_id INTEGER NOT NULL REFERENCES members(id), PRIMARY KEY (task_id, member_id)
  );
  CREATE TABLE IF NOT EXISTS task_teams (
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE, PRIMARY KEY (task_id, team_id)
  );
  CREATE TABLE IF NOT EXISTS checklist_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    title TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1))
  );
  CREATE INDEX IF NOT EXISTS checklist_task ON checklist_items(task_id);
  CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY, task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    member_id INTEGER NOT NULL REFERENCES members(id), body TEXT NOT NULL, created INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS comments_task ON comments(task_id);
  CREATE TABLE IF NOT EXISTS roles (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, overview INTEGER NOT NULL,
    tasks INTEGER NOT NULL, calendar INTEGER NOT NULL, directory INTEGER NOT NULL,
    comments INTEGER NOT NULL, taskScope TEXT NOT NULL CHECK (taskScope IN ('assigned','all')),
    teamScope TEXT NOT NULL CHECK (teamScope IN ('none','related','all'))
  );
  CREATE TABLE IF NOT EXISTS onedrive (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1), driveId TEXT NOT NULL,
    folderId TEXT NOT NULL, refresh TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS onedrive_backup (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1), last_day TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS attachments (
    id TEXT PRIMARY KEY, taskId INTEGER NOT NULL REFERENCES tasks(id) ON DELETE RESTRICT,
    uploader INTEGER NOT NULL REFERENCES members(id),
    name TEXT NOT NULL, size INTEGER NOT NULL, driveId TEXT NOT NULL, itemId TEXT NOT NULL,
    created INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS attachments_task ON attachments(taskId);
  CREATE TABLE IF NOT EXISTS team_attachments (
    id TEXT PRIMARY KEY, teamId INTEGER NOT NULL REFERENCES teams(id) ON DELETE RESTRICT,
    uploader INTEGER NOT NULL REFERENCES members(id),
    name TEXT NOT NULL, size INTEGER NOT NULL, driveId TEXT NOT NULL, itemId TEXT NOT NULL,
    created INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS attachments_team ON team_attachments(teamId);
  CREATE TABLE IF NOT EXISTS event_settings (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    name TEXT NOT NULL, date TEXT, venue TEXT NOT NULL, theme TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS budget_settings (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    expenseLimit INTEGER CHECK (expenseLimit >= 0),
    version INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS budget_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, category TEXT NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('income', 'expense')), date TEXT,
    planned INTEGER NOT NULL CHECK (planned >= 0), actual INTEGER CHECK (actual >= 0),
    note TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS calendar_subscriptions (
    member_id INTEGER PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE
  );
  CREATE TABLE IF NOT EXISTS google_forms (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT NOT NULL, url TEXT NOT NULL,
    created_by INTEGER NOT NULL REFERENCES members(id), version INTEGER NOT NULL DEFAULT 1
  );
`);

export const run = (sql, ...args) => db.prepare(sql).run(...args);
export const get = (sql, ...args) => db.prepare(sql).get(...args);
export const all = (sql, ...args) => db.prepare(sql).all(...args);
// Výchozí hodnoty zachovávají možnosti, které členové měli před rozšířením rolí.
export const roleOptions = {
  checklists: 1, files: 1, changeStatus: 1, editChecklist: 1, postComments: 1, uploadFiles: 1,
  removeOwnFiles: 1, createGroupTasks: 1, editOwnGroupTasks: 1, budget: 0, editBudget: 0,
  viewDirectTasks: 1, viewTeamTasks: 1, showTaskDeadlines: 1, showTaskSchedule: 1,
  changeVisibleStatus: 0, editTaskDates: 1, editTaskPriority: 1, setTaskOwner: 1, reassignGroupTasks: 1,
  deleteOwnGroupTasks: 0, fileOverview: 1, downloadFiles: 1, removeOtherFiles: 0,
  createGroups: 0, editGroups: 0, editGroupMembers: 0, deleteGroups: 0, viewMemberEmails: 0, editEvent: 0,
  calendarExport: 0, polls: 0, createPolls: 0, managePolls: 0,
  groupFiles: 0, downloadGroupFiles: 0, uploadGroupFiles: 0, removeOwnGroupFiles: 0, removeOtherGroupFiles: 0
};
// Při rozdělení existujícího práva začnou nové volby se stejnou hodnotou.
export const splitRoleOptions = {
  completeChecklist: 'editChecklist', addChecklist: 'editChecklist', deleteChecklist: 'editChecklist',
  createBudget: 'editBudget', deleteBudget: 'editBudget', setBudgetLimit: 'editBudget'
};
export function transaction(write) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = write();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

// Stávajícím databázím doplníme jen chybějící sloupce a výchozí roli.
transaction(() => {
  const memberColumns = new Set(all('PRAGMA table_info(members)').map(column => column.name));
  if (!memberColumns.has('custom_role')) {
    // Vlastní role navazuje na původní typ členského účtu.
    db.exec('ALTER TABLE members ADD COLUMN custom_role TEXT REFERENCES roles(id)');
  }
  if (!memberColumns.has('deleted_at')) {
    db.exec('ALTER TABLE members ADD COLUMN deleted_at INTEGER');
  }
  run(`INSERT OR IGNORE INTO workspace_founder(singleton, member_id)
    SELECT 1, id FROM members WHERE role = 'admin' AND active = 1 AND password IS NOT NULL AND deleted_at IS NULL
    ORDER BY id LIMIT 1`);
  const taskColumns = new Set(all('PRAGMA table_info(tasks)').map(column => column.name));
  if (!taskColumns.has('owner_id')) {
    db.exec('ALTER TABLE tasks ADD COLUMN owner_id INTEGER REFERENCES members(id)');
  }
  if (!taskColumns.has('created_by')) {
    db.exec('ALTER TABLE tasks ADD COLUMN created_by INTEGER REFERENCES members(id)');
  }
  if (!taskColumns.has('calendar_updated_at')) {
    db.exec('ALTER TABLE tasks ADD COLUMN calendar_updated_at INTEGER NOT NULL DEFAULT 0');
  }
  if (!all('PRAGMA table_info(event_settings)').some(column => column.name === 'calendar_updated_at')) {
    db.exec('ALTER TABLE event_settings ADD COLUMN calendar_updated_at INTEGER NOT NULL DEFAULT 0');
  }
  if (!all('PRAGMA table_info(budget_entries)').some(column => column.name === 'paymentStatus')) {
    db.exec(`ALTER TABLE budget_entries ADD COLUMN paymentStatus TEXT NOT NULL DEFAULT 'pending'
      CHECK (paymentStatus IN ('pending', 'paid') AND (paymentStatus != 'paid' OR actual IS NOT NULL));
      UPDATE budget_entries SET paymentStatus = 'paid' WHERE actual IS NOT NULL AND actual >= planned`);
  }
  if (!all('PRAGMA table_info(team_members)').some(column => column.name === 'can_assign')) {
    db.exec('ALTER TABLE team_members ADD COLUMN can_assign INTEGER NOT NULL DEFAULT 0 CHECK (can_assign IN (0, 1))');
  }
  const roleColumns = new Set(all('PRAGMA table_info(roles)').map(column => column.name));
  if (!roleColumns.has('color')) db.exec("ALTER TABLE roles ADD COLUMN color TEXT NOT NULL DEFAULT 'violet'");
  if (!roleColumns.has('version')) db.exec('ALTER TABLE roles ADD COLUMN version INTEGER NOT NULL DEFAULT 1');
  for (const [key, defaultValue] of Object.entries(roleOptions)) {
    if (!roleColumns.has(key)) {
      db.exec(`ALTER TABLE roles ADD COLUMN ${key} INTEGER NOT NULL DEFAULT ${defaultValue} CHECK (${key} IN (0, 1))`);
    }
  }
  for (const [key, source] of Object.entries(splitRoleOptions)) {
    if (!roleColumns.has(key)) {
      db.exec(`ALTER TABLE roles ADD COLUMN ${key} INTEGER NOT NULL DEFAULT ${roleOptions[source]} CHECK (${key} IN (0, 1));
        UPDATE roles SET ${key} = ${source}`);
    }
  }
  run(`INSERT OR IGNORE INTO roles (id, name, overview, tasks, calendar, directory, comments, taskScope, teamScope)
       VALUES ('member', 'Člen', 1, 1, 1, 0, 1, 'assigned', 'related')`);
  if (!roleColumns.has('polls')) run("UPDATE roles SET polls = 1 WHERE id = 'member'");
  if (!roleColumns.has('groupFiles')) {
    run(`UPDATE roles SET groupFiles = 1, downloadGroupFiles = 1, uploadGroupFiles = 1, removeOwnGroupFiles = 1
      WHERE id = 'member' AND teamScope != 'none'`);
  }
  run("INSERT OR IGNORE INTO event_settings (singleton, name, venue, theme) VALUES (1, 'Maturitní ples', '', 'violet')");
  run('INSERT OR IGNORE INTO budget_settings (singleton) VALUES (1)');
});
