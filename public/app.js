import { budgetPage, budgetTable, calendar, eventSettingsPage, filePage, fileTable, memberPage, storagePage, teamPage } from './pages.js';
import { roleList, roleMembers, rolePage, rolePermissions, rolePresets, rolePreview, roleSummary } from './roles.js';
import { toggleRolePermissions, validRolePermissions } from './role-policy.js';
import { appPath, appRoute } from './routes.js';
import { avatar, badge, budgetDirections, button, colorPicker, editForm, empty, esc, eventThemes, fileLink, fileSize, formatMoney,
  icon, input, localDate, logo, paymentStatuses,
  longDate, makeMonth, memberCount, options, pageIcons, pages, passwordInputs, picks, rolePermissionSections, select,
  shortDate, statusNames, textarea, today } from './ui.js';

const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
let month = makeMonth(localDate(today()));
let user;
let demo;
let page = 'overview';
let routedTask = 0;
let view = 'board';
let scope = 'all';
let query = '';
let groupFilter = '';
let budgetDirection = '';
let budgetPaymentStatus = '';
let mobileOpen = false;
let calendarDay = '';
let data = { teams: [], members: [], tasks: [], calendarTasks: [], roles: [] };
let toastTimer;
let modalReturn;
let modalType = '';
let dragTask = 0;
const refreshInterval = 15_000;
let backgroundRefresh;
const isAdmin = () => user?.role === 'admin';
const item = (collection, id) => data[collection].find(record => record.id === id);
const canCreateTasks = () => isAdmin() || (user.access.createGroupTasks && data.taskCreationTeams.length > 0);
let taskFiles = [];
const rolePermissionKeys = rolePermissionSections.flatMap(({ fields }) => Object.keys(fields));
const roleFields = new Set(['name', 'color', 'taskScope', 'teamScope', ...rolePermissionKeys]);
let roleEditor = newRoleEditor();

function newRoleEditor(roleId = 'member', roleQuery = '') {
  return { roleId, roleQuery, tab: 'appearance', memberQuery: '', permissionQuery: '', openSections: new Set([0]), preset: '',
    draft: null, error: '', saving: false };
}

function selectedRole() {
  return roleEditor.draft ?? item('roles', roleEditor.roleId) ?? item('roles', 'member');
}

function roleVisibleSections(role) {
  const member = { role: role?.id === 'admin' ? 'admin' : 'member', access: role };
  return Object.entries(pages).filter(([pageId]) => canSee(pageId, member)).map(([, label]) => label);
}

function canSee(section, member = user) {
  const access = member?.access;
  if (!access) return false;
  if (section === 'roles' || section === 'storage') return member.role === 'admin';
  if (section === 'settings') return Boolean(access.editEvent);
  if (section === 'files') return Boolean(access.tasks && access.files && access.fileOverview);
  if (section === 'members') return Boolean(access.directory);
  if (section === 'teams') return access.teamScope !== 'none';
  return Boolean(access[section]);
}

async function api(path, method = 'GET', payload, signal) {
  if (method !== 'GET') backgroundRefresh?.abort();
  const headers = method === 'GET' ? {} : { 'X-Maturak-Request': '1' };
  const file = payload instanceof File;
  if (file) {
    headers['Content-Type'] = 'application/octet-stream';
    headers['X-Maturak-Filename'] = encodeURIComponent(payload.name);
  } else if (payload !== undefined) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(`/api${path}`, { method, headers, body: file ? payload : JSON.stringify(payload), signal });
  } catch {
    throw new Error('Spojení se serverem se přerušilo. Zkuste to znovu.');
  }
  const result = await response.json();
  signal?.throwIfAborted();
  if (!response.ok) {
    if (response.status === 401 && user && path !== '/login') {
      user = null;
      roleEditor = newRoleEditor();
      if (dialog.open) dialog.close();
      render();
      notify('Platnost přihlášení vypršela.');
    }
    throw Object.assign(new Error(result.error), { status: response.status });
  }
  return result;
}

function notify(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add('visible');
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 4200);
}

async function choosePage(next) {
  if (page === 'roles' && next !== 'roles' && !leaveRoleEditor()) return false;
  await pullWorkspace();
  if (!Object.hasOwn(pages, next) || !canSee(next)) {
    render();
    notify('Tato část pro vaši roli není dostupná.');
    return false;
  }
  taskFiles = next === 'files' ? await api('/files') : [];
  routedTask = 0;
  page = next;
  query = '';
  groupFilter = '';
  budgetDirection = '';
  budgetPaymentStatus = '';
  scope = 'all';
  calendarDay = '';
  mobileOpen = false;
  writeRoute('pushState', appPath(page));
  render();
  document.querySelector('#page-title')?.focus();
  return true;
}

function writeRoute(method, path, state = null) {
  if (location.pathname !== path) history[method](state, '', path);
}

async function showLocation() {
  const route = appRoute(location.pathname) || { page: 'overview' };
  page = canSee(route.page) ? route.page : Object.keys(pages).find(section => canSee(section)) || '';
  const task = item('tasks', route.task);
  routedTask = task ? task.id : 0;
  if (dialog.open) dialog.close();
  taskFiles = page === 'files' ? await api('/files') : [];
  if (!routedTask) writeRoute('replaceState', appPath(page));
  render();
  if (routedTask) await openTask(routedTask);
  else if (route.task) notify('Úkol už není dostupný.');
}

async function pullWorkspace() {
  // Server posílá s přehledem také aktuální oprávnění přihlášeného člena.
  backgroundRefresh?.abort();
  const workspace = await api('/workspace');
  backgroundRefresh?.abort();
  applyWorkspace(workspace);
}

function visiblePage(member) {
  return canSee(page, member) ? page : Object.keys(pages).find(section => canSee(section, member)) || '';
}

function applyWorkspace(workspace) {
  data = workspace;
  user = workspace.user;
  page = visiblePage(user);
  if (!isAdmin()) roleEditor = newRoleEditor();
  if (groupFilter && !item('teams', Number(groupFilter))) groupFilter = '';
}

async function load() {
  ({ user, demo } = await api('/session'));
  if (user && !user.mustChange) {
    await pullWorkspace();
    view = 'board';
    try {
      if (localStorage.getItem(`maturak-task-view-${user.id}`) === 'list') view = 'list';
    } catch { /* Zobrazení funguje i při vypnutém úložišti prohlížeče. */ }
  }
  const oauthResult = new URLSearchParams(location.search).get('onedrive');
  if (oauthResult && isAdmin() && !user.mustChange) {
    page = 'storage';
    history.replaceState(null, '', '/');
    notify(({ connected: 'OneDrive je připojený.', cancelled: 'Připojení OneDrivu bylo zrušeno.',
      'wrong-account': 'Připojte původní OneDrive, kde jsou vaše přílohy.' })[oauthResult] ||
      'Připojení se nepovedlo. Zkontrolujte registraci aplikace a oprávnění k OneDrivu.');
  }
  if (user && !user.mustChange) {
    if (oauthResult && isAdmin()) writeRoute('replaceState', appPath(page));
    await showLocation();
  } else render();
}

