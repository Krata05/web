import { avatar, budgetDirections, button, editForm, empty, esc, eventThemes, fileLink, fileSize, formatMoney,
  icon, longDate, paymentStatuses, select, shortDate, today } from './ui.js';
import { appPath } from './routes.js';

const calendarKinds = { deadline: 'Deadline', scheduled: 'Termín', prom: 'Ples' };

// Stránky jen vykreslují předaná data. Síťové požadavky a akce obsluhuje app.js.
export function calendar(month, calendarDay, calendarTasks, showTasks, event, allowExport) {
  const year = month.getFullYear();
  const index = month.getMonth();
  const first = (month.getDay() + 6) % 7;
  const count = new Date(year, index + 1, 0).getDate();
  const prefix = `${year}-${String(index + 1).padStart(2, '0')}`;
  const heading = month.toLocaleDateString('cs-CZ', { month: 'long', year: 'numeric' });
  const entries = [];
  if (event.date?.startsWith(prefix)) entries.push({ date: event.date, kind: 'prom', task: { title: event.name } });
  for (const task of calendarTasks) {
    if (task.due?.startsWith(prefix)) entries.push({ date: task.due, kind: 'deadline', task });
    if (task.scheduled?.startsWith(prefix)) entries.push({ date: task.scheduled, kind: 'scheduled', task });
  }
  entries.sort((a, b) => a.date.localeCompare(b.date));
  const entriesHtml = values => values.map(({ date, kind, task }) => {
    const opensTask = showTasks && task.id;
    const tag = opensTask ? 'a' : 'div';
    const action = opensTask ? `href="${appPath('tasks', task.id)}" data-action="open-task" data-id="${task.id}"` : '';
    return `<${tag} class="calendar-event ${kind}" ${action} title="${esc(task.title)}">
      <span>${shortDate(date)} · ${calendarKinds[kind]}</span><strong>${esc(task.title)}</strong></${tag}>`;
  }).join('');
  const cells = Array.from({ length: Math.ceil((first + count) / 7) * 7 }, (_, i) => {
    const day = i - first + 1;
    if (day < 1 || day > count) return '<div class="calendar-blank" aria-hidden="true"></div>';
    const date = `${prefix}-${String(day).padStart(2, '0')}`;
    const events = entries.filter(entry => entry.date === date);
    const kinds = Object.keys(calendarKinds).filter(kind => events.some(entry => entry.kind === kind));
    return `<div class="calendar-cell ${date === today() ? 'today' : ''} ${date === calendarDay ? 'chosen' : ''}">
      <button class="calendar-day" data-action="calendar-day" data-date="${date}" aria-label="${longDate(date)}, ${events.length} položek${kinds.length ?
        ', ' + kinds.map(kind => calendarKinds[kind]).join(', ') : ''}" aria-pressed="${date === calendarDay}">${day}</button>
      ${kinds.length ? `<span class="calendar-markers" aria-hidden="true">${kinds.map(kind => `<i class="calendar-dot ${kind}"></i>`).join('')}</span>` : ''}
      ${entriesHtml(events)}</div>`;
  }).join('');
  const selected = calendarDay ? entries.filter(entry => entry.date === calendarDay) : entries;
  return `<div class="section-intro"><p class="page-description">Termín plesu, plánované termíny a deadliny úkolů.</p>
    ${allowExport ? button('Export a odběr', 'calendar-export', 'calendar', 'quiet') : ''}</div>
    <section class="panel calendar-panel">
      <header class="panel-head"><h2 class="month-title">${heading}</h2><div class="calendar-controls">
        ${button('', 'month-prev', 'left', 'icon-button quiet', 'aria-label="Předchozí měsíc"')}
        ${button('Dnes', 'month-today', '', 'quiet')}
        ${button('', 'month-next', 'right', 'icon-button quiet', 'aria-label="Další měsíc"')}
      </div></header>
      <div class="calendar-grid">${['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'].map(day => `<div class="weekday">${day}</div>`).join('')}${cells}</div>
      <div class="calendar-key" aria-hidden="true">${Object.entries(calendarKinds).map(([kind, label]) =>
        `<span><i class="calendar-dot ${kind}"></i>${label}</span>`).join('')}</div>
      <div class="calendar-agenda ${calendarDay ? 'day-selected' : ''}"><h3>${calendarDay ? longDate(calendarDay) : 'Termíny tento měsíc'}</h3>
        ${selected.length ? entriesHtml(selected) : '<p class="muted">Žádné termíny.</p>'}</div>
    </section>`;
}

