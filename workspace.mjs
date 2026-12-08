import { randomBytes } from 'node:crypto';
import { all, get, roleOptions, run, splitRoleOptions, transaction } from './database.mjs';
import { fail } from './http.mjs';
import { toggleRolePermissions, validRolePermissions } from './public/role-policy.js';

const effectiveRole = 'COALESCE(custom_role, role) AS role';
export const memberFields = `id, name, email, ${effectiveRole}, active, password IS NOT NULL AS hasAccount,
  must_change AS mustChange, EXISTS (SELECT 1 FROM workspace_founder WHERE member_id = members.id) AS isFounder`;
const permissions = ['overview', 'tasks', 'calendar', 'directory', 'comments'];
const extraPermissions = [...Object.keys(roleOptions), ...Object.keys(splitRoleOptions)];
const roleColumns = ['name', 'color', ...permissions, 'taskScope', 'teamScope', ...extraPermissions];
export const adminRole = { id: 'admin', name: 'Správce', color: 'violet', overview: 1, tasks: 1, calendar: 1,
  directory: 1, comments: 1, taskScope: 'all', teamScope: 'all',
  ...Object.fromEntries(extraPermissions.map(key => [key, 1])) };
export const statuses = ['todo', 'doing', 'done'];
const priorities = ['normal', 'high'];
const colors = ['violet', 'mint', 'peach', 'blue', 'rose', 'red', 'amber', 'lime', 'teal', 'sky', 'indigo', 'slate'];
export function field(value, max, label, required = false) {
  const clean = typeof value === 'string' ? value.trim() : '';
  if ((required && !clean) || clean.length > max) fail(400, `Zkontrolujte pole „${label}“.`);
  return clean;
}

export function email(value) {
  const clean = field(value, 254, 'E-mail').toLowerCase();
  if (clean && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) fail(400, 'Zadejte platný e-mail.');
  return clean || null;
}

export function checkEmail(address, ignoreId = 0) {
  if (address && get('SELECT id FROM members WHERE email = ? AND id != ?', address, ignoreId)) {
    fail(409, 'Tento e-mail už používá jiný člen.');
  }
}

export function option(value, options, label) {
  if (!options.includes(value)) fail(400, `Zkontrolujte pole „${label}“.`);
  return value;
}

export function date(value) {
  if (!value) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(400, 'Zadejte platné datum.');
  const parsed = new Date(value);
  if (Number.isNaN(+parsed) || parsed.toISOString().slice(0, 10) !== value) fail(400, 'Zadejte platné datum.');
  return value;
}

export function version(value) {
  if (!Number.isSafeInteger(value) || value < 1) fail(400, 'Chybí platná verze záznamu.');
  return value;
}

export function saveEvent(data) {
  const updated = run(`UPDATE event_settings SET name = ?, date = ?, venue = ?, theme = ?, version = version + 1, calendar_updated_at = ?
    WHERE singleton = 1 AND version = ?`, field(data.name, 80, 'Název plesu', true), date(data.date),
  field(data.venue, 120, 'Místo konání'), option(data.theme, ['violet', 'blue', 'green'], 'Barevný motiv'), Date.now(), version(data.version));
  if (!updated.changes) fail(409, 'Nastavení se mezitím změnilo. Otevřete formulář znovu.');
  return { ok: true };
}

function ids(value, table) {
  if (!Array.isArray(value) || value.length > 500) fail(400, 'Zkontrolujte přiřazení.');
  const available = table === 'members' ? ' AND deleted_at IS NULL' : '';
  return [...new Set(value)].map(id => {
    if (!Number.isSafeInteger(id) || !get(`SELECT id FROM ${table} WHERE id = ?${available}`, id)) {
      fail(400, 'Vybraný člen nebo skupina už neexistuje.');
    }
    return id;
  });
}

// Jednotná podmínka přiřazení pro detail úkolu, přehled a přílohy.
const directlyAssigned = `(tasks.owner_id IS ? OR EXISTS
  (SELECT 1 FROM task_members WHERE task_id = tasks.id AND member_id = ?))`;
const assignedThroughTeam = `EXISTS (SELECT 1 FROM task_teams JOIN team_members USING (team_id)
  WHERE task_id = tasks.id AND member_id = ?)`;