function render(updateOnly = false) {
  if (!user || user.mustChange) {
    delete document.documentElement.dataset.theme;
    document.title = 'Maturák · Organizace plesu';
    const change = user?.mustChange;
    app.innerHTML = `<main class="auth">
      <div class="auth-illustration"><div class="brand">${logo}</div>
        <div class="auth-headline"><p>Organizace maturitního plesu</p><strong>Přípravy na<br>velký večer.</strong></div>
        <div class="orbit-art" aria-hidden="true"><i></i><i></i><i></i><i></i><b>✦</b><span>✦</span></div>
      </div>
      <div class="auth-content"><div class="auth-card">
        <div class="mobile-brand brand">${logo}</div>
        <h1>${change ? 'Nastavte si vlastní heslo' : 'Přihlášení'}</h1>
        <p class="muted">${change ? 'Zadejte dočasné heslo a zvolte si nové heslo s alespoň 12 znaky.' : 'Přihlaste se do prostoru pro organizaci plesu.'}</p>
        ${demo && !change ? button('Otevřít ukázku', 'demo', 'grid', 'primary block') + '<div class="divider">nebo se přihlaste</div>' : ''}
        <form data-form="${change ? 'first-password' : 'login'}">
          ${change ? passwordInputs() : input('email', 'E-mail', '', 'email', 'required autocomplete="username"')
            + input('password', 'Heslo', '', 'password', 'required autocomplete="current-password" maxlength="128"')}
          <p class="form-error" aria-live="polite"></p>
          <button type="submit" class="button primary block">${change ? 'Uložit heslo a pokračovat' : 'Přihlásit se'}</button>
        </form>
        ${change ? button('Odhlásit se', 'logout', 'logout') : ''}
      </div></div>
    </main>`;
    return;
  }
  const nav = Object.entries(pages).filter(([key]) => canSee(key)).map(([key, label]) =>
    `<button type="button" class="nav-link ${page === key ? 'selected' : ''}" data-action="nav" data-page="${key}" ${page === key ? 'aria-current="page"' : ''}>
      ${icon(pageIcons[key])}<span>${label}</span>
    </button>`).join('');
  const { event } = data;
  document.documentElement.dataset.theme = event.theme;
  document.title = `Maturák · ${event.name}`;
  const markup = `<div class="shell">
    ${mobileOpen ? '<button class="scrim" data-action="menu" aria-label="Zavřít navigaci"></button>' : ''}
    <aside class="sidebar ${mobileOpen ? 'mobile-open' : ''}">
      <div class="brand">${logo}</div>
      <div class="workspace-label"><div class="workspace-icon">✦</div><div><strong>${esc(event.name)}</strong><span>${demo ? 'Ukázkový prostor' : 'Organizační tým'}</span></div></div>
      <nav aria-label="Hlavní navigace">${nav}</nav>
      <div class="sidebar-footer">
        <button type="button" class="profile" data-action="profile" aria-label="Nastavení účtu">
          ${avatar(user, 'avatar violet')}<span><strong>${esc(user.name)}</strong><small>${esc(user.access.name)}</small></span>${icon('right')}
        </button>
      </div>
    </aside>
    <div class="main">
      <header class="topbar"><div class="breadcrumb">${button('', 'menu', 'menu', 'icon-button mobile-menu', 'aria-label="Otevřít navigaci"')}<span>${esc(event.name)}</span>${icon('right')}<strong>${pages[page] || 'Můj prostor'}</strong></div>
      <div class="top-actions">${demo ? '<span class="demo-label">Ukázková data</span>' : ''}${canCreateTasks() ? button('Nový úkol', 'new-task', 'plus', 'primary') : ''}</div></header>
      <main class="content" id="main-content"><h1 id="page-title" tabindex="-1">${page === 'overview' ? 'Přehled plesu' : pages[page] || 'Můj prostor'}</h1>
        <div id="page-view">${renderPage()}</div>
      </main>
    </div>
  </div>`;
  if (!updateOnly) {
    app.innerHTML = markup;
    return;
  }
  const template = document.createElement('template');
  template.innerHTML = markup;
  const scrollable = '.table-wrap, .sidebar, .role-list';
  const positions = [...app.querySelectorAll(scrollable)].map(node => [node.scrollLeft, node.scrollTop]);
  const { scrollX, scrollY } = window;
  for (const selector of ['.sidebar', '.topbar', '#page-title', '#page-view']) {
    const current = app.querySelector(selector);
    const updated = template.content.querySelector(selector);
    if (current && updated && current.outerHTML !== updated.outerHTML) current.replaceWith(updated);
  }
  app.querySelectorAll(scrollable).forEach((node, index) => {
    if (positions[index]) [node.scrollLeft, node.scrollTop] = positions[index];
  });
  window.scrollTo(scrollX, scrollY);
}

function renderPage() {
  switch (page) {
    case 'overview': return overview();
    case 'tasks': return taskPage();
    case 'calendar': return calendar(month, calendarDay, data.calendarTasks, canSee('tasks'), data.event, user.access.calendarExport);
    case 'budget': return budgetPage(data.budget, user.access, budgetDirection, query, budgetPaymentStatus);
    case 'teams': return teamPage(data, isAdmin(), canSee('tasks'));
    case 'files': return filePage(taskFiles, query, user.access.downloadFiles);
    case 'members': return memberPage(data, user, isAdmin());
    case 'roles': {
      const role = selectedRole();
      return rolePage(data, role, roleEditor, roleVisibleSections(role));
    }
    case 'storage': return storagePage(data.storage, demo);
    case 'settings': return eventSettingsPage(data.event);
    default: return '<div class="panel">' +
      empty('Vaše role nemá otevřenou žádnou sekci', 'Pokud potřebujete přístup, obraťte se na správce.', 'key') + '</div>';
  }
}

function teamTag(team) {
  return `<span class="team-tag ${team.color}">${esc(team.name)}</span>`;
}

function assignments(task) {
  const names = task.members.filter(id => id !== task.owner_id).map(id => item('members', id)).filter(Boolean);
  const teams = task.teams.map(id => item('teams', id)).filter(Boolean);
  return `<div class="assignment">${teams.map(teamTag).join('')}${names.length ? `<span class="avatars">
    ${names.slice(0, 3).map(member => avatar(member, 'avatar small')).join('')}
    ${names.length > 3 ? `<span class="avatar small">+${names.length - 3}</span>` : ''}
  </span>` : ''}${names.length || teams.length ? '' : `<span class="muted">${task.owner_id ? 'Bez dalších řešitelů' : 'Bez přiřazení'}</span>`}</div>`;
}

function taskOwner(task, short = false) {
  const owner = item('members', task.owner_id);
  if (!owner) return short ? '' : '<span class="muted">Bez odpovědné osoby</span>';
  return `<span class="task-owner">${avatar(owner, 'avatar small')}<span>${esc(owner.name)}${owner.active ? '' : ' (neaktivní)'}</span></span>`;
}

function checklistSummary(progress) {
  return progress?.total ? `<span class="checklist-count" aria-label="Checklist: hotovo ${progress.done} z ${progress.total}">${icon('checklist')}${progress.done}/${progress.total}</span>` : '';
}

function taskAuthor(task) {
  const author = item('members', task.created_by) ?? data.historicalAuthors?.find(member => member.id === task.created_by);
  return esc(author?.name || 'Nezaznamenáno');
}

function taskRow(task) {
  const late = task.due && task.status !== 'done' && task.due < today();
  return `<tr><td>${taskLink(task)}
    ${task.created_by ? `<small class="task-author">Zadal/a ${taskAuthor(task)}</small>` : ''}
    <span class="checklist-summary" data-checklist-summary="${task.id}">${checklistSummary(task.checklist)}</span></td>
    <td>${badge(task.status)}</td><td>${task.owner_id ? `<div class="table-owner" title="Hlavní odpovědná osoba">${taskOwner(task, true)}</div>` : ''}${assignments(task)}</td>
    <td><span class="row-date ${late ? 'late' : ''}">${task.due ? icon('calendar') + shortDate(task.due) : '—'}</span></td></tr>`;
}

function table(tasks) {
  return tasks.length ? `<div class="table-wrap"><table><thead><tr><th>Úkol</th><th>Stav</th><th>Přiřazení</th><th>Deadline</th></tr></thead>
    <tbody>${tasks.map(taskRow).join('')}</tbody></table></div>` : empty('Žádné úkoly', 'V tomto přehledu zatím žádné úkoly nejsou.');
}

function overview() {
  const { tasks, teams, members, event } = data;
  const open = tasks.filter(task => task.status !== 'done');
  const done = tasks.length - open.length;
  const progress = tasks.length ? Math.round(done / tasks.length * 100) : 0;
  const nearest = open.filter(task => task.due).slice(0, 4);
  const summaries = [
    ['Otevřené úkoly', open.length, 'checklist', 'violet', 'tasks', canSee('tasks')],
    ['Hotové úkoly', done, 'check', 'mint', 'done', canSee('tasks')],
    ['Skupiny', teams.length, 'layers', 'peach', 'teams', canSee('teams')],
    ['Aktivní členové', members.filter(member => member.active).length, 'users', 'blue', 'members', canSee('members')]
  ].filter(summary => summary[5]);
  return `<section class="hero">
    <div class="hero-copy"><p class="hero-label">Organizace maturitního plesu</p>
    <h2>${esc(event.name)}</h2>
    ${event.date || event.venue ? `<p class="event-details">
      ${event.date ? (canSee('calendar') ? button(longDate(event.date), 'event-date', 'calendar', 'quiet') :
        `<time datetime="${event.date}">${longDate(event.date)}</time>`) : ''}
      ${event.venue ? `<span>${esc(event.venue)}</span>` : ''}</p>` : ''}
    ${canSee('tasks') ? `<p>${isAdmin() ? 'Rozdělte práci v týmu a mějte termíny na jednom místě.' : 'Podívejte se, co má váš tým na starosti a kdy to má být hotové.'}</p>
    ${button('Otevřít úkoly', 'nav', 'checklist', 'hero-button', 'data-page="tasks"')}` :
      canSee('calendar') ? button('Otevřít kalendář', 'nav', 'calendar', 'hero-button calendar-link', 'data-page="calendar"') : ''}</div>
    <div class="orbit-art" aria-hidden="true"><i></i><i></i><i></i><i></i><b>✦</b><span>✦</span><em>✦</em></div>
  </section>
  ${summaries.length ? `<div class="stats">${summaries.map(([label, count, symbol, color, destination]) =>
    `<button class="stat panel" data-action="${destination === 'done' ? 'view-done' : 'nav'}" data-page="${destination}">
      <span class="stat-icon ${color}">${icon(symbol)}</span><strong>${count}</strong><span>${label}</span>
    </button>`).join('')}</div>` : ''}
  <div class="dashboard-grid ${canSee('tasks') ? '' : 'dashboard-no-tasks'}">
    ${canSee('tasks') ? `<section class="panel overview-tasks"><header class="panel-head"><div><h2>Nejbližší deadliny</h2><p>Otevřené úkoly podle data odevzdání</p></div>
      ${button('Všechny úkoly', 'nav', '', 'quiet', 'data-page="tasks"')}</header>${table(nearest)}</section>` : ''}
    <aside class="dashboard-side">
      ${canSee('tasks') ? `<section class="panel progress-panel"><h2>Stav příprav</h2><div class="progress-label"><strong>${progress} %</strong><span>${done} / ${tasks.length} hotovo</span></div>
        <progress value="${done}" max="${tasks.length || 1}" aria-label="Dokončené úkoly"></progress></section>` : ''}
      ${canSee('teams') ? `<section class="panel compact-teams"><header class="panel-head"><h2>Skupiny</h2>${button('Zobrazit', 'nav', '', 'quiet', 'data-page="teams"')}</header>
      ${teams.length ? teams.slice(0, 4).map(team => `<button class="team-line" data-action="${canSee('tasks') ? 'team-tasks' : 'nav'}" data-page="teams" data-id="${team.id}">
        <span class="stat-icon ${team.color}">${icon('layers')}</span><strong>${esc(team.name)}</strong><span>${memberCount(team.members.length)}</span>
      </button>`).join('') : empty('Žádné skupiny', '', 'layers')}</section>` : ''}
    </aside>
  </div>`;
}