export function eventSettingsPage(event) {
  return `<section class="panel team-card settings-panel">
    <dl class="details-grid">
      <div><dt>Název</dt><dd>${esc(event.name)}</dd></div>
      <div><dt>Datum konání</dt><dd>${event.date ? longDate(event.date) : 'Zatím neurčeno'}</dd></div>
      <div><dt>Místo konání</dt><dd>${esc(event.venue || 'Zatím neurčeno')}</dd></div>
      <div><dt>Barevný motiv</dt><dd>${eventThemes[event.theme]}</dd></div>
    </dl>
    ${button('Upravit nastavení', 'edit-event', 'settings', 'primary')}</section>`;
}

export function filteredBudget(entries, direction, query, paymentStatus) {
  const search = query.trim().toLocaleLowerCase('cs');
  return entries.filter(row => (!direction || row.direction === direction) &&
    (!paymentStatus || row.paymentStatus === paymentStatus) &&
    `${row.title} ${row.category} ${row.note}`.toLocaleLowerCase('cs').includes(search));
}

export function budgetTable(entries, access, direction, query, paymentStatus) {
  const canAct = access.editBudget || access.deleteBudget;
  const filtered = filteredBudget(entries, direction, query, paymentStatus);
  if (!filtered.length) return empty(entries.length ? 'Žádná shoda' : 'Zatím žádné položky',
    entries.length ? 'Změň hledaný výraz nebo filtr.' : 'Příjmy a výdaje se zobrazí po přidání první položky.', 'wallet');
  return `<div class="table-wrap"><table class="budget-table">
    <thead><tr><th>Položka</th><th>Typ</th><th>Stav platby</th><th>Datum</th><th>Plán</th><th>Skutečnost</th>${canAct ? '<th>Akce</th>' : ''}</tr></thead>
    <tbody>${filtered.map(row => `<tr id="budget-row-${row.id}" tabindex="-1">
      <td><strong>${esc(row.title)}</strong><small>${esc(row.category)}${row.note ? ` · ${esc(row.note)}` : ''}</small></td>
      <td><span class="label ${row.direction === 'income' ? 'mint' : 'peach'}">${budgetDirections[row.direction]}</span></td>
      <td><span class="label ${row.paymentStatus === 'paid' ? 'mint' : 'amber'}">${paymentStatuses[row.paymentStatus]}</span></td>
      <td>${row.date ? longDate(row.date) : '—'}</td>
      <td class="budget-money">${formatMoney(row.planned)}</td>
      <td class="budget-money">${row.actual === null ? '—' : formatMoney(row.actual)}</td>
      ${canAct ? `<td>${access.editBudget ? button('Upravit', 'edit-budget', '', 'quiet', `data-id="${row.id}"`) : ''}
        ${access.editBudget && row.paymentStatus === 'pending' ? button('Označit jako zaplacené', 'pay-budget', '', 'quiet', `data-id="${row.id}"`) : ''}
        ${access.deleteBudget ? button('Smazat', 'delete-budget', '', 'danger', `data-id="${row.id}"`) : ''}</td>` : ''}
    </tr>`).join('')}</tbody></table></div>`;
}