const assignedTask = `(${directlyAssigned} OR ${assignedThroughTeam})`;
const visibleTask = `(? = 'all' OR (? = 1 AND ${directlyAssigned}) OR (? = 1 AND ${assignedThroughTeam}))`;
const taskVisibility = user => [
  user.access.taskScope, user.access.viewDirectTasks, user.id, user.id, user.access.viewTeamTasks, user.id
];

function termsInCalendar(tasks, access) {
  return tasks.map(({ id, title, due, scheduled, calendar_updated_at }) => ({
    id, title, updatedAt: calendar_updated_at,
    due: access.showTaskDeadlines ? due : null, scheduled: access.showTaskSchedule ? scheduled : null
  })).filter(task => task.due || task.scheduled);
}

function eventSettings() {
  return get('SELECT name, date, venue, theme, version, calendar_updated_at AS updatedAt FROM event_settings WHERE singleton = 1');
}

export function readCalendar(user) {
  const tasks = all(`SELECT id, title, due, scheduled, calendar_updated_at FROM tasks WHERE
    (due IS NOT NULL OR scheduled IS NOT NULL) AND ${visibleTask} ORDER BY id`, ...taskVisibility(user));
  return { event: eventSettings(), tasks: termsInCalendar(tasks, user.access) };
}

export function taskAccess(taskId, user) {
  if (!user.access.tasks) return null;
  return get(`SELECT ${assignedTask} AS assignedToMe, tasks.created_by FROM tasks WHERE id = ? AND ${visibleTask}`,
    user.id, user.id, user.id, taskId, ...taskVisibility(user)) || null;
}

export function canContribute(user, task, permission) {
  return Boolean(user.access[permission] && (user.role === 'admin' || task.assignedToMe));
}

function taskAssignmentGrants(user) {
  return new Set(user.access.tasks && (user.access.createGroupTasks || user.access.editOwnGroupTasks || user.access.deleteOwnGroupTasks) ?
    all('SELECT team_id FROM team_members WHERE member_id = ? AND can_assign = 1', user.id).map(link => link.team_id) : []);
}

function ownsGroupTask(task, teams, user, grants) {
  return task.created_by === user.id && teams.length > 0 && teams.every(team => grants.has(team));
}

export function canChangeTaskStatus(user, task) {
  return Boolean(user.access.changeStatus && (user.access.changeVisibleStatus || canContribute(user, task, 'changeStatus')));
}

export function canDeleteTask(user, task, id) {
  if (user.role === 'admin') return true;
  return Boolean(user.access.deleteOwnGroupTasks && ownsGroupTask(task, taskTeamIds(id), user, taskAssignmentGrants(user)));
}

const taskTeamIds = id => all('SELECT team_id FROM task_teams WHERE task_id = ?', id).map(row => row.team_id);

function managesTeam(user, isMember, permission) {
  return user.role === 'admin' || (user.access[permission] && user.access.teamScope !== 'none' &&
    (permission !== 'editGroupMembers' || user.access.directory) &&
    (user.access.teamScope === 'all' || isMember));
}

export function canManageTeam(user, id, permission) {
  return managesTeam(user, Boolean(get('SELECT 1 FROM team_members WHERE team_id = ? AND member_id = ?', id, user.id)), permission);
}

const teamFileMembership = `EXISTS (SELECT 1 FROM team_members WHERE team_id = teams.id AND member_id = ?)`;

export function teamFileAccess(id, user) {
  const scope = user.access.teamScope;
  if (scope === 'none') return null;
  const team = get(`SELECT ${teamFileMembership} AS assignedToMe
    FROM teams WHERE id = ?`, user.id, id);
  return team && (scope === 'all' || team.assignedToMe) ? team : null;
}

export function overviewFiles(user) {
  const { access } = user;
  if (!access.tasks || !access.files || !access.fileOverview) fail(403, 'Tato role nemá přístup k přehledu souborů.');
  const taskFiles = all(`SELECT attachments.id, attachments.name, size, created, taskId, tasks.title AS taskTitle
    FROM attachments JOIN tasks ON tasks.id = attachments.taskId
    WHERE ${visibleTask}`, ...taskVisibility(user));
  const groupFiles = access.groupFiles && access.teamScope !== 'none' ?
    all(`SELECT team_attachments.id, team_attachments.name, size, created, teamId, teams.name AS teamName
      FROM team_attachments JOIN teams ON teams.id = team_attachments.teamId
      WHERE (? = 'all' OR ${teamFileMembership})`, access.teamScope, user.id) : [];
  return [...taskFiles, ...groupFiles].sort((a, b) => b.created - a.created || a.id.localeCompare(b.id));
}