function filteredTasks() {
  const search = query.trim().toLocaleLowerCase('cs');
  return data.tasks.filter(task =>
    (!search || `${task.title} ${task.description}`.toLocaleLowerCase('cs').includes(search)) &&
    (!groupFilter || task.teams.includes(Number(groupFilter))) &&
    (scope === 'all' || (scope === 'done' && task.status === 'done') ||
      (scope === 'mine' && task.assignedToMe)));
}

function taskCard(task) {
  const late = task.due && task.status !== 'done' && task.due < today();
  return `<article class="task-card" ${task.canChangeStatus ? `draggable="true" data-drag-task="${task.id}"` : ''}>
    ${task.priority === 'high' ? '<span class="priority">Vysoká priorita</span>' : ''}
    ${taskLink(task)}
    ${task.created_by ? `<small class="task-author">Zadal/a ${taskAuthor(task)}</small>` : ''}
    ${task.description ? `<p>${esc(task.description)}</p>` : ''}
    ${task.owner_id ? `<div class="card-owner" title="Hlavní odpovědná osoba">${taskOwner(task, true)}</div>` : ''}
    <div class="card-foot">${assignments(task)}<span class="checklist-summary" data-checklist-summary="${task.id}">${checklistSummary(task.checklist)}</span>
      ${task.due ? `<span class="row-date ${late ? 'late' : ''}" title="Deadline">${icon('calendar')}${shortDate(task.due)}</span>` : ''}</div>
    ${task.canChangeStatus ? `<div class="task-quick-status" aria-label="Rychlá změna stavu">
      ${Object.entries(statusNames).filter(([status]) => status !== task.status).map(([status, title]) =>
        button(title, 'quick-task-status', '', 'quiet', `data-id="${task.id}" data-status="${status}" aria-label="Přesunout do stavu ${title}"`)).join('')}
    </div>` : ''}
  </article>`;
}

function taskLink(task) {
  return `<a class="text-button task-name" href="${appPath('tasks', task.id)}" data-action="open-task" data-id="${task.id}">${esc(task.title)}</a>`;
}

function taskResults() {
  const tasks = filteredTasks();
  if (view === 'list') return `<div class="panel">${table(tasks)}</div>`;
  return `<div class="board">${Object.entries(statusNames).map(([status, title]) => {
    const cards = tasks.filter(task => task.status === status);
    return `<section class="board-column" data-drop-status="${status}">
      <header>${badge(status)}<span class="count">${cards.length}</span></header>
      ${cards.length ? cards.map(taskCard).join('') : '<p class="column-empty">Žádné úkoly</p>'}
      ${canCreateTasks() && (status === 'todo' || user.access.changeStatus) ?
        button('Přidat úkol', 'new-task', 'plus', 'column-add', `data-status="${status}"`) : ''}
    </section>`;
  }).join('')}</div>`;
}

function taskPage() {
  return `<p class="page-description">Zadání, řešitelé a termíny pro přípravu plesu.</p>
    <div class="toolbar">
      <label class="search">${icon('search')}<input id="task-search" type="search" aria-label="Hledat úkol" placeholder="Hledat úkol" value="${esc(query)}"></label>
      <select id="task-scope" aria-label="Zobrazit úkoly">${options({ all: 'Všechny úkoly', mine: 'Moje úkoly', done: 'Hotové úkoly' }, scope)}</select>
      ${canSee('teams') ? `<select id="task-group" aria-label="Filtrovat podle skupiny">${options(Object.fromEntries([['', 'Všechny skupiny'], ...data.teams.map(team => [team.id, team.name])]), groupFilter, true)}</select>` : ''}
      <div class="segmented" aria-label="Zobrazení úkolů">${button('Nástěnka', 'view', 'board', view === 'board' ? 'active' : '', `data-view="board" aria-pressed="${view === 'board'}"`)}
      ${button('Seznam', 'view', 'list', view === 'list' ? 'active' : '', `data-view="list" aria-pressed="${view === 'list'}"`)}</div>
    </div><div id="task-results">${taskResults()}</div>`;
}

function modal(title, content, type = '') {
  if (!dialog.open) modalReturn = document.activeElement;
  modalType = type;
  dialog.innerHTML = `<header class="dialog-head"><h2 id="dialog-title">${title}</h2>
    ${button('', 'close', 'close', 'icon-button quiet', 'aria-label="Zavřít okno"')}</header>
    <div class="dialog-body">${content}</div>`;
  if (!dialog.open) dialog.showModal();
  const field = dialog.querySelector('input:not([type="checkbox"]):not([type="hidden"]), textarea, select');
  (field || dialog.querySelector('button'))?.focus();
}

function taskPeople(teams, selectedOwner, selectedMembers, canReassign) {
  const allowed = isAdmin() ? null : new Set(data.taskCreationTeams
    .filter(team => teams.includes(team.id)).flatMap(team => team.members));
  const eligible = data.members.filter(member => allowed ? member.active && allowed.has(member.id) :
    member.active || member.id === selectedOwner || selectedMembers.includes(member.id));
  const owners = eligible.filter(member => member.active || selectedOwner === member.id)
    .map(member => [member.id, member.name + (member.active ? '' : ' (neaktivní)')]);
  return `${user.access.setTaskOwner ? `<label class="field"><span>Hlavní odpovědná osoba</span><select name="ownerId">
    ${options(Object.fromEntries([['', 'Bez odpovědné osoby'], ...owners]), selectedOwner ?? '', true)}</select></label>` : ''}
    ${canReassign ? picks('members', 'Další řešitelé', eligible, selectedMembers) : ''}`;
}

function editTask(task = {}, status = 'todo') {
  const availableTeams = isAdmin() ? data.teams : data.taskCreationTeams;
  const teams = task.teams ?? (availableTeams.length === 1 ? [availableTeams[0].id] : []);
  const canReassign = !task.id || user.access.reassignGroupTasks;
  const canSetStatus = task.id ? task.canChangeStatus : user.access.changeStatus;
  modal(task.id ? 'Upravit úkol' : 'Nový úkol', editForm('tasks', task.id,
    input('title', 'Název úkolu', task.title, 'text', 'required maxlength="150"') +
    textarea('description', 'Zadání', task.description, 6000) +
    `<div class="fields-row">${canSetStatus ? select('status', 'Stav', statusNames, task.status || status) : ''}
    ${user.access.editTaskPriority ? select('priority', 'Priorita', { normal: 'Běžná', high: 'Vysoká' }, task.priority || 'normal') : ''}</div>
    ${user.access.editTaskDates ? `<div class="fields-row">${input('scheduled', 'Plánovaný termín', task.scheduled, 'date')}
      ${input('due', 'Deadline', task.due, 'date')}</div>` : ''}
    ${canReassign ? `<input type="hidden" name="includeAssignments" value="1">
      ${!isAdmin() ? '<p class="muted">Vyber skupinu, ve které smíš zadávat úkoly. Řešitele vyber z jejích členů.</p>' : ''}
      ${picks('teams', 'Skupiny', availableTeams, teams)}` : ''}
    <div class="task-people">${taskPeople(teams, task.owner_id, task.members || [], canReassign)}</div>`, task.id ? 'Uložit změny' : 'Vytvořit úkol'));
}

function teamMembersForm(team) {
  const members = data.members.filter(member => member.active || team.members?.includes(member.id));
  const selected = team.members || [];
  const assigners = team.assigners || [];
  return `<fieldset class="picks"><legend>Členové a zadávání úkolů</legend>
    <div class="team-grant-list">${members.map(member => `<div class="team-grant-row">
      <label><input type="checkbox" name="members" value="${member.id}" ${selected.includes(member.id) ? 'checked' : ''}>
        <span>${esc(member.name)}${member.active ? '' : ' (neaktivní)'}</span></label>
      <label><input type="checkbox" name="assigners" value="${member.id}" aria-label="Může zadávat úkoly — ${esc(member.name)}"
        ${assigners.includes(member.id) ? 'checked' : ''} ${selected.includes(member.id) ? '' : 'disabled'}>
        <span>Může zadávat úkoly</span></label>
    </div>`).join('') || '<p class="muted">Zatím žádní členové.</p>'}</div>
    <p class="muted">Člen musí mít zadávání úkolů povolené také ve své roli.</p></fieldset>`;
}

