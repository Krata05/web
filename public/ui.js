// Sdílené popisky a HTML prvky. Texty ze serveru vkládáme do šablon přes esc().
export const statusNames = { todo: 'K řešení', doing: 'Rozpracováno', done: 'Hotovo' };
const colorNames = {
  violet: 'Fialová', mint: 'Mátová', peach: 'Oranžová', blue: 'Modrá', rose: 'Růžová', red: 'Červená',
  amber: 'Žlutá', lime: 'Limetková', teal: 'Petrolejová', sky: 'Nebeská', indigo: 'Indigová', slate: 'Břidlicová'
};
export const pages = { overview: 'Přehled', tasks: 'Úkoly', calendar: 'Kalendář', polls: 'Ankety', budget: 'Rozpočet', teams: 'Skupiny', files: 'Soubory',
  members: 'Členové', roles: 'Role', storage: 'Úložiště', settings: 'Nastavení plesu' };
export const pageIcons = { overview: 'grid', tasks: 'checklist', calendar: 'calendar', polls: 'poll', budget: 'wallet', teams: 'layers',
  files: 'file', members: 'users', roles: 'key', storage: 'file', settings: 'settings' };
export const eventThemes = { violet: 'Fialový', blue: 'Modrý', green: 'Zelený' };
export const budgetDirections = { income: 'Příjem', expense: 'Výdaj' };
export const paymentStatuses = { pending: 'Čeká na zaplacení', paid: 'Zaplaceno' };
const czk = new Intl.NumberFormat('cs-CZ', { style: 'currency', currency: 'CZK', minimumFractionDigits: 0 });
export const formatMoney = amount => czk.format(amount / 100);
export const taskScopes = { assigned: 'Přiřazené mně nebo mým skupinám', all: 'Všechny úkoly' };
export const teamScopes = { none: 'Skryté', related: 'Vlastní skupiny a skupiny u mých úkolů', all: 'Všechny skupiny' };
export const rolePermissionSections = [
  { title: 'Přehled, kalendář a adresář', fields: {
    overview: 'Zobrazovat přehled plesu', calendar: 'Zobrazovat kalendář', calendarExport: 'Stahovat kalendář a vytvořit soukromý odběr',
    showTaskDeadlines: 'Zobrazovat deadliny v kalendáři',
    showTaskSchedule: 'Zobrazovat plánované termíny v kalendáři', directory: 'Zobrazovat adresář aktivních členů',
    viewMemberEmails: 'Zobrazovat e-maily v adresáři', editEvent: 'Měnit název, datum, místo a motiv plesu'
  }, hint: 'E-maily vyžadují přístup k adresáři. Export vyžaduje viditelný kalendář a respektuje jeho rozsah i druhy termínů.' },
  { title: 'Úkoly a zadávání', fields: {
    tasks: 'Zobrazovat nástěnku, seznam a detail úkolů', viewDirectTasks: 'Zobrazovat úkoly přiřazené přímo členovi',
    viewTeamTasks: 'Zobrazovat úkoly přiřazené jeho skupinám', changeStatus: 'Měnit stav přiřazených úkolů',
    changeVisibleStatus: 'Měnit stav i u ostatních viditelných úkolů', createGroupTasks: 'Zadávat úkoly v povolených skupinách',
    editOwnGroupTasks: 'Upravovat vlastní zadané úkoly', deleteOwnGroupTasks: 'Mazat vlastní zadané úkoly',
    editTaskPriority: 'Nastavovat prioritu při zadávání a úpravě', editTaskDates: 'Nastavovat termín a deadline při zadávání a úpravě',
    setTaskOwner: 'Nastavovat hlavní odpovědnou osobu', reassignGroupTasks: 'Měnit skupiny a řešitele u existujících úkolů'
  }, hint: 'Přímé a skupinové přiřazení platí při omezeném rozsahu. Pro zadávání úkolů označ člena v konkrétní skupině jako „Může zadávat úkoly“. Zapnutí role samo nestačí.' },
  { title: 'Checklisty a komentáře', fields: {
    checklists: 'Zobrazovat checklisty a jejich průběh', completeChecklist: 'Odškrtávat položky',
    addChecklist: 'Přidávat položky', editChecklist: 'Přejmenovávat položky', deleteChecklist: 'Mazat položky',
    comments: 'Číst komentáře', postComments: 'Přidávat komentáře'
  }, hint: 'Akce vyžadují zobrazení checklistu nebo komentářů a přiřazení k úkolu.' },
  { title: 'Soubory', fields: {
    files: 'Vidět přílohy v detailu úkolu', fileOverview: 'Zobrazovat společnou kartu Soubory', downloadFiles: 'Stahovat přílohy',
    uploadFiles: 'Nahrávat přílohy', removeOwnFiles: 'Odebírat vlastní přílohy', removeOtherFiles: 'Odebírat přílohy ostatních'
  }, hint: 'Práce s přílohami vyžaduje zobrazení souborů. Nahrávání a odebírání platí u přiřazených úkolů.' },
  { title: 'Skupiny', fields: {
    createGroups: 'Zakládat skupiny', editGroups: 'Měnit název, popis a barvu skupiny',
    editGroupMembers: 'Přidávat a odebírat členy skupiny', deleteGroups: 'Mazat skupiny'
  }, hint: 'Při omezeném rozsahu lze měnit vlastní skupiny. Úprava členství vyžaduje také adresář. Zadavatele úkolů ve skupině nastavuje správce.' },
  { title: 'Soubory skupin', fields: {
    groupFiles: 'Zobrazovat soubory skupin', downloadGroupFiles: 'Stahovat soubory skupin',
    uploadGroupFiles: 'Nahrávat soubory do vlastních skupin', removeOwnGroupFiles: 'Odebírat své soubory ve vlastních skupinách',
    removeOtherGroupFiles: 'Odebírat soubory ostatních ve vlastních skupinách'
  }, hint: 'Při omezeném rozsahu jsou soubory dostupné členům dané skupiny. Rozsah Všechny skupiny zpřístupní soubory všech skupin.' },
  { title: 'Rozpočet', fields: {
    budget: 'Zobrazovat rozpočet', createBudget: 'Přidávat položky', editBudget: 'Upravovat položky',
    deleteBudget: 'Mazat položky', setBudgetLimit: 'Nastavovat limit výdajů'
  }, hint: 'Pro každou změnu je potřeba také zobrazení rozpočtu.' },
  { title: 'Ankety', fields: {
    polls: 'Zobrazovat ankety', createPolls: 'Přidávat a spravovat vlastní odkazy na formuláře',
    managePolls: 'Spravovat odkazy přidané ostatními'
  }, hint: 'Kdo může odeslat odpověď, se nastavuje v Google Forms.' }
];
const paths = {
  poll: '<path d="M4 20h16M6 17v-4h3v4m2 0V7h3v10m2 0v-7h3v7"/>',
  wallet: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M17 10h4v4h-4a2 2 0 0 1 0-4Z"/>',
  settings: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2" fill="currentColor"/><circle cx="16" cy="12" r="2" fill="currentColor"/><circle cx="11" cy="18" r="2" fill="currentColor"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  checklist: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="m8 10 2 2 5-5M8 16h8"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m1-15a3 3 0 0 1 0 6m5 9v-2a4 4 0 0 0-3-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  board: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m6-16v16"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  key: '<circle cx="8" cy="9" r="4"/><path d="m11 12 8 8m-3-3 3-3m-6 0 3-3"/>',
  logout: '<path d="M10 4H5v16h5m5-12 4 4-4 4m-6-4h10"/>',
  message: '<path d="M20 11a7 7 0 0 1-7 7H9l-5 3 1-5a7 7 0 0 1 5-12h3a7 7 0 0 1 7 7Z"/>',
  file: '<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/>'
};
export const icon = name => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
export const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);
const initials = name => esc(name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toLocaleUpperCase('cs'));
export const badge = status => `<span class="badge ${status}"><i></i>${statusNames[status]}</span>`;
export const button = (label, action, symbol, kind = 'quiet', extra = '') =>
  `<button type="button" class="button ${kind}" data-action="${action}" ${extra}>${symbol ? icon(symbol) : ''}${label}</button>`;