export function workspace(user, storage) {
  const admin = user.role === 'admin';
  const access = user.access;
  const memberships = all('SELECT * FROM team_members');
  const grants = admin ? new Set() : taskAssignmentGrants(user);
  const taskCreationTeams = (access.createGroupTasks || access.editOwnGroupTasks) && grants.size ? all('SELECT id, name FROM teams ORDER BY name')
    .filter(team => grants.has(team.id))
    .map(team => ({ ...team, members: memberships.filter(link => link.team_id === team.id).map(link => link.member_id) })) : [];
  const myTeams = new Set(memberships.filter(link => link.member_id === user.id).map(link => link.team_id));
  const scopedTasks = access.tasks || access.calendar ?
    all(`SELECT *, ${assignedTask} AS assignedToMe,
      ${directlyAssigned} AS directlyAssignedToMe, ${assignedThroughTeam} AS assignedThroughMyTeam,
      (SELECT COUNT(*) FROM comments WHERE task_id = tasks.id) AS commentCount,
      (SELECT COUNT(*) FROM attachments WHERE taskId = tasks.id) AS attachmentCount
      FROM tasks WHERE ${visibleTask} ORDER BY due IS NULL, due, id DESC`,
      user.id, user.id, user.id, user.id, user.id, user.id, ...taskVisibility(user)) : [];
  const calendarTasks = access.calendar ? termsInCalendar(scopedTasks, access) : [];
  const taskTeams = access.tasks ? all('SELECT * FROM task_teams') : [];
  const assignedIds = new Set(scopedTasks.filter(task => task.assignedToMe).map(task => task.id));
  const relatedTeams = new Set(taskTeams.filter(link => assignedIds.has(link.task_id)).map(link => link.team_id));
  const teams = access.teamScope === 'none' ? [] : all('SELECT * FROM teams ORDER BY name')
    .filter(team => access.teamScope === 'all' || myTeams.has(team.id) || relatedTeams.has(team.id))
    .map(team => {
      const links = memberships.filter(link => link.team_id === team.id);
      const mine = myTeams.has(team.id);
      return { ...team, members: links.map(link => link.member_id),
        canEdit: Boolean(managesTeam(user, mine, 'editGroups')),
        canEditMembers: Boolean(managesTeam(user, mine, 'editGroupMembers')),
        canDelete: Boolean(managesTeam(user, mine, 'deleteGroups')),
        ...(admin ? { assigners: links.filter(link => link.can_assign).map(link => link.member_id) } : {}) };
    });
  const teamIds = new Set(teams.map(team => team.id));
  const taskMembers = access.tasks ? all('SELECT * FROM task_members') : [];
  const checklistCounts = new Map((access.tasks && access.checklists ?
    all('SELECT task_id, COUNT(*) AS total, SUM(done) AS done FROM checklist_items GROUP BY task_id') : [])
    .map(({ task_id, total, done }) => [task_id, { total, done }]));
  const tasks = access.tasks ? scopedTasks.map(task => {
    const groups = taskTeams.filter(link => link.task_id === task.id).map(link => link.team_id);
    const ownGroupTask = ownsGroupTask(task, groups, user, grants);
    const canEdit = admin || Boolean(access.editOwnGroupTasks && ownGroupTask);
    const canDelete = admin || Boolean(access.deleteOwnGroupTasks && ownGroupTask);
    return {
      ...task, canEdit, canChangeStatus: canChangeTaskStatus(user, task),
      canDelete, hasAttachments: Boolean((canDelete || access.files) && task.attachmentCount),
      commentCount: access.comments ? task.commentCount : 0,
      attachmentCount: access.files ? task.attachmentCount : 0,
      checklist: access.checklists ? checklistCounts.get(task.id) || { total: 0, done: 0 } : null,
      members: taskMembers.filter(link => link.task_id === task.id).map(link => link.member_id),
      teams: groups.filter(group => teamIds.has(group) || canEdit)
    };
  }) : [];
  const visibleMembers = new Set([user.id, ...teams.flatMap(team => team.members),
    ...taskCreationTeams.flatMap(team => team.members), ...tasks.flatMap(task => [task.owner_id, task.created_by, ...task.members])]);
  const members = admin ? all(`SELECT ${memberFields} FROM members WHERE deleted_at IS NULL ORDER BY active DESC, name`) :
    all(`SELECT id, name, active ${access.directory && access.viewMemberEmails ? ', CASE WHEN active = 1 THEN email END AS email' : ''}
      FROM members WHERE deleted_at IS NULL ORDER BY name`).filter(member => visibleMembers.has(member.id) || (access.directory && member.active));
  const visibleAuthors = new Set(tasks.map(task => task.created_by));
  const historicalAuthors = visibleAuthors.size ? all('SELECT id, name FROM members WHERE deleted_at IS NOT NULL')
    .filter(member => visibleAuthors.has(member.id)) : [];
  const event = eventSettings();
  return { user, tasks, calendarTasks, teams, members, historicalAuthors, taskCreationTeams, storage, event,
    roles: admin ? [adminRole, ...all("SELECT * FROM roles ORDER BY id != 'member', name")] : [] };
}