function editTeam(team = {}) {
  const canEdit = !team.id || team.canEdit;
  const canEditMembers = team.canEditMembers || (!team.id && isAdmin());
  const details = canEdit ?
    input('name', 'Název skupiny', team.name, 'text', 'required maxlength="100"') +
    textarea('description', 'Popis', team.description, 1000) +
    colorPicker('Barva skupiny', team.color) : '';
  const members = canEditMembers ? '<input type="hidden" name="includeMembers" value="1">' + (isAdmin() ?
    '<input type="hidden" name="includeAssigners" value="1">' + teamMembersForm(team) :
    picks('members', 'Členové skupiny', data.members.filter(member => member.active || team.members.includes(member.id)), team.members)) : '';
  modal(team.id ? 'Upravit skupinu' : 'Nová skupina', editForm('teams', team.id, details + members));
}

function editMember(member = {}) {
  const self = member.id === user.id;
  const roleOptions = Object.fromEntries(data.roles.map(role => [role.id, role.name]));
  modal(member.id ? 'Upravit člena' : 'Přidat člena', editForm('members', member.id,
    input('name', 'Jméno a příjmení', member.name, 'text', 'required maxlength="100"') +
    input('email', 'E-mail', member.email, 'email', 'maxlength="254"') +
    (self ? '<input type="hidden" name="role" value="admin"><input type="hidden" name="active" value="1">' :
      `<div class="fields-row">${select('role', 'Přístupová role', roleOptions, member.role || 'member')}
      ${select('active', 'Stav člena', { 1: 'Aktivní', 0: 'Neaktivní' }, member.active ?? 1)}</div>`) +
    '<p class="muted">Přihlašovací účet můžete aktivnímu členovi s e-mailem založit ze seznamu členů.</p>'));
}

function leaveRoleEditor() {
  if (roleEditor.saving || (roleEditor.draft && !window.confirm('Zahodit neuložené změny role?'))) return false;
  roleEditor.draft = null;
  roleEditor.error = '';
  return true;
}

function selectRole(id) {
  if (id && id === selectedRole()?.id) return;
  if (!leaveRoleEditor()) return;
  roleEditor = newRoleEditor(id, roleEditor.roleQuery);
  if (!id) roleEditor.draft = { ...item('roles', 'member'), id: '', name: '' };
  render();
  document.querySelector(id ? '#role-editor-title' : '#role-name')?.focus();
}

function updateRoleField(control) {
  if (!roleFields.has(control.name) || roleEditor.saving) return;
  const current = selectedRole();
  const value = control.type === 'checkbox' ? Number(control.checked) : control.value;
  if (!current || current[control.name] === value) return;
  roleEditor.draft = control.type === 'checkbox' ? toggleRolePermissions(current, [control.name], value) :
    validRolePermissions({ ...current, [control.name]: value });
  syncRoleDraft();
}

function syncRoleDraft() {
  const draft = roleEditor.draft;
  roleEditor.error = '';
  document.querySelector('#role-save').hidden = false;
  document.querySelector('[data-form="roles"] .form-error').textContent = '';
  document.querySelector('#role-editor-title').textContent = draft.name.trim() || 'Nová role';
  document.querySelector('#role-editor-color').className = `role-emblem ${draft.color}`;
  document.querySelectorAll('.role-switch').forEach(input => { input.checked = Boolean(draft[input.name]); });
  const teamScope = document.querySelector('[data-form="roles"] [name="teamScope"]');
  if (teamScope) teamScope.value = draft.teamScope;
  const preview = document.querySelector('#role-preview-items');
  if (preview) preview.innerHTML = rolePreview(roleVisibleSections(draft));
  const summary = document.querySelector('#role-access-summary');
  if (summary) summary.innerHTML = roleSummary(draft);
  document.querySelectorAll('[data-role-section]').forEach(group => {
    const keys = Object.keys(rolePermissionSections[Number(group.dataset.roleSection)].fields);
    const enabled = keys.filter(key => draft[key]).length;
    group.querySelector('[data-permission-count]').textContent = `${enabled} z ${keys.length} povoleno`;
  });
}

function applyRolePreset(id) {
  if (!id) { roleEditor.preset = ''; return; }
  const preset = rolePresets[id];
  const draft = roleEditor.draft;
  if (!preset || !draft || draft.id) return;
  const name = !draft.name.trim() || rolePresets[roleEditor.preset]?.name === draft.name ? preset.name : draft.name;
  const permissions = Object.fromEntries(rolePermissionKeys.map(key => [key, Number(preset.enabled.includes(key))]));
  roleEditor.preset = id;
  roleEditor.draft = validRolePermissions({ ...draft, ...permissions, name, color: preset.color,
    taskScope: preset.taskScope, teamScope: preset.teamScope });
  render();
  document.querySelector('#role-name')?.focus();
}

async function saveRoleDraft() {
  const draft = roleEditor.draft;
  if (!draft || roleEditor.saving || draft.id === 'admin') return;
  if (!draft.name.trim()) {
    roleEditor.tab = 'appearance';
    roleEditor.error = 'Vyplň název role.';
    render();
    document.querySelector('#role-name')?.focus();
    return;
  }
  roleEditor.saving = true;
  const { id, name, color, taskScope, teamScope, version } = draft;
  const permissions = Object.fromEntries(rolePermissionKeys.map(key => [key, Boolean(draft[key])]));
  try {
    const saved = await api(id ? `/roles/${id}` : '/roles', id ? 'PUT' : 'POST',
      { name, color, taskScope, teamScope, ...(id ? { version } : {}), ...permissions });
    roleEditor.roleId = saved.id;
    roleEditor.draft = null;
    roleEditor.error = '';
    await refreshWorkspace();
    notify('Role byla uložena.');
  } catch (error) {
    if (error.status === 409) await pullWorkspace().catch(() => {});
    roleEditor.error = error.message;
    render();
  } finally { roleEditor.saving = false; }
}

function confirmRoleDeletion(role) {
  const hadDraft = Boolean(roleEditor.draft);
  if (!role || role.id === 'admin' || role.id === 'member' || !leaveRoleEditor()) return;
  if (hadDraft) render();
  const count = data.members.filter(member => member.role === role.id).length;
  const replacements = Object.fromEntries(data.roles.filter(other => other.id !== 'admin' && other.id !== role.id)
    .map(other => [other.id, other.name]));
  const replacement = count ? `<p>Vybraná náhrada změní přístup všech, kdo mají tuto roli. Počet dotčených členů je ${count}.</p>
    <label class="field"><span>Náhradní role</span><select name="replacement" required>
      <option value="" selected disabled>Vyber roli</option>${options(replacements, '')}</select></label>` : '';
  modal('Smazat roli?', editForm('delete-role', role.id,
    `<p>Opravdu chceš smazat roli <strong>${esc(role.name)}</strong>?</p>${replacement}`, 'Smazat roli'));
}

function editEvent() {
  const event = data.event;
  modal('Upravit nastavení plesu', editForm('event', '',
    `<input type="hidden" name="version" value="${event.version}">` +
    input('name', 'Název plesu', event.name, 'text', 'required maxlength="80"') +
    input('date', 'Datum konání', event.date ?? '', 'date') +
    input('venue', 'Místo konání', event.venue, 'text', 'maxlength="120"') +
    select('theme', 'Barevný motiv', eventThemes, event.theme)), 'event');
}

function moneyInput(name, label, amount, required = false) {
  return input(name, label, amount == null ? '' : String(amount / 100).replace('.', ','), 'text',
    `inputmode="decimal" maxlength="11" ${required ? 'required' : ''}`);
}

function editBudget(entry) {
  const categories = [...new Set(data.budget.entries.map(row => row.category))]
    .sort((a, b) => a.localeCompare(b, 'cs'));
  modal(entry.id ? 'Upravit položku' : 'Přidat položku', editForm('budget', entry.id,
    `<input type="hidden" name="version" value="${entry.version ?? ''}">` +
    input('title', 'Název položky', entry.title, 'text', 'required maxlength="120"') +
    `<div class="fields-row">${select('direction', 'Typ', budgetDirections, entry.direction || 'expense')}
      ${select('paymentStatus', 'Stav platby', paymentStatuses, entry.paymentStatus || 'pending')}</div>
    <div class="fields-row">${input('date', 'Datum', entry.date ?? '', 'date')}
      ${input('category', 'Kategorie', entry.category, 'text', 'required maxlength="70" list="budget-categories"')}</div>
    <datalist id="budget-categories">${categories.map(category => `<option value="${esc(category)}"></option>`).join('')}</datalist>
      <div class="fields-row">${moneyInput('planned', 'Plánovaná částka (Kč)', entry.planned, true)}
      ${moneyInput('actual', 'Skutečná částka (Kč)', entry.actual)}</div>
    <p class="muted">U zaplacené položky se do prázdné skutečné částky doplní plánovaná částka.</p>` +
    textarea('note', 'Poznámka', entry.note, 1000)), 'budget');
}

