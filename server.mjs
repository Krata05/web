import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { passwordHash, randomPassword, setTemporaryPassword } from './accounts.mjs';
import { api } from './api.mjs';
import { startBackups } from './attachments.mjs';
import { demo, directory, host, port } from './config.mjs';
import { db, get, run, transaction } from './database.mjs';
import { seedDemo } from './demo.mjs';
import { fail } from './http.mjs';
import { appRoute } from './public/routes.js';
import { checkEmail, email, field } from './workspace.mjs';

if (process.argv[2] === '--reset-password') {
  const address = email(process.argv[3]);
  if (!address) fail(400, 'Použití: node server.mjs --reset-password email@example.cz');
  const password = randomPassword();
  const hash = await passwordHash(password);
  const member = get('SELECT id FROM members WHERE email = ? AND active = 1 AND password IS NOT NULL', address);
  if (!member) fail(404, 'Aktivní přihlašovací účet s tímto e-mailem neexistuje.');
  setTemporaryPassword(member.id, hash);
  console.log(`Obnoveno heslo pro ${address}. Dočasné heslo: ${password}`);
  db.close();
} else if (process.argv[2] === '--admin') {
  const name = field(process.argv[3], 100, 'Jméno', true);
  const address = email(process.argv[4]);
  if (!address) fail(400, 'Použití: npm run admin -- "Jméno Příjmení" "email@example.cz"');
  const password = randomPassword();
  const hash = await passwordHash(password);
  transaction(() => {
    if (get("SELECT id FROM members WHERE role = 'admin' AND active = 1 AND password IS NOT NULL")) {
      fail(409, 'První účet správce už existuje.');
    }
    checkEmail(address);
    run("INSERT INTO members(name, email, role, password, must_change) VALUES (?, ?, 'admin', ?, 1)", name, address, hash);
  });
  console.log(`Vytvořen účet ${address}. Dočasné heslo: ${password}`);
  db.close();
} else {
  if (demo) seedDemo();
  // Veřejně poskytujeme pouze výslovně uvedená aktiva.
  const assets = {
    '/': ['index.html', 'text/html; charset=utf-8'],
    '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
    '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
    '/ui.js': ['ui.js', 'text/javascript; charset=utf-8'],
    '/pages.js': ['pages.js', 'text/javascript; charset=utf-8'],
    '/roles.js': ['roles.js', 'text/javascript; charset=utf-8'],
    '/routes.js': ['routes.js', 'text/javascript; charset=utf-8'],
    '/role-policy.js': ['role-policy.js', 'text/javascript; charset=utf-8'],
    '/favicon.svg': ['favicon.svg', 'image/svg+xml']
  };
  const files = new Map(Object.entries(assets).map(([url, [name, type]]) =>
    [url, { type, content: readFileSync(resolve(directory, 'public', name)) }]));
  createServer({ requestTimeout: 120_000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      if (path.startsWith('/api/')) {
        const result = await api(req, res, url);
        if (!res.writableEnded) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(result));
        }
      } else {
        const file = files.get(path) || (appRoute(path) && files.get('/'));
        if (!file || !['GET', 'HEAD'].includes(req.method)) fail(404, 'Tato stránka neexistuje.');
        res.setHeader('Content-Type', file.type);
        res.end(req.method === 'HEAD' ? undefined : file.content);
      }
    } catch (error) {
      if (!error.status) console.error(error);
      if (res.headersSent || res.destroyed) {
        res.destroy();
        return;
      }
      res.statusCode = error.status || 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: error.status ? error.message : 'Něco se nepovedlo. Zkuste to znovu.' }));
    }
  }).listen(port, host, () => {
    console.log(`Server naslouchá na ${host}, port ${port}${demo ? ' (ukázka)' : ''}`);
    startBackups();
  });
}
