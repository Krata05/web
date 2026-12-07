import { pages } from './ui.js';

export function appRoute(path) {
  if (path === '/') return { page: 'overview' };
  const task = /^\/tasks\/([1-9]\d{0,14})$/.exec(path);
  if (task) return { page: 'tasks', task: Number(task[1]) };
  const route = path.slice(1);
  return Object.hasOwn(pages, route) ? { page: route } : null;
}

export function appPath(page, task = 0) {
  return task ? `/tasks/${task}` : page && page !== 'overview' ? `/${page}` : '/';
}
