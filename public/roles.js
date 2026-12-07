import { avatar, button, colorPicker, empty, esc, icon, input, memberCount, rolePermissionSections, select, taskScopes, teamScopes } from './ui.js';

const tabs = { appearance: 'Vzhled', permissions: 'Oprávnění', members: 'Členové' };
const normalized = value => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('cs').trim();

function search(id, label, query) {
  return `<label class="search role-search">${icon('search')}<input id="${id}" type="search"
    aria-label="${label}" placeholder="${label}" value="${esc(query)}"></label>`;
}

export function roleList(roles, members, selected, query) {
  const visible = roles.filter(role => normalized(role.name).includes(normalized(query)));
  return visible.length ? visible.map(role => {
    const count = members.filter(member => member.role === role.id).length;
    return `<button type="button" class="role-list-item" data-action="select-role" data-role="${esc(role.id)}"
      aria-pressed="${selected === role.id}">
      <span class="role-emblem ${esc(role.color || 'violet')}">${icon('key')}</span>
      <span class="role-list-label"><strong>${esc(role.name)}</strong><small>${memberCount(count)}</small></span>${icon('right')}
    </button>`;
  }).join('') : '<p class="muted role-list-empty">Žádná odpovídající role.</p>';
}

export function rolePermissions(role, query, openSections) {
  const term = normalized(query);
  const content = rolePermissionSections.map(({ title, fields, hint }, index) => {
    const entries = Object.entries(fields);
    const matching = entries.filter(([, label]) => normalized(`${title} ${label}`).includes(term));
    if (!matching.length) return '';
    const enabled = entries.filter(([key]) => role[key]).length;
    return `<details class="role-permissions" data-role-section="${index}" ${term || openSections.has(index) ? 'open' : ''}>
      <summary><span>${title}</span><small data-permission-count>${enabled} z ${entries.length} povoleno</small></summary>
      <fieldset class="role-controls" aria-label="${title}"><p class="muted">${hint}</p>
        ${matching.map(([key, label]) => `<label class="role-permission-row" for="role-${key}"><span>${label}</span>
          <input type="checkbox" class="role-switch" role="switch" id="role-${key}" name="${key}" ${role[key] ? 'checked' : ''}></label>`).join('')}
      </fieldset>
    </details>`;
  }).join('');
  return content || '<p class="muted role-list-empty">Žádné odpovídající oprávnění.</p>';
}

export function roleMembers(data, role, query) {
  const term = normalized(query);
  const assigned = data.members.filter(member => member.role === role.id);
  const match = member => normalized(`${member.name} ${member.email ?? ''}`).includes(term);
  const visible = assigned.filter(match);
  const candidates = term && role.id !== 'admin' ?
    data.members.filter(member => member.role !== role.id && member.role !== 'admin' && match(member)) : [];
  const person = (member, buttonHtml) => {
    const currentRole = data.roles.find(other => other.id === member.role);
    return `<li class="role-person"><div class="role-person-name">${avatar(member)}
      <div><strong>${esc(member.name)}</strong>${member.email ? `<small>${esc(member.email)}</small>` : ''}</div></div>
      ${!member.active ? '<span class="label neutral">Neaktivní</span>' : ''}
      <span class="label ${esc(currentRole?.color || 'violet')}">${esc(currentRole?.name || 'Člen')}</span>
      ${buttonHtml}</li>`;
  };
  const move = (member, to, label) => button(label, 'move-role-member', '', 'quiet',
    `data-id="${member.id}" data-from-role="${esc(member.role)}" data-role="${esc(to)}"`);
  return `<h3>${memberCount(assigned.length)} s touto rolí</h3>
    ${visible.length ? `<ul class="role-people">${visible.map(member => person(member,
      role.id !== 'admin' && role.id !== 'member' ? move(member, 'member', 'Přesunout do Člen') : '')).join('')}</ul>` :
      `<p class="muted">${term ? 'Žádný přiřazený člen neodpovídá hledání.' : 'Tato role zatím nemá žádné členy.'}</p>`}
    ${term && role.id !== 'admin' ? `<h3 class="role-add-title">Členové, které můžeš přesunout do této role</h3>
      ${candidates.length ? `<ul class="role-people">${candidates.map(member => person(member, move(member, role.id, 'Přiřadit roli'))).join('')}</ul>` :
        '<p class="muted">Žádní další členové neodpovídají hledání.</p>'}` : ''}`;
}