export function saveRole(data, id) {
  const previous = id && get('SELECT * FROM roles WHERE id = ?', id);
  if (id && !previous) fail(404, 'Role není dostupná k úpravě.');
  const name = field(data.name, 80, 'Název role', true);
  const color = Object.hasOwn(data, 'color') ? option(data.color, colors, 'Barva role') : previous?.color ?? 'violet';
  const fields = [name, color, ...permissions.map(key => Number(data[key] === true)),
    option(data.taskScope, ['assigned', 'all'], 'Rozsah úkolů'),
    option(data.teamScope, ['none', 'related', 'all'], 'Skupiny'),
    ...Object.entries(roleOptions).map(([key, defaultValue]) =>
      Object.hasOwn(data, key) ? Number(data[key] === true) : previous?.[key] ?? defaultValue),
    ...Object.entries(splitRoleOptions).map(([key, source]) => {
      if (Object.hasOwn(data, key)) return Number(data[key] === true);
      return previous?.[key] ?? (Object.hasOwn(data, source) ? Number(data[source] === true) : roleOptions[source]);
    })];
  const raw = Object.fromEntries(roleColumns.map((key, index) => [key, fields[index]]));
  const keys = [...permissions, ...extraPermissions];
  const enabled = keys.filter(key => data[key] === true && !previous?.[key]);
  const disabled = keys.filter(key => data[key] === false && previous?.[key]);
  const withDependencies = toggleRolePermissions(raw, enabled, true);
  let validatedRole = toggleRolePermissions(withDependencies, disabled, false);
  if (previous && data.teamScope === 'none' && previous.teamScope !== 'none') {
    validatedRole = validRolePermissions({ ...validatedRole, teamScope: 'none' });
  }
  const values = roleColumns.map(key => validatedRole[key]);
  if (id) {
    const expected = Object.hasOwn(data, 'version') ? version(data.version) : previous.version;
    const updated = run(`UPDATE roles SET ${roleColumns.map(key => `${key} = ?`).join(', ')}, version = version + 1
      WHERE id = ? AND version = ?`, ...values, id, expected);
    if (!updated.changes) fail(409, 'Roli mezitím někdo upravil. Načtěte její aktuální nastavení.');
    return { id };
  }
  const newId = `role-${randomBytes(12).toString('hex')}`;
  run(`INSERT INTO roles (id, ${roleColumns.join(', ')}) VALUES (?, ${roleColumns.map(() => '?').join(', ')})`, newId, ...values);
  return { id: newId };
}

export function changeMemberRole(id, { role, previousRole }) {
  if (typeof role !== 'string' || role === 'admin' || !get('SELECT id FROM roles WHERE id = ?', role)) {
    fail(400, 'Vyberte platnou členskou roli.');
  }
  const member = get('SELECT role FROM members WHERE id = ? AND deleted_at IS NULL', id);
  if (!member) fail(404, 'Člen už neexistuje.');
  if (member.role === 'admin') fail(403, 'Roli správce upravíte v sekci Členové.');
  const updated = run(`UPDATE members SET custom_role = ?
    WHERE id = ? AND role = 'member' AND deleted_at IS NULL AND COALESCE(custom_role, role) = ?`,
  role === 'member' ? null : role, id, typeof previousRole === 'string' ? previousRole : null);
  if (!updated.changes) fail(409, 'Člen mezitím dostal jinou roli. Načtěte aktuální seznam.');
  return { id };
}