export function budgetPage({ entries, expenseLimit }, access, direction, query, paymentStatus) {
  const sums = { income: { planned: 0, actual: 0 }, expense: { planned: 0, actual: 0 } };
  let unpaidExpenses = 0;
  for (const entry of entries) {
    sums[entry.direction].planned += entry.planned;
    sums[entry.direction].actual += entry.actual ?? 0;
    if (entry.direction === 'expense' && entry.paymentStatus === 'pending') {
      unpaidExpenses += Math.max(0, entry.planned - (entry.actual ?? 0));
    }
  }
  const balance = { planned: sums.income.planned - sums.expense.planned, actual: sums.income.actual - sums.expense.actual };
  const remaining = expenseLimit === null ? null : expenseLimit - sums.expense.planned;
  return `<div class="section-intro"><p class="page-description">Plánované a skutečné příjmy a výdaje plesu.</p>
      <div class="card-actions">${button('Exportovat CSV', 'export-budget', '', 'quiet')}
      ${access.createBudget ? button('Přidat položku', 'new-budget', 'plus', 'primary') : ''}</div></div>
    <div class="budget-summary">${Object.entries({ Příjmy: sums.income, Výdaje: sums.expense, 'Skutečné saldo': balance }).map(([label, total]) =>
      `<section class="panel budget-stat"><h2>${label}</h2>
        <strong class="${total.actual < 0 ? 'budget-over' : ''}">${formatMoney(total.actual)}</strong>
        <span class="muted">Skutečnost</span>
        <span class="budget-plan">Plán <b>${formatMoney(total.planned)}</b></span></section>`).join('')}
      <section class="panel budget-stat"><h2>Po úhradě čekajících výdajů</h2>
        <strong class="${balance.actual < unpaidExpenses ? 'budget-over' : ''}">${formatMoney(balance.actual - unpaidExpenses)}</strong>
        <span class="muted">Zbývá uhradit ${formatMoney(unpaidExpenses)}</span></section></div>
    <section class="panel budget-limit"><div><h2>Limit výdajů</h2>
      <p>${expenseLimit === null ? 'Zatím nenastavený' : formatMoney(expenseLimit)}</p>
      ${remaining === null ? '' : `<span class="${remaining < 0 ? 'budget-over' : 'muted'}">${remaining < 0 ?
        'Plán překračuje limit o' : 'V plánu zbývá'} ${formatMoney(Math.abs(remaining))}</span>`}</div>
      ${access.setBudgetLimit ? button(expenseLimit === null ? 'Nastavit limit' : 'Upravit limit', 'edit-budget-limit', '', 'quiet') : ''}</section>
    <div class="toolbar"><label class="search">${icon('search')}<input id="budget-search" type="search"
      aria-label="Hledat položku rozpočtu" placeholder="Hledat položku nebo kategorii" value="${esc(query)}"></label>
      ${select('budget-direction', 'Typ položky', { '': 'Všechny typy', ...budgetDirections }, direction)}
      ${select('budget-payment-status', 'Stav platby', { '': 'Všechny stavy', ...paymentStatuses }, paymentStatus)}</div>
    <section class="panel" id="budget-results">${budgetTable(entries, access, direction, query, paymentStatus)}</section>`;
}

export function teamPage(data, admin, showTasks) {
  const canCreate = admin || data.user.access.createGroups;
  return `<div class="section-intro"><p class="page-description">Týmy pro jednotlivé části příprav.</p>${canCreate ? button('Nová skupina', 'new-team', 'plus', 'primary') : ''}</div>
    <div class="team-grid">${data.teams.map(team => {
      const members = team.members.map(id => data.members.find(member => member.id === id)).filter(Boolean);
      return `<section class="panel team-card"><div class="team-card-heading"><span class="stat-icon ${team.color}">${icon('layers')}</span>
        <div><h2>${esc(team.name)}</h2><span class="muted">Členové · ${members.length}</span></div></div>
        <p>${esc(team.description || 'Bez popisu')}</p><div class="team-members">${members.map(member => `<span>${avatar(member, 'avatar small')} ${esc(member.name)}</span>`).join('')}</div>
        <div class="card-actions">${showTasks ? button('Úkoly skupiny', 'team-tasks', 'checklist', 'quiet', `data-id="${team.id}"`) : ''}
          ${data.user.access.groupFiles && (data.user.access.teamScope === 'all' || team.members.includes(data.user.id)) ?
            button('Soubory skupiny', 'team-files', 'file', 'quiet', `data-id="${team.id}"`) : ''}
          ${admin || (data.user.access.createGroupTasks && data.taskCreationTeams.some(group => group.id === team.id)) ?
            button('Zadat úkol', 'new-task', 'plus', 'quiet', `data-team="${team.id}"`) : ''}
          ${team.canEdit || team.canEditMembers ? button('Upravit', 'edit-team', '', 'quiet', `data-id="${team.id}"`) : ''}
          ${team.canDelete ? button('Smazat', 'confirm-delete', '', 'danger', `data-id="${team.id}" data-type="teams"`) : ''}</div></section>`;
    }).join('')}</div>${data.teams.length ? '' : `<div class="panel">${empty('Žádné skupiny', canCreate ? 'Založte první skupinu.' : 'Skupiny se zobrazí po přiřazení.', 'layers')}</div>`}`;
}