function showCalendarExport(url) {
  const subscribed = data.calendarSubscribed || Boolean(url);
  modal('Export a odběr kalendáře', `<div class="calendar-export">
    <section><h3>Jednorázový import</h3><p class="muted">Soubor obsahuje aktuální stav kalendáře.</p>
      <a class="button quiet" href="/api/calendar/export" download>${icon('calendar')} Stáhnout soubor .ics</a>
    </section>
    <section><h3>Průběžný odběr</h3><p class="muted">Ve své aplikaci přidej kalendář z adresy URL. Odkaz zpřístupňuje tvoje viditelné termíny každému, kdo ho zná.</p>
      ${url ? input('calendarUrl', 'Soukromý odkaz k odběru', url, 'url', 'readonly') : ''}
      ${subscribed && !url ? '<p class="muted">Odběr je aktivní. Vytvořením nového odkazu přestane původní fungovat.</p>' : ''}
      <div class="card-actions">
        ${url ? button('Zkopírovat odkaz', 'copy-calendar-url', '', 'primary') :
          button(subscribed ? 'Vytvořit nový odkaz' : 'Vytvořit odkaz k odběru', 'start-calendar-subscription', '', 'primary')}
        ${subscribed ? button('Zrušit odběr', 'stop-calendar-subscription', '', 'danger') : ''}
      </div>
    </section></div>`, 'calendar-export');
}

function editBudgetLimit() {
  modal('Limit výdajů', editForm('budget-limit', '',
    `<input type="hidden" name="version" value="${data.budget.version}">` +
    moneyInput('expenseLimit', 'Limit výdajů (Kč)', data.budget.expenseLimit) +
    '<p class="muted">Prázdné pole zruší nastavený limit.</p>'), 'budget');
}

async function openTask(id, focusComment = false) {
  const task = item('tasks', id);
  if (!task) return;
  const type = `task-${id}`;
  const { checklists, comments, files, postComments, uploadFiles } = user.access;
  const contributes = isAdmin() || task.assignedToMe;
  modal(esc(task.title), `<div class="task-detail">
    <div class="detail-meta">${badge(task.status)}${task.priority === 'high' ? '<span class="priority">Vysoká priorita</span>' : ''}</div>
    <p class="description">${esc(task.description || 'Bez zadání')}</p>
    <dl class="details-grid"><div><dt>Zadal/a</dt><dd>${taskAuthor(task)}</dd></div>
      <div><dt>Hlavní odpovědná osoba</dt><dd>${taskOwner(task)}</dd></div>
      <div><dt>Další přiřazení</dt><dd>${assignments(task)}</dd></div>
      <div><dt>Plánovaný termín</dt><dd>${task.scheduled ? longDate(task.scheduled) : '—'}</dd></div>
      <div><dt>Deadline</dt><dd>${task.due ? longDate(task.due) : '—'}</dd></div></dl>
    <div class="detail-actions">${task.canChangeStatus ? select('detail-status', 'Změnit stav', statusNames, task.status) : ''}
      ${task.canEdit ? button('Upravit úkol', 'edit-task', '', 'quiet', `data-id="${id}"`) : ''}
      ${task.canDelete ? `<span id="task-deletion">${taskDeletionAction(task)}</span>` : ''}
      ${button('Zkopírovat odkaz', 'copy-task-url', '', 'quiet', `data-id="${id}"`)}</div>
    ${checklists ? `<section class="task-checklist" aria-labelledby="checklist-title">
      <header><h3 id="checklist-title">${icon('checklist')} Checklist</h3><span data-checklist-summary="${id}" aria-live="polite">${checklistSummary(task.checklist)}</span></header>
      <fieldset id="checklist-controls" aria-label="Položky checklistu" data-id="${id}"><p class="muted">Načítám checklist…</p></fieldset>
      <p class="form-error" id="checklist-error" aria-live="polite"></p>
    </section>` : ''}
    ${files ? `<section class="attachments"><h3>${icon('file')} Přílohy</h3><div id="task-attachments"><p class="muted">Načítám přílohy…</p></div>
      ${contributes && uploadFiles ? (data.storage.connected ? `<form data-form="attachment" data-id="${id}">
        <label class="field"><span>Vyber soubor (max. 10 MB)</span><input type="file" name="file" required></label>
        <p class="form-error" aria-live="polite"></p><button class="button quiet" type="submit">${icon('plus')} Nahrát přílohu</button>
      </form>` : `<p class="muted">Nahrávání se zpřístupní po připojení OneDrivu.</p>
        ${isAdmin() ? button('Přejít do úložiště', 'go-to-storage', 'file', 'quiet') : ''}`) : ''}
    </section>` : ''}
    ${comments ? `<section class="comments"><h3>${icon('message')} Komentáře</h3><div id="task-comments"><p class="muted">Načítám komentáře…</p></div>
      ${contributes && postComments ? `<form data-form="comment" data-id="${id}">${textarea('body', 'Nový komentář', '', 3000, 'required')}
      <p class="form-error" aria-live="polite"></p><button class="button primary" type="submit">Přidat komentář</button></form>` : ''}</section>` : ''}
  </div>`, type);
  if (task.canChangeStatus) dialog.querySelector('[name="detail-status"]').dataset.id = id;
  if (focusComment) dialog.querySelector('[name="body"]')?.focus();
  const sections = Promise.all([files && listAttachments(id), checklists && loadChecklist(id)]);
  if (!comments) return sections;
  try {
    const comments = await api(`/tasks/${id}/comments`);
    if (modalType !== type || !dialog.open) return;
    document.querySelector('#task-comments').innerHTML = comments.length ? comments.map(comment => `<article class="comment">
      ${avatar(comment, 'avatar small')}<div><div class="comment-meta"><strong>${esc(comment.name)}</strong>
      <time datetime="${new Date(comment.created).toISOString()}">${new Intl.DateTimeFormat('cs-CZ', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Prague' }).format(comment.created)}</time></div>
      <p>${esc(comment.body)}</p></div></article>`).join('') : '<p class="muted">Zatím bez komentářů.</p>';
  } catch (error) {
    if (modalType === type && dialog.open) document.querySelector('#task-comments').textContent = error.message;
  }
  await sections;
}

function taskDeletionAction(task) {
  if (!task.canDelete) return '';
  return task.hasAttachments ?
    `<button type="button" class="button danger" disabled aria-describedby="task-deletion-help">Smazat úkol</button>
      <small id="task-deletion-help" class="muted">${user.access.files ? 'Nejdřív odeber přílohy úkolu.' : 'Úkol má přílohy. O jejich odebrání požádej správce.'}</small>` :
    button('Smazat úkol', 'confirm-delete', '', 'danger', `data-id="${task.id}" data-type="tasks"`);
}

function updateTaskDeletion(task, hasAttachments) {
  task.hasAttachments = hasAttachments;
  const control = dialog.querySelector('#task-deletion');
  if (control && modalType === `task-${task.id}`) control.innerHTML = taskDeletionAction(task);
}

function showChecklist(controls, { items, canAdd, canComplete, canRename, canDelete }) {
  const id = Number(controls.dataset.id);
  const task = item('tasks', id);
  if (!task) return;
  const summary = { total: items.length, done: items.filter(item => item.done).length };
  task.checklist = summary;
  document.querySelectorAll(`[data-checklist-summary="${id}"]`).forEach(target => {
    target.innerHTML = checklistSummary(summary);
  });
  controls.innerHTML = `${items.length ? `<ul class="checklist-items">${items.map(row => `<li data-item="${row.id}" class="${row.done ? 'checked' : ''}">
    <div class="checklist-row"><label><input type="checkbox" name="checklist-done" data-item="${row.id}" ${row.done ? 'checked' : ''}
       ${canComplete ? '' : 'disabled'}><span>${esc(row.title)}</span></label>
      <div class="card-actions">
        ${canRename ? button('Upravit', 'edit-check-item', '', 'quiet', `aria-label="Upravit položku ${esc(row.title)}" aria-expanded="false"`) : ''}
        ${canDelete ? button('Odebrat', 'remove-check-item', '', 'danger', `aria-label="Odebrat položku ${esc(row.title)}"`) : ''}
      </div></div>
    ${canRename ? `<form class="checklist-edit" hidden data-form="checklist-edit" data-id="${id}" data-item="${row.id}">
      ${input('title', 'Název položky', row.title, 'text', 'required maxlength="240"')}
      <p class="form-error" aria-live="polite"></p><div class="card-actions">
      <button class="button primary" type="submit">Uložit položku</button></div>
    </form>` : ''}</li>`).join('')}</ul>` : '<p class="muted">Zatím bez položek.</p>'}
  ${canAdd ? `<form class="checklist-add" data-form="checklist-add" data-id="${id}">
    ${input('title', 'Nová položka', '', 'text', 'required maxlength="240" placeholder="Co je potřeba udělat?"')}
    <button class="button quiet" type="submit">${icon('plus')} Přidat položku</button><p class="form-error" aria-live="polite"></p>
  </form>` : ''}`;
}