export function deleteRole(id, replacement) {
  if (id === 'admin' || id === 'member') fail(400, 'Vestavěnou roli nelze smazat.');
  return transaction(() => {
    if (!get('SELECT id FROM roles WHERE id = ?', id)) fail(404, 'Role už neexistuje.');
    const assigned = get('SELECT COUNT(*) AS count FROM members WHERE custom_role = ?', id).count;
    const hasReplacement = replacement !== undefined && replacement !== '';
    if (assigned && !hasReplacement) fail(409, 'Tuto roli používají členové. Otevřete potvrzení znovu a vyberte náhradní roli.');
    if (hasReplacement && (typeof replacement !== 'string' || replacement === id ||
        replacement === 'admin' || !get('SELECT id FROM roles WHERE id = ?', replacement))) {
      fail(400, 'Vyberte platnou náhradní roli.');
    }
    if (assigned) run('UPDATE members SET custom_role = ? WHERE custom_role = ?', replacement === 'member' ? null : replacement, id);
    run('DELETE FROM roles WHERE id = ?', id);
    return { reassigned: assigned };
  });
}

export function protectFounderAccount(id, user) {
  if (!user.isFounder && get('SELECT 1 FROM workspace_founder WHERE member_id = ?', id)) {
    fail(403, 'Účet zakladatele může spravovat pouze jeho vlastník.');
  }
}

export function saveMember(data, id, user) {
  if (id) protectFounderAccount(id, user);
  const name = field(data.name, 100, 'Jméno', true);
  const address = email(data.email);
  const role = data.role;
  if (typeof role !== 'string' || (role !== 'admin' && !get('SELECT id FROM roles WHERE id = ?', role))) {
    fail(400, 'Vyberte existující roli.');
  }
  const accountType = role === 'admin' ? 'admin' : 'member';
  const customRole = role === accountType ? null : role;
  const member = id && get('SELECT * FROM members WHERE id = ? AND deleted_at IS NULL', id);
  const active = data.active === false ? 0 : 1;
  if (id && !member) fail(404, 'Člen už neexistuje.');
  if (member && id === user.id && (!active || role !== 'admin')) fail(400, 'Vlastní účet správce musí zůstat aktivní.');
  if (member?.password && !address) fail(400, 'Účet vyžaduje e-mail.');
  checkEmail(address, id);
  return transaction(() => {
    if (!id) return { id: run('INSERT INTO members(name, email, role, active, custom_role) VALUES (?, ?, ?, ?, ?)',
      name, address, accountType, active, customRole).lastInsertRowid };
    const updated = run(`UPDATE members SET name = ?, email = ?, role = ?, active = ?, custom_role = ?
      WHERE id = ? AND deleted_at IS NULL`, name, address, accountType, active, customRole, id);
    if (!updated.changes) fail(404, 'Člen už neexistuje.');
    if (!active || accountType !== member.role || address !== member.email) {
      run('DELETE FROM sessions WHERE member_id = ?', id);
      run('DELETE FROM calendar_subscriptions WHERE member_id = ?', id);
    }
    return { id };
  });
}

export function deleteMember(id, user) {
  protectFounderAccount(id, user);
  if (id === user.id) fail(400, 'Vlastní účet správce tady smazat nejde.');
  return transaction(() => {
    // Původní jméno a ID zachovávají autorství úkolů, komentářů a příloh.
    const removed = run(`UPDATE members SET deleted_at = ?, active = 0, email = NULL, password = NULL,
      must_change = 0, custom_role = NULL WHERE id = ? AND deleted_at IS NULL`, Date.now(), id);
    if (!removed.changes) fail(404, 'Člen už neexistuje.');
    run('DELETE FROM sessions WHERE member_id = ?', id);
    run('DELETE FROM calendar_subscriptions WHERE member_id = ?', id);
    run('DELETE FROM team_members WHERE member_id = ?', id);
    run('DELETE FROM task_members WHERE member_id = ?', id);
    run('UPDATE tasks SET owner_id = NULL WHERE owner_id = ?', id);
    return { ok: true };
  });
}