export function memberPage(data, user, admin, canPreviewMembers = false) {
  if (!admin) {
    const active = data.members.filter(member => member.active);
    return `<p class="page-description">Adresář aktivních členů organizačního týmu.</p>
      <section class="panel">${active.length ? `<ul class="directory-list">${active.map(member =>
        `<li class="member-name" id="member-row-${member.id}" tabindex="-1">${avatar(member)}<strong>${esc(member.name)}</strong>
          ${member.email ? `<span class="muted">${esc(member.email)}</span>` : ''}</li>`).join('')}</ul>` :
        empty('Žádní členové', '', 'users')}</section>`;
  }
  return `<div class="section-intro"><p class="page-description">Seznam členů, přístupové role a přihlašovací účty.</p>
    <div class="card-actions">${button('Hromadně odeslat hesla', 'email-passwords', 'key', 'quiet')}
      ${button('Přidat člena', 'new-member', 'plus', 'primary')}</div></div>
    <section class="panel">${!data.members.length ? empty('Žádní členové', 'Přidejte prvního člena.', 'users') : `
      <div class="table-wrap"><table><thead><tr><th>Jméno</th><th>E-mail</th><th>Role</th><th>Účet</th><th>Správa</th></tr></thead>
        <tbody>${data.members.map(member => {
          const role = data.roles.find(role => role.id === member.role);
          const canEditAccount = !member.isFounder || user.id === member.id;
          return `<tr id="member-row-${member.id}" tabindex="-1">
          <td><span class="member-name">${avatar(member)}<strong>${esc(member.name)}</strong></span></td>
          <td>${esc(member.email || '—')}</td><td>${member.role === 'admin' ? `<span class="label ${esc(role?.color || 'violet')}">${esc(member.isFounder ? 'Zakladatel' : role?.name || 'Správce')}</span>` :
            `<select name="member-role" data-id="${member.id}" data-previous-role="${esc(member.role)}" aria-label="Role člena ${esc(member.name)}">
              ${data.roles.filter(option => option.id !== 'admin').map(option => `<option value="${esc(option.id)}" ${option.id === member.role ? 'selected' : ''}>${esc(option.name)}</option>`).join('')}
            </select>`}</td>
          <td>${!member.active ? '<span class="label neutral">Neaktivní</span>' : member.hasAccount ? `<span class="label mint">${member.mustChange ? 'Dočasné heslo' : 'Založený'}</span>` : '<span class="label neutral">Bez účtu</span>'}</td>
          <td><div class="card-actions">
          ${canPreviewMembers && member.active && member.id !== user.id ? button('Zobrazit pohled', 'start-member-preview', '', 'quiet',
            `data-id="${member.id}" aria-label="Zobrazit pohled člena ${esc(member.name)}"`) : ''}
          ${canEditAccount ? button('Upravit', 'edit-member', '', 'quiet', `data-id="${member.id}"`) : ''}
          ${member.id === user.id && member.hasAccount ? button('Změnit heslo', 'password', 'key', 'quiet') : ''}
          ${canEditAccount && member.id !== user.id && member.email && (member.active || member.hasAccount) ? button(member.hasAccount ? 'Obnovit heslo' : 'Založit účet',
            'prepare-account', 'key', 'quiet', `data-id="${member.id}"`) : ''}
          ${canEditAccount && member.id !== user.id && member.hasAccount ? button('Zrušit účet', 'revoke-account', '', 'danger', `data-id="${member.id}"`) : ''}
          ${canEditAccount && member.id !== user.id ? button('Smazat člena', 'delete-member', '', 'danger', `data-id="${member.id}"`) : ''}</div>
          ${canEditAccount && !member.email && member.id !== user.id ? '<small class="task-author">Pro založení účtu doplňte e-mail.</small>' : ''}</td>
        </tr>`;
        }).join('')}</tbody></table></div>`}</section>`;
}

