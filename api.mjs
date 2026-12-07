import { changePassword, currentUser, getToken, issueMemberPassword, login, revokeAccount, signIn, signOut } from './accounts.mjs';
import { beginOneDrive, handleAttachments, oneDriveCallback, storageStatus } from './attachments.mjs';
import { deleteBudgetEntry, readBudget, saveBudgetEntry, saveBudgetLimit } from './budget.mjs';
import { calendarSubscriber, canExportCalendar, createCalendarSubscription, hasCalendarSubscription,
  revokeCalendarSubscription, sendCalendar } from './calendar.mjs';
import { demo, origin } from './config.mjs';
import { all, get, run } from './database.mjs';
import { body, fail } from './http.mjs';
import { canChangeTaskStatus, canContribute, canDeleteTask, canManageTeam, changeMemberRole, deleteMember, deleteRole, field, option,
  saveEvent, saveManagedTeam, saveMember, saveRole, saveTask, statuses, taskAccess, taskFiles, workspace } from './workspace.mjs';

function checklist(taskId, permissions) {
  return { items: all('SELECT id, title, done FROM checklist_items WHERE task_id = ? ORDER BY id', taskId),
    canContribute: Object.values(permissions).every(Boolean), ...permissions };
}

async function handleChecklist(req, token, taskId, itemId) {
  const method = req.method;
  const data = ['POST', 'PATCH'].includes(method) ? await body(req) : null;
  const user = currentUser(token);
  if (!user || user.mustChange) fail(401, 'Přihlaste se.');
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
  if (path === '/api/workspace' && method === 'GET') {
    return { ...workspace(user, storageStatus()), ...(user.access.budget ? { budget: readBudget() } : {}),
      calendarSubscribed: canExportCalendar(user) && hasCalendarSubscription(user.id) };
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
    const savesEntry = budgetEntry && ((!id && method === 'POST') || (id && method === 'PUT'));
    const deletesEntry = budgetEntry && id && method === 'DELETE';
    if (!limit && !savesEntry && !deletesEntry) fail(404, 'Tato stránka neexistuje.');
    const permission = limit ? 'setBudgetLimit' : deletesEntry ? 'deleteBudget' : id ? 'editBudget' : 'createBudget';
    if (!user.access.budget || !user.access[permission]) fail(403, 'Tato role nemá oprávnění k této změně rozpočtu.');
    const data = await body(req);
    const fresh = currentUser(token);
    if (!fresh?.access.budget || !fresh.access[permission] || fresh.mustChange) fail(403, 'Tato role nemá oprávnění k této změně rozpočtu.');
    if (limit) return saveBudgetLimit(data);
    if (deletesEntry) return deleteBudgetEntry(id, data);
    return saveBudgetEntry(data, id);
  }
  if (path === '/api/files' && method === 'GET') return taskFiles(user);
  if (path === '/api/onedrive/connect' && method === 'POST') {
    if (user.role !== 'admin') fail(403, 'OneDrive může připojit správce.');
    return beginOneDrive(res, token);
  }
  const attachmentRoute = /^\/api\/tasks\/([1-9]\d{0,14})\/attachments(?:\/([a-f0-9]{32}))?$/.exec(path);
  if (attachmentRoute) return handleAttachments(req, res, token, user, Number(attachmentRoute[1]), attachmentRoute[2]);
  const checklistRoute = /^\/api\/tasks\/([1-9]\d{0,14})\/checklist(?:\/([1-9]\d{0,14}))?$/.exec(path);
  if (checklistRoute) return handleChecklist(req, token, Number(checklistRoute[1]), Number(checklistRoute[2] || 0));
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
    if (action === 'comments' && method === 'GET') {
      if (!user.access.comments) fail(403, 'Tato role nemá přístup ke komentářům.');
      return all('SELECT comments.id, body, created, name FROM comments JOIN members ON members.id = member_id WHERE task_id = ? ORDER BY comments.id', id);
    }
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