export function saveTeam(data, id = 0) {
  const fields = [field(data.name, 100, 'Název', true), field(data.description, 1000, 'Popis'),
    option(data.color, colors, 'Barva')];
  const members = ids(data.members, 'members');
  if (id && !get('SELECT id FROM teams WHERE id = ?', id)) fail(404, 'Skupina už neexistuje.');
  return transaction(() => {
    const assigners = new Set(Object.hasOwn(data, 'assigners') ? ids(data.assigners, 'members') :
      all('SELECT member_id FROM team_members WHERE team_id = ? AND can_assign = 1', id).map(link => link.member_id)
        .filter(member => members.includes(member)));
    if ([...assigners].some(member => !members.includes(member))) {
      fail(400, 'Oprávnění zadávat úkoly můžete dát pouze členům skupiny.');
    }
    if (id) run('UPDATE teams SET name = ?, description = ?, color = ? WHERE id = ?', ...fields, id);
    else id = run('INSERT INTO teams(name, description, color) VALUES (?, ?, ?)', ...fields).lastInsertRowid;
    run('DELETE FROM team_members WHERE team_id = ?', id);
    for (const member of members) run('INSERT INTO team_members(team_id, member_id, can_assign) VALUES (?, ?, ?)',
      id, member, Number(assigners.has(member)));
    return { id };
  });
}

export function saveManagedTeam(data, id, user) {
  if (user.role === 'admin') return saveTeam(data, id);
  if (Object.hasOwn(data, 'assigners')) fail(403, 'Zadavatele úkolů ve skupině nastavuje správce.');
  if (!id) {
    if (!user.access.createGroups || user.access.teamScope === 'none') fail(403, 'Tato role nemůže zakládat skupiny.');
    return saveTeam({ ...data, members: [user.id] });
  }
  const canEdit = canManageTeam(user, id, 'editGroups');
  const canEditMembers = canManageTeam(user, id, 'editGroupMembers');
  if (!canEdit && !canEditMembers) fail(403, 'Tato role nemůže upravovat tuto skupinu.');
  const previous = get('SELECT name, description, color FROM teams WHERE id = ?', id);
  if (!previous) fail(404, 'Skupina už neexistuje.');
  const currentMembers = all('SELECT member_id FROM team_members WHERE team_id = ?', id).map(row => row.member_id);
  const members = Object.hasOwn(data, 'members') ? ids(data.members, 'members') : currentMembers;
  for (const key of ['name', 'description', 'color']) {
    if (!canEdit && Object.hasOwn(data, key) && data[key] !== previous[key]) fail(403, 'Tato role nemůže měnit údaje skupiny.');
  }
  if (!canEditMembers && !sameMembers(currentMembers, members)) fail(403, 'Tato role nemůže měnit členy skupiny.');
  if (members.some(member => !currentMembers.includes(member) && !get('SELECT 1 FROM members WHERE id = ? AND active = 1', member))) {
    fail(400, 'Přidat lze pouze aktivní členy.');
  }
  return saveTeam({ ...previous, ...(canEdit ? data : {}), members }, id);
}

function sameMembers(before, after) {
  return before.length === after.length && after.every(id => before.includes(id));
}

