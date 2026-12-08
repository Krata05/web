import { saveBudgetEntry, saveBudgetLimit } from './budget.mjs';
import { run } from './database.mjs';
import { saveTask, saveTeam } from './workspace.mjs';

// Fiktivní členové, skupiny a úkoly pro lokální ukázku.
export function seedDemo() {
  const add = (name, role = 'member') =>
    run('INSERT INTO members(name, role) VALUES (?, ?)', name, role).lastInsertRowid;
  const admin = add('Tereza Nováková', 'admin');
  run('INSERT INTO workspace_founder(singleton, member_id) VALUES (1, ?)', admin);
  const adam = add('Adam Dvořák');
  const ema = add('Ema Svobodová');
  const jakub = add('Jakub Černý');
  const nela = add('Nela Procházková');
  const filip = add('Filip Veselý');
  run('UPDATE members SET email = ? WHERE id = ?', 'adam@example.test', adam);
  run('UPDATE members SET email = ? WHERE id = ?', 'ema@example.test', ema);
  run('UPDATE members SET email = ? WHERE id = ?', 'nela@example.test', nela);
  const teams = [
    saveTeam({ name: 'Program', description: 'Moderování, vystoupení a harmonogram večera.', color: 'violet', members: [admin, adam, ema] }).id,
    saveTeam({ name: 'Výzdoba', description: 'Výzdoba sálu, fotokoutek a příprava stolů.', color: 'mint',
      members: [nela, jakub], assigners: [nela] }).id,
    saveTeam({ name: 'Vstupenky', description: 'Prodej lístků a zasedací pořádek.', color: 'peach', members: [filip, admin] }).id,
    saveTeam({ name: 'Technika', description: 'Zvuk, světla a domluva s DJ.', color: 'blue', members: [adam, filip] }).id
  ];
  const days = offset => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague' }).format(Date.now() + offset * 86400_000);
  const tasks = [
    ['Potvrdit moderátora', 'Domluvit čas příchodu a zaslat pracovní verzi scénáře.', 0, 'doing', 5, [admin], 'high'],
    ['Vybrat výzdobu stolů', 'Připravit návrhy dekorací a domluvit rozpočet.', 1, 'todo', 7, [nela], 'normal'],
    ['Připravit zasedací pořádek', 'Rozdělit stoly a potvrdit počty hostů.', 2, 'doing', 10, [filip], 'normal'],
    ['Napsat harmonogram večera', 'Sladit nástup, šerpování, taneční bloky a půlnoční překvapení.', 0, 'todo', 12, [ema], 'high'],
    ['Zkouška zvuku a světel', 'Projít nástupy a hudební podklady přímo v sále.', 3, 'todo', 16, [adam], 'normal'],
    ['Rezervovat sál', 'Potvrdit rezervaci a podmínky pronájmu.', 0, 'done', -8, [admin], 'normal'],
    ['Domluvit DJ', 'Potvrdit termín a zaslat seznam skladeb.', 3, 'done', -4, [adam], 'normal'],
    ['Připravit návrh vstupenky', 'Schválit grafiku a podklady pro tisk.', 2, 'done', -2, [filip], 'normal']
  ];
  for (const [title, description, team, status, offset, members, priority] of tasks) {
    saveTask({ title, description, status, priority, due: days(offset), scheduled: team === 3 && status === 'todo' ? days(offset - 2) : null,
      ownerId: members[0], members: members.slice(1), teams: [teams[team]] }, 0, { id: admin, role: 'admin' });
  }
  run('INSERT INTO checklist_items(task_id, title, done) VALUES (1, ?, 1), (1, ?, 0), (1, ?, 0)',
    'Oslovit moderátora', 'Potvrdit čas příchodu', 'Poslat pracovní verzi scénáře');
  run('INSERT INTO comments(task_id, member_id, body, created) VALUES (?, ?, ?, ?)', 1, ema,
    'Scénář je rozepsaný. Až budeme mít potvrzený čas, doplním ho do harmonogramu.', Date.now());
  saveBudgetLimit({ expenseLimit: '80000', version: 1 });
  saveBudgetEntry({ title: 'Pronájem sálu', category: 'Místo', direction: 'expense', planned: '38000',
    actual: '12000', note: 'Zatím zaplacena záloha', date: days(21) });
  saveBudgetEntry({ title: 'Ozvučení a světla', category: 'Technika', direction: 'expense', planned: '15500', date: days(35) });
  saveBudgetEntry({ title: 'Prodej vstupenek', category: 'Vstupné', direction: 'income', planned: '68000', actual: '8400' });
}