export const logo = '<span class="brand-mark"><img src="/favicon.svg" alt="" width="34" height="34"></span><span>Maturák<span class="brand-period">.</span></span>';
export const localDate = value => new Date(`${value}T12:00:00`);
export const shortDate = value => new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'short' }).format(localDate(value));
export const longDate = value => new Intl.DateTimeFormat('cs-CZ', { dateStyle: 'medium' }).format(localDate(value));
export const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague' }).format(new Date());
export const makeMonth = value => new Date(value.getFullYear(), value.getMonth(), 1);
const plural = new Intl.PluralRules('cs-CZ');
export const memberCount = count => `${count} ${{ one: 'člen', few: 'členové', other: 'členů' }[plural.select(count)]}`;

export function avatar(member, classes = 'avatar') {
  return `<span class="${classes}" title="${esc(member.name)}" aria-label="${esc(member.name)}">${initials(member.name)}</span>`;
}

export function empty(title, detail, symbol = 'checklist') {
  return `<div class="empty"><span class="empty-icon">${icon(symbol)}</span><strong>${title}</strong>${detail ? `<p>${detail}</p>` : ''}</div>`;
}

const sizes = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 1 });
export function fileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${sizes.format(bytes / 1024)} kB`;
  return `${sizes.format(bytes / (1024 * 1024))} MB`;
}

export function fileLink(parentId, file, canDownload, resource = 'tasks') {
  const label = `${icon('file')}<span>${esc(file.name)}</span>`;
  return canDownload ? `<a href="/api/${resource}/${parentId}/attachments/${file.id}" download>${label}</a>` :
    `<span class="file-label">${label}</span>`;
}

export function options(values, selected, emptyFirst = false) {
  const entries = Object.entries(values);
  if (emptyFirst) entries.sort(([a], [b]) => Number(Boolean(a)) - Number(Boolean(b)));
  return entries.map(([value, name]) =>
    `<option value="${esc(value)}" ${value === String(selected) ? 'selected' : ''}>${esc(name)}</option>`).join('');
}

export function input(name, label, value = '', type = 'text', attrs = '') {
  return `<label class="field"><span>${label}</span><input name="${name}" type="${type}" value="${esc(value)}" ${attrs}></label>`;
}

export function select(name, label, values, selected) {
  return `<label class="field"><span>${label}</span><select name="${name}">${options(values, selected)}</select></label>`;
}

export function colorPicker(label, selected = 'violet') {
  return `<fieldset class="picks color-picker"><legend>${label}</legend><div class="color-options">
    ${Object.entries(colorNames).map(([color, name]) => `<label class="color-option">
      <input type="radio" name="color" value="${color}" ${color === selected ? 'checked' : ''}>
      <span class="color-swatch ${color}" aria-hidden="true"></span><span>${name}</span></label>`).join('')}
  </div></fieldset>`;
}

export function textarea(name, label, value, max, attrs = '') {
  return `<label class="field"><span>${label}</span><textarea name="${name}" rows="3" maxlength="${max}" ${attrs}>${esc(value)}</textarea></label>`;
}

export function passwordInputs() {
  return input('current', 'Současné heslo', '', 'password', 'required autocomplete="current-password" maxlength="128"') +
    input('password', 'Nové heslo', '', 'password', 'required autocomplete="new-password" minlength="12" maxlength="128"') +
    input('confirm', 'Nové heslo znovu', '', 'password', 'required autocomplete="new-password" minlength="12" maxlength="128"');
}

export function picks(name, label, records, selected) {
  return `<fieldset class="picks"><legend>${label}</legend>${records.length ? `<div class="pick-list">${records.map(record =>
    `<label><input type="checkbox" name="${name}" value="${record.id}" ${selected.includes(record.id) ? 'checked' : ''}>
    <span>${esc(record.name)}${record.active === 0 ? ' (neaktivní)' : ''}</span></label>`).join('')}</div>` :
    '<p class="muted">Žádné možnosti.</p>'}</fieldset>`;
}

export function editForm(type, id, fields, label = 'Uložit') {
  return `<form data-form="${type}" data-id="${id || ''}">${fields}<p class="form-error" aria-live="polite"></p>
    <div class="form-actions">${button('Zrušit', 'close', '', 'quiet')}<button class="button primary" type="submit">${label}</button></div></form>`;
}