export function saveTask(data, id, user) {
  return transaction(() => {
    const previous = id ? get('SELECT * FROM tasks WHERE id = ?', id) : null;
    if (id && !previous) fail(404, 'Úkol už neexistuje.');
    const oldTeams = id ? taskTeamIds(id) : [];
    const oldMembers = id ? all('SELECT member_id FROM task_members WHERE task_id = ?', id).map(row => row.member_id) : [];
    const members = Object.hasOwn(data, 'members') ? ids(data.members, 'members') : oldMembers;
    const teams = Object.hasOwn(data, 'teams') ? ids(data.teams, 'teams') : oldTeams;
    const priority = Object.hasOwn(data, 'priority') ? option(data.priority, priorities, 'Priorita') : previous?.priority ?? 'normal';
    const due = Object.hasOwn(data, 'due') ? date(data.due) : previous?.due ?? null;
    const scheduled = Object.hasOwn(data, 'scheduled') ? date(data.scheduled) : previous?.scheduled ?? null;
    const fields = [field(data.title, 150, 'Název úkolu', true), field(data.description, 6000, 'Zadání'), priority, due, scheduled];
    const owner = Object.hasOwn(data, 'ownerId') ? data.ownerId : previous?.owner_id ?? null;
    if (owner !== null && (!Number.isSafeInteger(owner) ||
        !get('SELECT id FROM members WHERE id = ? AND (active = 1 OR id = ?)', owner, previous?.owner_id ?? null))) {
      fail(400, 'Vyberte aktivního člena jako odpovědnou osobu.');
    }
    const teamsChanged = !sameMembers(oldTeams, teams);
    const ownerChanged = owner !== (previous?.owner_id ?? null);
    // Zadavatel skupiny může použít pouze povolené skupiny a jejich aktivní členy.
    if (user.role !== 'admin') {
      if (!id && !user.access.createGroupTasks) fail(403, 'Tato role nemůže zadávat úkoly.');
      const grants = taskAssignmentGrants(user);
      if (!teams.length || teams.some(team => !grants.has(team))) fail(403, 'Vyberte skupiny, ve kterých smíte zadávat úkoly.');
      if (id && (!user.access.editOwnGroupTasks || !ownsGroupTask(previous, oldTeams, user, grants))) {
        fail(403, 'Můžete upravovat vlastní úkoly ve skupinách, ve kterých smíte zadávat.');
      }
      if (id && !user.access.reassignGroupTasks && (teamsChanged || !sameMembers(oldMembers, members))) {
        fail(403, 'Tato role nemůže měnit přiřazené skupiny ani řešitele.');
      }
      if (!user.access.setTaskOwner && ownerChanged) fail(403, 'Tato role nemůže měnit odpovědnou osobu.');
      if (!user.access.editTaskPriority && priority !== (previous?.priority ?? 'normal')) fail(403, 'Tato role nemůže měnit prioritu.');
      if (!user.access.editTaskDates && (due !== (previous?.due ?? null) || scheduled !== (previous?.scheduled ?? null))) {
        fail(403, 'Tato role nemůže měnit termíny úkolu.');
      }
      const eligible = new Set(teams.flatMap(team => all(`
        SELECT member_id FROM team_members JOIN members ON members.id = member_id
        WHERE team_id = ? AND active = 1`, team).map(link => link.member_id)));
      if ((owner !== null && (teamsChanged || ownerChanged) && !eligible.has(owner)) ||
          members.some(member => (teamsChanged || !oldMembers.includes(member)) && !eligible.has(member))) {
        fail(403, 'Přiřazujte úkol pouze aktivním členům vybraných skupin.');
      }
    } else if (owner !== null && teams.length && (teamsChanged || ownerChanged) &&
        !all('SELECT team_id FROM team_members WHERE member_id = ?', owner).some(link => teams.includes(link.team_id))) {
      fail(400, 'Odpovědná osoba musí být členem některé z vybraných skupin.');
    }
    const previousStatus = previous?.status ?? 'todo';
    const status = Object.hasOwn(data, 'status') ? option(data.status, statuses, 'Stav') : previousStatus;
    if (status !== previousStatus && user.role !== 'admin' && (!user.access.changeStatus ||
        (id && !canChangeTaskStatus(user, taskAccess(id, user))))) {
      fail(403, 'Tato role nemůže měnit stav úkolu.');
    }
    const updatedAt = !previous || previous.title !== fields[0] || previous.due !== due || previous.scheduled !== scheduled ?
      Date.now() : previous.calendar_updated_at;
    if (id) run(`UPDATE tasks SET title = ?, description = ?, priority = ?, due = ?, scheduled = ?, status = ?,
      owner_id = ?, calendar_updated_at = ? WHERE id = ?`, ...fields, status, owner, updatedAt, id);
    else id = run(`INSERT INTO tasks(title, description, priority, due, scheduled, status, owner_id, created_by, calendar_updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, ...fields, status, owner, user.id, updatedAt).lastInsertRowid;
    run('DELETE FROM task_members WHERE task_id = ?', id);
    run('DELETE FROM task_teams WHERE task_id = ?', id);
    for (const member of members) run('INSERT INTO task_members VALUES (?, ?)', id, member);
    for (const team of teams) run('INSERT INTO task_teams VALUES (?, ?)', id, team);
    if (!previous && Object.hasOwn(data, 'copyChecklistFrom')) {
      if (user.role !== 'admin' && (!user.access.checklists || !user.access.addChecklist)) fail(403, 'Tato role nemůže přidávat položky checklistu.');
      const source = data.copyChecklistFrom;
      if (!Number.isSafeInteger(source) || source === id || !taskAccess(source, user)) fail(404, 'Původní úkol už není dostupný.');
      run(`INSERT INTO checklist_items (task_id, title)
        SELECT ?, title FROM checklist_items WHERE task_id = ? ORDER BY id`, id, source);
    }
    return { id };
  });
}
