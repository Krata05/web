import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { demo, origin } from './config.mjs';
import { fail } from './http.mjs';

const smtpHost = process.env.MATURAK_SMTP_HOST?.trim();
const sender = process.env.MATURAK_MAIL_FROM?.trim();
const mailbox = /^[A-Za-z0-9._+%'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
const configured = Boolean(smtpHost && /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(smtpHost) && sender && mailbox.test(sender));
export const passwordMailAvailable = demo || configured;

export async function sendTemporaryPassword(address, password) {
  if (!passwordMailAvailable) fail(503, 'Na serveru zatím chybí nastavení odesílání e-mailů.');
  if (!mailbox.test(address)) fail(400, 'E-mail člena nemá podporovaný formát.');
  if (demo) return;
  const body = [
    'Ahoj, tady jsou údaje k přihlášení do Maturáku.', '', origin.origin,
    `E-mail: ${address}`, `Dočasné heslo: ${password}`, '',
    'Při prvním přihlášení si nastav vlastní heslo.'
  ].join('\r\n');
  const message = [
    `From: Maturak <${sender}>`, `To: <${address}>`, 'Subject: Maturak - docasne heslo',
    `Date: ${new Date().toUTCString()}`, `Message-ID: <${randomUUID()}@${sender.split('@')[1]}>`,
    'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64', '', ...Buffer.from(body).toString('base64').match(/.{1,76}/g), ''
  ].join('\r\n');
  await new Promise((resolve, reject) => {
    const child = spawn('curl', ['--disable', '--silent', '--proto', '=smtps', '--connect-timeout', '5', '--max-time', '12',
      '--url', `smtps://${smtpHost}:465`, '--mail-from', sender, '--mail-rcpt', address, '--upload-file', '-'],
    { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
    const rejected = () => reject(Object.assign(new Error('Poštovní server zprávu nepotvrdil. Heslo se nezměnilo.'), { status: 502 }));
    child.once('error', rejected);
    child.once('close', code => code === 0 ? resolve() : rejected());
    child.stdin.on('error', rejected);
    child.stdin.end(message);
  });
}