async function loadChecklist(id) {
  const controls = dialog.querySelector('#checklist-controls');
  try {
    const result = await api(`/tasks/${id}/checklist`);
    if (controls.isConnected && dialog.open) showChecklist(controls, result);
  } catch (error) {
    if (controls.isConnected) controls.textContent = error.message;
  }
}

async function updateChecklist(controls, method, itemId, payload) {
  const id = controls.dataset.id;
  const draft = controls.querySelector('.checklist-add input')?.value || '';
  const errorBox = dialog.querySelector('#checklist-error');
  errorBox.textContent = '';
  controls.disabled = true;
  try {
    const result = await api(`/tasks/${id}/checklist${itemId ? `/${itemId}` : ''}`, method, payload);
    controls.disabled = false;
    if (controls.isConnected && dialog.open) {
      showChecklist(controls, result);
      const newItem = controls.querySelector('.checklist-add input');
      if (newItem && method !== 'POST') newItem.value = draft;
      (controls.querySelector(`input[data-item="${itemId}"]`) || newItem)?.focus();
    }
  } finally { controls.disabled = false; }
}

async function listAttachments(id) {
  const container = dialog.querySelector('#task-attachments');
  if (!container) return;
  try {
    const files = await api(`/tasks/${id}/attachments`);
    if (!container.isConnected) return;
    const task = item('tasks', id);
    if (task) updateTaskDeletion(task, files.length > 0);
    container.innerHTML = files.length ? `<ul class="attachment-list">${files.map(file =>
      `<li>${fileLink(id, file, user.access.downloadFiles)}<span class="muted">${fileSize(file.size)}</span>
        ${file.canRemove ? button('Odebrat', 'remove-attachment', '', 'danger', `data-id="${id}" data-file="${file.id}"`) : ''}</li>`).join('')}</ul>` :
      '<p class="muted">Zatím bez příloh.</p>';
  } catch (error) {
    if (container.isConnected) container.textContent = error.message;
  }
}

function prepareAccount(member) {
  const action = member.hasAccount ? 'Obnovit heslo' : 'Založit přihlašovací účet';
  modal(action, editForm(member.hasAccount ? 'reset-account' : 'account', member.id, `<p>${esc(member.name)} · ${esc(member.email)}</p><p class="muted">${member.hasAccount ?
    'Vygeneruje se nové dočasné heslo a člen bude odhlášen ze všech zařízení.' :
    'Vygeneruje se dočasné heslo, které si člen při prvním přihlášení změní.'}</p>
    ${member.active ? '' : '<p class="muted">Člena aktivujte, až mu budete chtít znovu povolit přihlášení.</p>'}`, action));
}

async function refreshWorkspace() {
  await pullWorkspace();
  taskFiles = page === 'files' ? await api('/files') : [];
  render();
}

// Na pozadí překreslujeme jen změněný přehled. Dialog má vlastní DOM a rozepsaný formulář zůstane otevřený.
async function refreshInBackground() {
  if (!user || user.mustChange || document.hidden || dragTask || backgroundRefresh) return;
  const controller = new AbortController();
  backgroundRefresh = controller;
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(refreshInterval)]);
  const currentUser = user;
  const currentPage = page;
  try {
    const workspace = await api('/workspace', 'GET', undefined, signal);
    const showFiles = visiblePage(workspace.user) === 'files';
    const files = showFiles ? await api('/files', 'GET', undefined, signal) : [];
    if (signal.aborted || document.hidden || dragTask || user !== currentUser || page !== currentPage) return;
    if (JSON.stringify(workspace) === JSON.stringify(data) && JSON.stringify(files) === JSON.stringify(taskFiles)) return;
    const focused = document.activeElement;
    const focusId = app.contains(focused) ? focused.id : '';
    const samePage = visiblePage(workspace.user) === page;
    if (samePage && focused?.tagName === 'SELECT') return;
    const taskId = routedTask || Number(/^task-(\d+)$/.exec(modalType)?.[1] || 0);
    applyWorkspace(workspace);
    taskFiles = files;
    if (taskId && !item('tasks', taskId)) {
      dialog.close();
      notify('Úkol už není dostupný.');
    }
    const openTask = taskId && item('tasks', taskId);
    if (openTask && modalType === `task-${taskId}`) updateTaskDeletion(openTask, openTask.hasAttachments);
    if (dialog.open && modalType === 'budget' && !user.access.budget) {
      dialog.close();
      notify('Oprávnění k úpravě rozpočtu se změnilo.');
    }
    if (dialog.open && modalType === 'calendar-export' && (!user.access.calendar || !user.access.calendarExport)) {
      dialog.close();
      notify('Oprávnění k exportu kalendáře se změnilo.');
    }
    if (samePage && page === 'roles' && roleEditor.draft) return;
    if (!samePage && !routedTask) writeRoute('replaceState', appPath(page));
    render(samePage);
    if (!dialog.open && samePage && focusId) {
      const replacement = document.getElementById(focusId);
      replacement?.focus({ preventScroll: true });
      if (replacement && focused.type === 'search') {
        replacement.setSelectionRange(focused.selectionStart, focused.selectionEnd, focused.selectionDirection);
      }
    }
  } catch {
    // Při výpadku spojení zůstává poslední přehled. Další kontrola proběhne automaticky.
  } finally {
    backgroundRefresh = null;
  }
}

async function changeStatus(id, status) {
  await api(`/tasks/${id}/status`, 'PATCH', { status });
  await refreshWorkspace();
  notify('Stav úkolu byl změněn.');
}

dialog.addEventListener('close', () => {
  if (dialog.open) return;
  modalType = '';
  if (routedTask) {
    routedTask = 0;
    if (history.state?.openedTask) history.back();
    else writeRoute('replaceState', appPath(page));
  }
  if (modalReturn?.isConnected) modalReturn.focus();
  else document.querySelector('#page-title')?.focus();
  void refreshInBackground();
});

