import { activeMember, changePassword, currentUser, emailMemberPassword, getToken, issueMemberPassword, login, revokeAccount, signIn, signOut } from './accounts.mjs';
import { passwordMailAvailable } from './account-mail.mjs';
import { beginOneDrive, handleAttachments, oneDriveCallback, storageStatus } from './attachments.mjs';
import { deleteBudgetEntry, markBudgetPaid, readBudget, saveBudgetEntry, saveBudgetLimit } from './budget.mjs';
import { calendarSubscriber, canExportCalendar, createCalendarSubscription, hasCalendarSubscription,
  revokeCalendarSubscription, sendCalendar } from './calendar.mjs';
import { demo, origin } from './config.mjs';
import { all, get, run } from './database.mjs';
import { body, fail } from './http.mjs';
import { readPolls, removePoll, resolveFormLink, savePoll } from './polls.mjs';
import { canChangeTaskStatus, canContribute, canDeleteTask, canManageTeam, changeMemberRole, deleteMember, deleteRole, field, option,
  overviewFiles, saveEvent, saveManagedTeam, saveMember, saveRole, saveTask, statuses, taskAccess, workspace } from './workspace.mjs';

function checklist(taskId, permissions) {
  return { items: all('SELECT id, title, done FROM checklist_items WHERE task_id = ? ORDER BY id', taskId),
    canContribute: Object.values(permissions).every(Boolean), ...permissions };
}

async function handleChecklist(req, token, taskId, itemId, previewMember) {
  const method = req.method;
  const data = ['POST', 'PATCH'].includes(method) ? await body(req) : null;
  const user = previewMember || currentUser(token);
  if (!user || (!previewMember && user.mustChange)) fail(401, 'Přihlaste se.');
  const access = taskAccess(taskId, user);
  if (!access) fail(404, 'Úkol není dostupný.');
  if (!user.access.checklists) fail(403, 'Tato role nemá přístup k checklistům.');
  const permissions = {
    canAdd: canContribute(user, access, 'addChecklist'), canRename: canContribute(user, access, 'editChecklist'),
    canComplete: canContribute(user, access, 'completeChecklist'), canDelete: canContribute(user, access, 'deleteChecklist')
  };
  const requirePermission = allowed => {
    if (!allowed) fail(403, 'Tato role nemá oprávnění k této změně checklistu.');
  };
  if (!itemId && method === 'GET') return checklist(taskId, permissions);
  if (!itemId && method === 'POST') {
    requirePermission(permissions.canAdd);
    run('INSERT INTO checklist_items(task_id, title) VALUES (?, ?)', taskId, field(data.title, 240, 'Položka checklistu', true));
  } else if (itemId && method === 'PATCH') {
    const renames = Object.hasOwn(data, 'title');
    const completes = Object.hasOwn(data, 'done');
    requirePermission((renames || completes) && (!renames || permissions.canRename) && (!completes || permissions.canComplete));
    const item = get('SELECT title, done FROM checklist_items WHERE id = ? AND task_id = ?', itemId, taskId);
    if (!item) fail(404, 'Položka už není dostupná.');
    const title = renames ? field(data.title, 240, 'Položka checklistu', true) : item.title;
    if (completes && typeof data.done !== 'boolean') fail(400, 'Neplatný stav položky.');
    const done = completes ? Number(data.done) : item.done;
    run('UPDATE checklist_items SET title = ?, done = ? WHERE id = ? AND task_id = ?', title, done, itemId, taskId);
  } else if (itemId && method === 'DELETE') {
    requirePermission(permissions.canDelete);
    if (!run('DELETE FROM checklist_items WHERE id = ? AND task_id = ?', itemId, taskId).changes) fail(404, 'Položka už není dostupná.');
  } else {
    fail(404, 'Tato stránka neexistuje.');
  }
  return checklist(taskId, permissions);
}

function readWorkspace(user) {
  return { ...workspace(user, storageStatus()), ...(user.access.budget ? { budget: readBudget() } : {}),
    ...(user.access.polls ? { polls: readPolls(user) } : {}),
    ...(user.role === 'admin' ? { passwordMailAvailable } : {}),
    calendarSubscribed: canExportCalendar(user) && hasCalendarSubscription(user.id) };
}