export function passwordMailForm(members, selectedId, demo) {
  const groups = [
    { name: 'newAccounts', title: 'Založit přístup', list: members.filter(member => !member.hasAccount) },
    { name: 'resetAccounts', title: 'Obnovit existující heslo', list: members.filter(member => member.hasAccount) }
  ];
  return editForm('password-mail', '', (demo ? '<p class="muted">Ukázka simuluje odeslání e-mailů.</p>' : '') +
    groups.map(({ name, title, list }) => `<fieldset class="picks password-recipients"><legend>${title}</legend>
      ${name === 'resetAccounts' ? '<p class="muted">Nové heslo odhlásí vybrané členy ze všech zařízení.</p>' : ''}
      ${list.length ? `${button('Vybrat všechny', 'select-password-recipients', '', 'quiet', `data-recipient-group="${name}"`)}
        <div class="pick-list">${list.map(member => `<label>
          <input type="checkbox" name="${name}" value="${member.id}" ${member.id === selectedId ? 'checked' : ''}>
          <span><strong>${esc(member.name)}</strong><small>${esc(member.email)}</small></span></label>`).join('')}</div>` :
        '<p class="muted">Žádní členové k výběru.</p>'}</fieldset>`).join(''), 'Odeslat vybraným');
}

export function fileTable(overviewFiles, query, access) {
  const search = query.trim().toLocaleLowerCase('cs');
  const files = overviewFiles.filter(file => `${file.name} ${file.teamName ?? file.taskTitle}`.toLocaleLowerCase('cs').includes(search));
  if (!files.length) return empty(search ? 'Žádná shoda' : 'Zatím bez souborů',
    search ? 'Zkus hledat jiný název souboru, úkolu nebo skupiny.' : 'Přílohy najdeš v detailu úkolu nebo skupiny.', 'file');
  const date = new Intl.DateTimeFormat('cs-CZ', { dateStyle: 'medium', timeZone: 'Europe/Prague' });
  return `<div class="table-wrap"><table class="files-table"><thead><tr><th>Soubor</th><th>Umístění</th><th>Velikost</th><th>Nahráno</th></tr></thead>
    <tbody>${files.map(file => {
      const source = file.teamId ? `<span class="muted">Skupina · </span><button type="button" class="text-button task-name" data-action="team-files" data-id="${file.teamId}">${esc(file.teamName)}</button>` :
        `<span class="muted">Úkol · </span><a class="text-button task-name" href="${appPath('tasks', file.taskId)}" data-action="open-task" data-id="${file.taskId}">${esc(file.taskTitle)}</a>`;
      const link = file.teamId ? fileLink(file.teamId, file, access.downloadGroupFiles, 'teams') : fileLink(file.taskId, file, access.downloadFiles);
      return `<tr id="file-row-${file.teamId ? 'team-' : ''}${file.id}" tabindex="-1"><td>${link}</td><td>${source}</td>
        <td>${fileSize(file.size)}</td><td>${date.format(file.created)}</td></tr>`;
    }).join('')}</tbody></table></div>`;
}

export function filePage(overviewFiles, query, access) {
  return `<p class="page-description">Přílohy z úkolů a skupin, ke kterým máš přístup.</p>
    <div class="toolbar"><label class="search">${icon('search')}<input id="file-search" type="search" aria-label="Hledat soubor, úkol nebo skupinu" placeholder="Hledat soubor, úkol nebo skupinu" value="${esc(query)}"></label></div>
    <section class="panel" id="file-results">${fileTable(overviewFiles, query, access)}</section>`;
}

export function storagePage({ connected, configured }, demo) {
  return `<p class="page-description">Úložiště pro přílohy k úkolům.</p>
    <section class="panel team-card storage-card">
      <div class="team-card-heading"><span class="stat-icon blue">${icon('file')}</span>
        <div><h2>Microsoft OneDrive</h2><span class="muted">${demo ? 'Ukázkový režim' : connected ? 'Připojeno' : 'Čeká na připojení'}</span></div></div>
      <p>${demo ? 'Přílohy v ukázce existují po dobu běhu serveru.' :
        'Soubory se ukládají do složky aplikace na připojeném OneDrivu. K přílohám má přístup člen, který vidí úkol a má ve své roli povolené přílohy.'}</p>
      ${demo ? '' : configured ? button(connected ? 'Znovu připojit OneDrive' : 'Připojit OneDrive', 'connect-onedrive', 'plus', 'primary') :
        '<p class="storage-note">Pro připojení nastav na serveru identifikátor a tajný klíč aplikace Microsoft Entra podle návodu v README.</p>'}
    </section>`;
}