// Vykreslení nahrazuje HTML jednotlivých stránek, proto posloucháme akce na document.
document.addEventListener('click', async event => {
  const target = event.target.closest('[data-action]');
  if (!target || target.disabled) return;
  const { action, page: next, view: nextView, status, date, type } = target.dataset;
  const id = Number(target.dataset.id);
  if (target.tagName === 'A') {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button > 0) return;
    event.preventDefault();
  }
  try {
    switch (action) {
      case 'nav': await choosePage(next); break;
      case 'menu': mobileOpen = !mobileOpen; render(); break;
      case 'view-done': if (await choosePage('tasks')) { scope = 'done'; render(); } break;
      case 'view':
        view = nextView;
        try { localStorage.setItem(`maturak-task-view-${user.id}`, view); } catch { /* Volba platí pro tuto návštěvu. */ }
        render();
        document.querySelector(`[data-view="${view}"]`).focus();
        break;
      case 'new-task': editTask(target.dataset.team ? { teams: [Number(target.dataset.team)] } : {}, status); break;
      case 'open-task': {
        await pullWorkspace();
        if (item('tasks', id)) {
          routedTask = id;
          writeRoute('pushState', appPath('tasks', id), { openedTask: true });
          await openTask(id);
        }
        else { render(); notify('Úkol už není dostupný.'); }
        break;
      }
      case 'quick-task-status':
        target.disabled = true;
        try { await changeStatus(id, status); } finally { target.disabled = false; }
        break;
      case 'copy-task-url': {
        const url = new URL(appPath('tasks', id), location.origin).href;
        try {
          await navigator.clipboard.writeText(url);
          notify('Odkaz na úkol byl zkopírován.');
        } catch {
          modal('Odkaz na úkol', input('taskUrl', 'Odkaz ke zkopírování', url, 'url', 'readonly'));
          dialog.querySelector('[name="taskUrl"]').select();
        }
        break;
      }
      case 'edit-task': editTask(item('tasks', id)); break;
      case 'edit-check-item': {
        const form = target.closest('li').querySelector('.checklist-edit');
        form.hidden = !form.hidden;
        target.setAttribute('aria-expanded', String(!form.hidden));
        if (!form.hidden) form.elements.title.focus();
        break;
      }
      case 'remove-check-item': {
        if (!window.confirm('Odebrat tuto položku z checklistu?')) break;
        const controls = target.closest('#checklist-controls');
        try {
          await updateChecklist(controls, 'DELETE', target.closest('li').dataset.item);
        } catch (error) {
          if (controls.isConnected) dialog.querySelector('#checklist-error').textContent = error.message;
        }
        break;
      }
      case 'new-team': editTeam(); break;
      case 'edit-team': editTeam(item('teams', id)); break;
      case 'new-member': editMember(); break;
      case 'edit-member': editMember(item('members', id)); break;
      case 'delete-member': {
        const member = item('members', id);
        if (!member) { notify('Člen už není dostupný.'); break; }
        modal('Smazat člena?', editForm('delete', id,
          `<input type="hidden" name="resource" value="members">
          <p>Chceš smazat člena <strong>${esc(member.name)}</strong>?</p>
          <p>Člen zmizí z adresáře, skupin a přiřazených úkolů. Přihlašovací účet se zruší. Úkoly, komentáře a přílohy zůstanou v historii.</p>`,
          'Smazat člena'));
        break;
      }
      case 'new-role': selectRole(''); break;
      case 'select-role': selectRole(target.dataset.role); break;
      case 'toggle-role-section': {
        const section = rolePermissionSections[Number(target.dataset.section)];
        if (!section || roleEditor.saving) break;
        roleEditor.draft = toggleRolePermissions(selectedRole(), Object.keys(section.fields), target.dataset.enable === '1');
        syncRoleDraft();
        break;
      }
      case 'role-tab':
        roleEditor.tab = target.dataset.tab;
        render();
        document.querySelector(`#role-tab-${roleEditor.tab}`)?.focus();
        break;
      case 'discard-role':
        if (roleEditor.roleId) {
          roleEditor.draft = null;
          roleEditor.error = '';
        } else roleEditor = newRoleEditor('member', roleEditor.roleQuery);
        render();
        document.querySelector('#role-editor-title')?.focus();
        break;
      case 'move-role-member': {
        if (roleEditor.draft) { notify('Nejdřív ulož nebo zahoď změny role.'); break; }
        target.disabled = true;
        try {
          await api(`/members/${id}/role`, 'PATCH', { role: target.dataset.role, previousRole: target.dataset.fromRole });
          await refreshWorkspace();
          notify('Role člena byla změněna.');
        } catch (error) {
          if (error.status === 409 || error.status === 404) await refreshWorkspace().catch(() => {});
          throw error;
        } finally { target.disabled = false; }
        break;
      }
      case 'delete-role': confirmRoleDeletion(item('roles', target.dataset.role)); break;
      case 'edit-event': editEvent(); break;
      case 'event-date': {
        if (await choosePage('calendar') && data.event.date) {
          calendarDay = data.event.date;
          month = makeMonth(localDate(calendarDay));
          render();
          document.querySelector(`[data-date="${calendarDay}"]`)?.focus();
        }
        break;
      }
      case 'new-budget': editBudget({}); break;
      case 'edit-budget':
      case 'delete-budget': {
        const entry = data.budget.entries.find(row => row.id === id);
        if (!entry) { notify('Položka už není dostupná.'); break; }
        if (action === 'edit-budget') editBudget(entry);
        else modal('Smazat položku rozpočtu?', editForm('budget-delete', entry.id,
          `<input type="hidden" name="version" value="${entry.version}"><p>${esc(entry.title)}
            · ${formatMoney(entry.actual ?? entry.planned)}</p>`, 'Smazat položku'), 'budget');
        break;
      }
      case 'edit-budget-limit': editBudgetLimit(); break;
      case 'calendar-export': showCalendarExport(); break;
      case 'start-calendar-subscription': {
        target.disabled = true;
        try {
          const { url } = await api('/calendar/subscription', 'POST');
          await pullWorkspace();
          if (dialog.open && modalType === 'calendar-export') showCalendarExport(url);
        } finally { target.disabled = false; }
        break;
      }
      case 'stop-calendar-subscription': {
        target.disabled = true;
        try {
          await api('/calendar/subscription', 'DELETE');
          await pullWorkspace();
          if (dialog.open && modalType === 'calendar-export') showCalendarExport();
          notify('Odběr kalendáře byl zrušen.');
        } finally { target.disabled = false; }
        break;
      }
      case 'copy-calendar-url': {
        const field = dialog.querySelector('[name="calendarUrl"]');
        if (navigator.clipboard) {
          try {
            await navigator.clipboard.writeText(field.value);
            notify('Odkaz byl zkopírován.');
            break;
          } catch { /* Při nedostupné schránce vybereme text pro ruční kopírování. */ }
        }
        field.focus();
        field.select();
        notify('Odkaz je vybraný ke zkopírování.');
        break;
      }
      case 'go-to-storage': routedTask = 0; dialog.close(); await choosePage('storage'); break;
      case 'connect-onedrive': {
        target.disabled = true;
        try {
          const { url } = await api('/onedrive/connect', 'POST');
          location.assign(url);
        } finally { target.disabled = false; }
        break;
      }
      case 'remove-attachment': {
        modal('Odebrat přílohu?', editForm('remove-attachment', id,
          `<input type="hidden" name="attachment" value="${target.dataset.file}">
          <p>Soubor se odstraní z úkolu i z úložiště.</p>`, 'Odebrat přílohu'));
        break;
      }
      case 'team-tasks': if (await choosePage('tasks')) { groupFilter = item('teams', id) ? String(id) : ''; render(); } break;
      case 'prepare-account': prepareAccount(item('members', id)); break;
      case 'revoke-account': {
        const member = item('members', id);
        modal('Zrušit přihlašovací účet?', editForm('revoke-account', id,
          `<p>Člen <strong>${esc(member.name)}</strong> bude odhlášen a jeho heslo přestane platit.
          V seznamu členů, skupinách a historii úkolů zůstane.</p>`, 'Zrušit účet'));
        break;
      }
      case 'close': dialog.close(); break;
      case 'demo':
        target.disabled = true;
        try { await api('/demo', 'POST'); await load(); } finally { target.disabled = false; }
        break;
      case 'logout':
        await api('/logout', 'POST');
        backgroundRefresh?.abort();
        if (dialog.open) dialog.close();
        user = null;
        routedTask = 0;
        writeRoute('replaceState', '/');
        roleEditor = newRoleEditor();
        page = 'overview';
        data = { teams: [], members: [], tasks: [], calendarTasks: [], roles: [] };
        taskFiles = [];
        render();
        break;
      case 'profile':
        modal('Můj účet', `<p class="member-name">${avatar(user)} <strong>${esc(user.name)}</strong>${user.email ? `<span>${esc(user.email)}</span>` : ''}</p>
          <div class="card-actions">${user.hasAccount ? button('Změnit heslo', 'password', 'key', 'quiet') : ''}
          ${button('Odhlásit se', 'logout', 'logout', 'quiet')}</div>`);
        break;
      case 'password': modal('Změnit heslo', editForm('password', '', passwordInputs(), 'Uložit heslo')); break;
      case 'month-prev':
      case 'month-next':
        month = new Date(month.getFullYear(), month.getMonth() + (action === 'month-prev' ? -1 : 1), 1);
        calendarDay = ''; render(); document.querySelector(`[data-action="${action}"]`).focus(); break;
      case 'month-today': month = makeMonth(localDate(today())); calendarDay = today(); render(); document.querySelector('[data-action="month-today"]').focus(); break;
      case 'calendar-day': calendarDay = date === calendarDay ? '' : date; render(); document.querySelector(`[data-date="${date}"]`).focus(); break;
      case 'confirm-delete': {
        const task = type === 'tasks';
        if (task && item('tasks', id)?.hasAttachments) { notify('Nejdřív odeber přílohy úkolu.'); break; }
        modal(task ? 'Smazat úkol?' : 'Smazat skupinu?', editForm('delete', id,
          `<input type="hidden" name="resource" value="${type}"><p>${task ?
            'Úkol, jeho checklist a komentáře budou trvale smazány.' : 'Skupina bude odstraněna z úkolů a ze seznamu skupin.'}</p>`, 'Potvrdit smazání'));
        break;
      }
      case 'copy-password': {
        const value = dialog.querySelector('input[name="temporary"]');
        if (!navigator.clipboard) { value.select(); notify('Heslo je vybrané ke zkopírování.'); break; }
        await navigator.clipboard.writeText(value.value);
        notify('Heslo bylo zkopírováno.');
        break;
      }
    }
  } catch (error) {
    notify(error.message);
  }
});

document.addEventListener('input', event => {
  const control = event.target;
  if (control.id === 'role-name') updateRoleField(control);
  if (control.id === 'role-search') {
    roleEditor.roleQuery = control.value;
    document.querySelector('#role-list').innerHTML = roleList(data.roles, data.members, selectedRole()?.id, control.value);
  }
  if (control.id === 'role-permission-search') {
    roleEditor.permissionQuery = control.value;
    document.querySelector('#role-permission-results').innerHTML = rolePermissions(selectedRole(), control.value, roleEditor.openSections);
  }
  if (control.id === 'role-member-search') {
    roleEditor.memberQuery = control.value;
    const role = selectedRole();
    if (role?.id) document.querySelector('#role-member-results').innerHTML = roleMembers(data, role, control.value);
  }
  if (event.target.id === 'task-search') {
    query = event.target.value;
    document.querySelector('#task-results').innerHTML = taskResults();
  }
  if (event.target.id === 'file-search') {
    query = event.target.value;
    document.querySelector('#file-results').innerHTML = fileTable(taskFiles, query, user.access.downloadFiles);
  }
  if (event.target.id === 'budget-search') {
    query = event.target.value;
    renderBudgetResults();
  }
});

function renderBudgetResults() {
  document.querySelector('#budget-results').innerHTML = budgetTable(data.budget.entries, user.access, budgetDirection, query, budgetPaymentStatus);
}