function readComments(id, user) {
  if (!user.access.comments) fail(403, 'Tato role nemá přístup ke komentářům.');
  return all(`SELECT comments.id, body, created, name, member_id = ? AS ownComment, (member_id = ? OR ? = 'admin') AS canEdit
    FROM comments JOIN members ON members.id = member_id WHERE task_id = ? ORDER BY comments.id`, user.id, user.id, user.role, id);
}

function memberPreview(req, res, path, actor, token) {
  if (actor.role !== 'admin' || !actor.isFounder) fail(403, 'Pohled konkrétního člena může otevřít pouze zakladatel.');
  if (req.method !== 'GET') fail(405, 'Náhled člena je pouze pro čtení.');
  const route = /^\/api\/member-preview\/([1-9]\d{0,14})\/(workspace|files|tasks\/([1-9]\d{0,14})\/(checklist|comments|attachments)|teams\/([1-9]\d{0,14})\/attachments)$/.exec(path);
  if (!route) fail(404, 'Tento náhled není dostupný.');
  const member = activeMember(Number(route[1]));
  if (!member) fail(404, 'Aktivní člen už není dostupný.');
  if (route[2] === 'workspace') return readWorkspace(member);
  if (route[2] === 'files') return overviewFiles(member);
  if (route[5]) return handleAttachments(req, res, token, member, 'teams', Number(route[5]));
  const id = Number(route[3]);
  if (route[4] === 'checklist') return handleChecklist(req, token, id, 0, member);
  if (route[4] === 'attachments') return handleAttachments(req, res, token, member, 'tasks', id);
  if (!taskAccess(id, member)) fail(404, 'Úkol není dostupný.');
  return readComments(id, member);
}