export function rolePreview(visibleSections) {
  return visibleSections.length ? visibleSections.map(label => `<span class="label violet">${esc(label)}</span>`).join('') :
    '<span class="muted">Žádná dostupná část</span>';
}

export function rolePage(data, role, editor, visibleSections) {
  if (!role) return empty('Žádná dostupná role', '', 'key');
  const builtIn = role.id === 'admin';
  const count = data.members.filter(member => member.role === role.id).length;
  const title = role.name.trim() || 'Nová role';
  const permissionPanel = `<div class="role-scopes">
    ${select('taskScope', 'Rozsah úkolů a kalendáře', taskScopes, role.taskScope)}
    ${select('teamScope', 'Viditelnost skupin', teamScopes, role.teamScope)}</div>
    ${search('role-permission-search', 'Hledat oprávnění', editor.permissionQuery)}
    <div id="role-permission-results">${rolePermissions(role, editor.permissionQuery, editor.openSections)}</div>`;
  const appearancePanel = `
    ${builtIn ? '<p class="muted">Správce má přístup ke všem částem včetně správy rolí a účtů.</p>' : `
      ${input('name', 'Název role', role.name, 'text', 'id="role-name" required maxlength="80"')}
      ${colorPicker('Barva role', role.color)}`}
    <section class="role-preview"><h3>Dostupné části Maturáku</h3>
      <div class="role-preview-items" id="role-preview-items">${rolePreview(visibleSections)}</div></section>
    ${role.id && !builtIn && role.id !== 'member' ? `<div class="role-delete-zone">${button('Smazat roli', 'delete-role', '', 'danger',
      `data-role="${esc(role.id)}"`)}</div>` : ''}`;
  const memberPanel = `${role.id && !builtIn ? '<p class="muted">Vyhledej člena, kterého chceš do této role přesunout.</p>' : ''}
    ${search('role-member-search', 'Hledat jméno nebo e-mail', editor.memberQuery)}
    <div id="role-member-results">${role.id ? roleMembers(data, role, editor.memberQuery) : '<p class="muted">Členy můžeš přidat po uložení nové role.</p>'}</div>`;
  const panels = { appearance: appearancePanel, permissions: builtIn ? '<p>Správce má povolena všechna oprávnění.</p>' : permissionPanel,
    members: memberPanel };
  return `<div class="role-workbench">
    <aside class="panel role-index" aria-label="Seznam rolí">
      <header class="role-index-head"><h2>Role týmu</h2>${button('Nová role', 'new-role', 'plus', 'quiet')}</header>
      ${search('role-search', 'Hledat roli', editor.roleQuery)}
      <div class="role-list" id="role-list">${roleList(data.roles, data.members, role.id, editor.roleQuery)}</div>
    </aside>
    <section class="panel role-editor" aria-labelledby="role-editor-title">
      <header class="role-editor-head"><span class="role-emblem ${esc(role.color || 'violet')}" id="role-editor-color">${icon('key')}</span>
        <div><h2 id="role-editor-title" tabindex="-1">${esc(title)}</h2><p class="muted">${role.id ? memberCount(count) : 'Nová role týmu'}</p></div></header>
      <nav class="role-tabs" aria-label="Nastavení vybrané role">
        ${Object.entries(tabs).map(([id, label]) => button(label, 'role-tab', '', '', `id="role-tab-${id}" data-tab="${id}" aria-pressed="${editor.tab === id}"`)).join('')}
      </nav>
      <form data-form="roles" data-id="${esc(role.id || '')}" novalidate>
        <div class="role-editor-body">${panels[editor.tab]}<p class="form-error" aria-live="polite">${esc(editor.error)}</p></div>
        <div class="role-save" id="role-save" ${editor.draft ? '' : 'hidden'}>
          <strong>Neuložené změny</strong><div class="card-actions">
            ${button('Zahodit změny', 'discard-role', '', 'quiet')}<button class="button primary" type="submit">Uložit změny</button>
          </div>
        </div>
      </form>
    </section>
  </div>`;
}
