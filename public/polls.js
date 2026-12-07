import { button, editForm, empty, esc, input, textarea } from './ui.js';

export function pollsPage(polls, access) {
  return `<div class="section-intro"><p class="page-description">Vyplň ankety a dotazníky k plesu přes Google Forms.</p>
    ${access.createPolls ? button('Přidat formulář', 'new-poll', 'plus', 'primary') : ''}</div>
    ${polls.length ? `<div class="poll-grid">${polls.map(poll => `<article class="panel poll-card" aria-labelledby="poll-title-${poll.id}">
      <h2 id="poll-title-${poll.id}">${esc(poll.title)}</h2>
      ${poll.description ? `<p class="poll-description muted">${esc(poll.description)}</p>` : ''}
      <div class="card-actions">
        ${button('Vyplnit formulář', 'open-poll', 'poll', 'primary', `data-id="${poll.id}"`)}
        ${poll.canManage ? button('Upravit', 'edit-poll', '', 'quiet', `data-id="${poll.id}"`) +
          button('Odebrat', 'remove-poll', '', 'danger', `data-id="${poll.id}"`) : ''}
      </div></article>`).join('')}</div>` :
      `<section class="panel">${empty('Zatím žádné formuláře', access.createPolls ?
        'Přidej odkaz na zveřejněný formulář z Google Forms.' : '', 'poll')}</section>`}`;
}

export function editPollForm(poll = {}) {
  return editForm('google-form', poll.id, input('title', 'Název', poll.title, 'text', 'required maxlength="150"') +
    textarea('description', 'Popis', poll.description, 2000) +
    input('url', 'Odkaz pro respondenty', poll.url, 'url', 'required maxlength="2048" placeholder="https://forms.gle/…"') +
    '<p class="muted">Ve formuláři v Google Forms klikni na Zveřejnit a zkopíruj odkaz pro respondenty.</p>' +
    (poll.id ? `<input type="hidden" name="version" value="${poll.version}">` : ''),
  poll.id ? 'Uložit změny' : 'Přidat formulář');
}

export function embeddedPoll(poll, preview) {
  if (preview) return '<p>V náhledu role můžeš ověřit, že člen vidí odkaz na formulář.</p>';
  return `<div class="google-form-header"><a class="button quiet" href="${esc(poll.url)}" target="_blank" rel="noopener noreferrer">Otevřít v Google Forms</a>
    <p class="muted">Pokud formulář vyžaduje přihlášení ke Googlu, otevři ho v nové kartě.</p></div>
    <iframe class="google-form-frame" title="${esc(poll.title)}" src="${esc(poll.url)}?embedded=true" referrerpolicy="no-referrer"></iframe>`;
}