// Vstup do API kontroluje původ požadavku, relaci a oprávnění k záznamu.
export async function api(req, res, url) {
  const path = url.pathname;
  const method = req.method;
  const calendarFeed = /^\/api\/calendar\/feed\/([a-zA-Z0-9_-]{43})\.ics$/.exec(path);
  if (calendarFeed && (method === 'GET' || method === 'HEAD')) {
    return sendCalendar(req, res, calendarSubscriber(calendarFeed[1]));
  }
  if (method !== 'GET' && (req.headers.origin !== origin.origin || req.headers['x-maturak-request'] !== '1')) {
    fail(403, 'Požadavek musí přijít z aplikace.');
  }
  if (path === '/api/onedrive/callback' && method === 'GET') return oneDriveCallback(req, res, url.searchParams);
  if (path === '/api/login' && method === 'POST') return login(res, await body(req));
  if (path === '/api/demo' && method === 'POST' && demo) {
    signIn(res, 1);
    return { ok: true };
  }
  const token = getToken(req);
  let user = currentUser(token);
  if (path === '/api/session' && method === 'GET') return { user: user || null, demo };
  if (!user) fail(401, 'Přihlaste se.');
  if (path === '/api/logout' && method === 'POST') return signOut(res, token);
  if (path === '/api/password' && method === 'POST') return changePassword(res, token, user, await body(req));
  if (user.mustChange) fail(403, 'Nejprve si změňte dočasné heslo.');
  if (path.startsWith('/api/member-preview/')) return memberPreview(req, res, path, user, token);
  if (path === '/api/workspace' && method === 'GET') return readWorkspace(user);
  if (path === '/api/members/password-email' && method === 'POST') {
    if (user.role !== 'admin') fail(403, 'Hesla může odesílat správce.');
    return emailMemberPassword(token, user, await body(req));
  }
  const pollRoute = /^\/api\/polls(?:\/([1-9]\d{0,14}))?$/.exec(path);
  if (pollRoute && (pollRoute[1] ? ['PUT', 'DELETE'].includes(method) : method === 'POST')) {
    if (!user.access.polls) fail(403, 'Tato role nemá přístup k anketám.');
    const id = Number(pollRoute[1] || 0);
    if (id ? !user.access.managePolls && !user.access.createPolls : !user.access.createPolls) {
      fail(403, 'Tato role nemůže spravovat formuláře.');
    }
    const data = await body(req);
    const link = method === 'DELETE' ? null : await resolveFormLink(data.url);
    const actor = currentUser(token);
    if (!actor || actor.mustChange) fail(401, 'Přihlaste se.');
    if (!actor.access.polls) fail(403, 'Tato role nemá přístup k anketám.');
    return method === 'DELETE' ? removePoll(id, actor, data.version) : savePoll(data, id, link, actor);
  }
  if (path === '/api/calendar/export' && method === 'GET') return sendCalendar(req, res, user, true);
  if (path === '/api/calendar/subscription' && method === 'DELETE') return revokeCalendarSubscription(user.id);
  if (path === '/api/calendar/subscription' && method === 'POST') {
    if (!canExportCalendar(user)) fail(403, 'Tato role nemůže vytvářet odběr kalendáře.');
    return createCalendarSubscription(user.id);
  }
  if (path === '/api/event' && method === 'PUT') {
    if (!user.access.editEvent) fail(403, 'Tato role nemůže měnit nastavení plesu.');
    const data = await body(req);
    const fresh = currentUser(token);
    if (!fresh?.access.editEvent || fresh.mustChange) fail(403, 'Tato role nemůže měnit nastavení plesu.');
    return saveEvent(data);
  }
  const budgetEntry = /^\/api\/budget(?:\/([1-9]\d{0,14}))?$/.exec(path);
  if (budgetEntry || path === '/api/budget/limit') {
    const id = Number(budgetEntry?.[1] || 0);
    const limit = path === '/api/budget/limit' && method === 'PUT';
    const marksPaid = budgetEntry && id && method === 'PATCH';
    const savesEntry = budgetEntry && ((!id && method === 'POST') || (id && method === 'PUT'));
    const deletesEntry = budgetEntry && id && method === 'DELETE';
    if (!limit && !savesEntry && !deletesEntry && !marksPaid) fail(404, 'Tato stránka neexistuje.');
    const permission = limit ? 'setBudgetLimit' : deletesEntry ? 'deleteBudget' : id ? 'editBudget' : 'createBudget';
    if (!user.access.budget || !user.access[permission]) fail(403, 'Tato role nemá oprávnění k této změně rozpočtu.');
    const data = await body(req);
    const fresh = currentUser(token);
    if (!fresh?.access.budget || !fresh.access[permission] || fresh.mustChange) fail(403, 'Tato role nemá oprávnění k této změně rozpočtu.');
    if (limit) return saveBudgetLimit(data);
    if (deletesEntry) return deleteBudgetEntry(id, data);
    if (marksPaid) {
      if (data.paymentStatus !== 'paid') fail(400, 'Vyberte stav Zaplaceno.');
      return markBudgetPaid(id, data);
    }
    return saveBudgetEntry(data, id);
  }
  if (path === '/api/files' && method === 'GET') return overviewFiles(user);
  if (path === '/api/onedrive/connect' && method === 'POST') {
    if (user.role !== 'admin') fail(403, 'OneDrive může připojit správce.');
    return beginOneDrive(res, token);
  }
  const attachmentRoute = /^\/api\/(tasks|teams)\/([1-9]\d{0,14})\/attachments(?:\/([a-f0-9]{32}))?$/.exec(path);
  if (attachmentRoute) return handleAttachments(req, res, token, user, attachmentRoute[1], Number(attachmentRoute[2]), attachmentRoute[3]);
  const checklistRoute = /^\/api\/tasks\/([1-9]\d{0,14})\/checklist(?:\/([1-9]\d{0,14}))?$/.exec(path);
  if (checklistRoute) return handleChecklist(req, token, Number(checklistRoute[1]), Number(checklistRoute[2] || 0));
  const commentRoute = /^\/api\/tasks\/([1-9]\d{0,14})\/comments\/([1-9]\d{0,14})$/.exec(path);
  if (commentRoute && ['PATCH', 'DELETE'].includes(method)) {
    const data = method === 'PATCH' ? await body(req) : null;
    const actor = currentUser(token);
    if (!actor || actor.mustChange) fail(401, 'Přihlaste se.');
    if (!taskAccess(Number(commentRoute[1]), actor)) fail(404, 'Úkol není dostupný.');
    if (!actor.access.comments) fail(403, 'Tato role nemá přístup ke komentářům.');
    const taskId = Number(commentRoute[1]);
    const commentId = Number(commentRoute[2]);
    const comment = get('SELECT member_id FROM comments WHERE id = ? AND task_id = ?', commentId, taskId);
    if (!comment) fail(404, 'Komentář už není dostupný.');
    if (actor.role !== 'admin' && comment.member_id !== actor.id) fail(403, 'Tento komentář nemůžete upravit ani smazat.');
    if (method === 'PATCH') run('UPDATE comments SET body = ? WHERE id = ? AND task_id = ?',
      field(data.body, 3000, 'Komentář', true), commentId, taskId);
    else run('DELETE FROM comments WHERE id = ? AND task_id = ?', commentId, taskId);
    return { ok: true };
  }
  const roleRoute = /^\/api\/roles(?:\/(admin|member|role-[a-f0-9]{24}))?$/.exec(path);
  if (roleRoute && ((!roleRoute[1] && method === 'POST') ||
      (roleRoute[1] && ['PUT', 'DELETE'].includes(method)))) {
    if (user.role !== 'admin') fail(403, 'Role může upravovat správce.');
    const data = method === 'DELETE' && !req.headers['content-type'] ? {} : await body(req);
    const fresh = currentUser(token);
    if (fresh?.role !== 'admin' || fresh.mustChange) fail(403, 'Role může upravovat správce.');
    if (method === 'DELETE') return deleteRole(roleRoute[1], data.replacement);
    return saveRole(data, roleRoute[1]);
  }
  const match = /^\/api\/(tasks|teams|members)(?:\/(\d+)(?:\/(status|comments|account|role))?)?$/.exec(path);
  if (!match) fail(404, 'Tato stránka neexistuje.');
  const [, resource, rawId, action] = match;
  const id = Number(rawId || 0);
  if (rawId && (!id || !Number.isSafeInteger(id))) fail(404, 'Záznam neexistuje.');
  const readsBody = (method === 'PUT' || (method === 'PATCH' && action !== 'account')) ||
    (method === 'POST' && (action !== 'account' || Boolean(req.headers['content-type'])));
  const data = readsBody ? await body(req) : null;
  user = currentUser(token);
  if (!user || user.mustChange) fail(401, 'Přihlaste se.');
  if (resource === 'tasks' && id) {
    const access = taskAccess(id, user);
    if (!access) fail(404, 'Úkol není dostupný.');
    if (action === 'status' && method === 'PATCH') {
      if (!canChangeTaskStatus(user, access)) fail(403, 'Tato role nemůže měnit stav tohoto úkolu.');
      run('UPDATE tasks SET status = ? WHERE id = ?', option(data.status, statuses, 'Stav'), id);
      return { id };
    }
    if (action === 'comments' && method === 'GET') return readComments(id, user);
    if (action === 'comments' && method === 'POST') {
      if (!user.access.comments || !canContribute(user, access, 'postComments')) {
        fail(403, 'Komentář může přidat správce nebo řešitel s příslušným oprávněním.');
      }
      run('INSERT INTO comments(task_id, member_id, body, created) VALUES (?, ?, ?, ?)',
        id, user.id, field(data.body, 3000, 'Komentář', true), Date.now());
      return { ok: true };
    }
  }
  const savesRecord = !action && ((!id && method === 'POST') || (id && method === 'PUT'));
  if (resource === 'tasks' && savesRecord) return saveTask(data, id, user);
  if (resource === 'teams' && savesRecord) return saveManagedTeam(data, id, user);
  if (!action && id && method === 'DELETE' && ['tasks', 'teams'].includes(resource)) {
    const allowed = resource === 'tasks' ? canDeleteTask(user, taskAccess(id, user), id) : canManageTeam(user, id, 'deleteGroups');
    if (!allowed) fail(403, 'Tato role nemůže smazat tento záznam.');
    if (resource === 'tasks' && get('SELECT id FROM attachments WHERE taskId = ? LIMIT 1', id)) {
      fail(409, 'Před smazáním úkolu odstraňte jeho přílohy.');
    }
    if (resource === 'teams' && get('SELECT id FROM team_attachments WHERE teamId = ? LIMIT 1', id)) {
      fail(409, 'Před smazáním skupiny odeberte její soubory.');
    }
    if (!run(`DELETE FROM ${resource} WHERE id = ?`, id).changes) fail(404, 'Záznam už neexistuje.');
    return { ok: true };
  }
  if (user.role !== 'admin') fail(403, 'Tuto změnu může provést správce.');
  if (resource === 'members' && id && action === 'role' && method === 'PATCH') return changeMemberRole(id, data);
  if (resource === 'members' && action === 'account' && method === 'DELETE') return revokeAccount(id, user);
  if (resource === 'members' && action === 'account' && ['POST', 'PATCH'].includes(method)) {
    return issueMemberPassword(token, user, id, method, data);
  }
  if (resource === 'members' && !action && id && method === 'DELETE') return deleteMember(id, user);
  if (savesRecord && resource === 'members') return saveMember(data, id, user);
  fail(404, 'Tato stránka neexistuje.');
}