document.addEventListener('change', async event => {
  const control = event.target;
  if (control.form?.dataset.form === 'roles') {
    if (control.name === 'rolePreset') applyRolePreset(control.value);
    else updateRoleField(control);
    return;
  }
  if (control.name === 'budget-direction') {
    budgetDirection = control.value;
    renderBudgetResults();
  }
  if (control.name === 'budget-payment-status') {
    budgetPaymentStatus = control.value;
    renderBudgetResults();
  }
  if (control.name === 'members' && control.closest('.team-grant-row')) {
    const grant = control.closest('.team-grant-row').querySelector('[name="assigners"]');
    grant.disabled = !control.checked;
    if (!control.checked) grant.checked = false;
  }
  if (!isAdmin() && control.name === 'teams' && control.form?.dataset.form === 'tasks') {
    const fields = new FormData(control.form);
    control.form.querySelector('.task-people').innerHTML = taskPeople(fields.getAll('teams').map(Number),
      Number(fields.get('ownerId')) || null, fields.getAll('members').map(Number), true);
  }
  if (control.name === 'checklist-done') {
    const controls = control.closest('#checklist-controls');
    const done = control.checked;
    try {
      await updateChecklist(controls, 'PATCH', control.dataset.item, { done });
    } catch (error) {
      control.checked = !done;
      if (controls.isConnected) dialog.querySelector('#checklist-error').textContent = error.message;
    }
    return;
  }
  if (control.id === 'task-scope' || control.id === 'task-group') {
    if (control.id === 'task-scope') scope = control.value;
    else groupFilter = control.value;
    document.querySelector('#task-results').innerHTML = taskResults();
  }
  if (control.name === 'detail-status') {
    const id = Number(control.dataset.id);
    control.disabled = true;
    try {
      await changeStatus(id, control.value);
      if (dialog.open && modalType === `task-${id}`) await openTask(id);
    } catch (error) {
      control.value = item('tasks', id)?.status || 'todo';
      notify(error.message);
    } finally { control.disabled = false; }
  }
});

document.addEventListener('toggle', event => {
  const section = event.target;
  if (roleEditor.permissionQuery || !section.matches?.('[data-role-section]')) return;
  const index = Number(section.dataset.roleSection);
  if (section.open) roleEditor.openSections.add(index);
  else roleEditor.openSections.delete(index);
}, true);

document.addEventListener('submit', async event => {
  const form = event.target;
  if (!form.matches('[data-form]')) return;
  event.preventDefault();
  const type = form.dataset.form;
  const id = form.dataset.id;
  if (type === 'roles') {
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try { await saveRoleDraft(); } finally { submit.disabled = false; }
    return;
  }
  const fields = new FormData(form);
  const payload = Object.fromEntries(fields);
  const submit = form.querySelector('button[type="submit"]');
  const errorBox = form.querySelector('.form-error');
  submit.disabled = true;
  errorBox.textContent = '';
  try {
    if (type === 'login') { await api('/login', 'POST', payload); await load(); return; }
    if (type === 'password' || type === 'first-password') {
      if (payload.password !== payload.confirm) throw new Error('Zadaná nová hesla se liší.');
      await api('/password', 'POST', { current: payload.current, password: payload.password });
      if (dialog.open) dialog.close();
      await load();
      notify('Heslo bylo změněno.');
      return;
    }
    if (type === 'comment') {
      await api(`/tasks/${id}/comments`, 'POST', payload);
      if (dialog.open && modalType === `task-${id}`) await openTask(Number(id), true);
      return;
    }
    if (type === 'checklist-add' || type === 'checklist-edit') {
      await updateChecklist(form.closest('#checklist-controls'), type === 'checklist-add' ? 'POST' : 'PATCH',
        form.dataset.item, { title: payload.title });
      return;
    }
    if (type === 'attachment') {
      if (!payload.file.size) throw new Error('Vyber soubor s nenulovou velikostí.');
      if (payload.file.size > data.storage.maxBytes) throw new Error('Soubor může mít nejvýše 10 MB.');
      await api(`/tasks/${id}/attachments`, 'POST', payload.file);
      form.reset();
      if (modalType === `task-${id}`) await listAttachments(Number(id));
      if (page === 'files') await refreshWorkspace();
      notify('Příloha byla nahraná.');
      return;
    }
    if (type === 'remove-attachment') {
      await api(`/tasks/${id}/attachments/${payload.attachment}`, 'DELETE');
      if (page === 'files') await refreshWorkspace();
      await openTask(Number(id));
      notify('Příloha byla odebraná.');
      return;
    }
    if (type === 'account' || type === 'reset-account') {
      const creating = type === 'account';
      const credentials = await api(`/members/${id}/account`, creating ? 'POST' : 'PATCH',
        creating ? { create: true } : undefined);
      modal('Přihlašovací údaje', `<p class="muted">Předejte členovi e-mail a dočasné heslo. Heslo se zobrazí pouze v tomto okně.</p>
        ${input('account-email', 'E-mail', credentials.email, 'email', 'readonly')}
        ${input('temporary', 'Dočasné heslo', credentials.password, 'text', 'readonly autocomplete="off"')}
        <div class="form-actions">${button('Kopírovat heslo', 'copy-password', '', 'quiet')}${button('Hotovo', 'close', 'check', 'primary')}</div>`);
      await refreshWorkspace();
      return;
    }
    if (type === 'revoke-account') {
      await api(`/members/${id}/account`, 'DELETE');
      dialog.close();
      await refreshWorkspace();
      notify('Přihlašovací účet byl zrušen.');
      return;
    }
    if (type === 'delete-role') {
      await api(`/roles/${id}`, 'DELETE', payload);
      if (roleEditor.roleId === id) roleEditor = newRoleEditor('member', roleEditor.roleQuery);
    } else if (type === 'budget-delete') {
      await api(`/budget/${id}`, 'DELETE', { version: Number(payload.version) });
    } else if (type === 'budget-limit' || type === 'event') {
      await api(type === 'event' ? '/event' : '/budget/limit', 'PUT', { ...payload, version: Number(payload.version) });
    } else if (type === 'delete') {
      await api(`/${payload.resource}/${id}`, 'DELETE');
      if (payload.resource === 'teams' && groupFilter === id) groupFilter = '';
    } else {
      if (type === 'teams') {
        if (fields.has('includeMembers')) payload.members = fields.getAll('members').map(Number);
        if (fields.has('includeAssigners')) payload.assigners = fields.getAll('assigners').map(Number);
        delete payload.includeMembers;
        delete payload.includeAssigners;
      }
      if (type === 'tasks') {
        if (fields.has('includeAssignments')) {
          payload.teams = fields.getAll('teams').map(Number);
          payload.members = fields.getAll('members').map(Number);
        }
        delete payload.includeAssignments;
        if (fields.has('ownerId')) payload.ownerId = payload.ownerId ? Number(payload.ownerId) : null;
      }
      if (type === 'members') payload.active = payload.active === '1';
      if (type === 'budget') payload.version = Number(payload.version);
      await api(`/${type}${id ? `/${id}` : ''}`, id ? 'PUT' : 'POST', payload);
    }
    if (dialog.open) dialog.close();
    await refreshWorkspace();
    notify(type === 'delete-role' ? 'Role byla smazána.' :
      type === 'delete' || type === 'budget-delete' ? 'Záznam byl smazán.' : 'Změny byly uloženy.');
  } catch (error) {
    if (errorBox.isConnected) errorBox.textContent = error.message;
    else notify(error.message);
  } finally { submit.disabled = false; }
});

document.addEventListener('dragstart', event => {
  const card = event.target.closest('[data-drag-task]');
  if (!card) return;
  dragTask = Number(card.dataset.dragTask);
  event.dataTransfer.setData('text/plain', String(dragTask));
  event.dataTransfer.effectAllowed = 'move';
});

document.addEventListener('dragover', event => {
  const column = event.target.closest('[data-drop-status]');
  if (!column || !dragTask) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  document.querySelector('.drop-target')?.classList.remove('drop-target');
  column.classList.add('drop-target');
});

function clearDrag() {
  dragTask = 0;
  document.querySelector('.drop-target')?.classList.remove('drop-target');
}

document.addEventListener('dragend', clearDrag);
document.addEventListener('drop', async event => {
  const column = event.target.closest('[data-drop-status]');
  if (!column || !dragTask) return;
  event.preventDefault();
  const id = dragTask;
  const status = column.dataset.dropStatus;
  clearDrag();
  if (item('tasks', id)?.status === status) return;
  try { await changeStatus(id, status); } catch (error) { notify(error.message); }
});

load().catch(error => {
  app.innerHTML = `<main class="loading"><h1>Maturák</h1><p role="alert">${esc(error.message)}</p>
    <button class="button primary" id="retry">Zkusit znovu</button></main>`;
  document.querySelector('#retry').onclick = () => location.reload();
});
setInterval(refreshInBackground, refreshInterval);
window.addEventListener('popstate', () => {
  if (!user || user.mustChange) return;
  const path = location.pathname;
  void pullWorkspace().then(() => {
    if (location.pathname === path) return showLocation();
  }).catch(error => notify(error.message));
});
document.addEventListener('focusout', event => {
  if (event.target.tagName === 'SELECT') void refreshInBackground();
});
document.addEventListener('visibilitychange', refreshInBackground);
window.addEventListener('online', refreshInBackground);
