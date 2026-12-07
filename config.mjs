import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Veřejný origin se při nasazení liší od adresy, na které Node naslouchá za proxy.
export const demo = process.argv[2] === '--demo';
export const directory = dirname(fileURLToPath(import.meta.url));
export const database = resolve(process.env.MATURAK_DB || resolve(directory, 'data/maturak.sqlite'));
export const host = (!demo && process.env.IP) || '127.0.0.1';
export const port = Number(process.env.PORT || 3000);
export const origin = new URL((!demo && process.env.MATURAK_ORIGIN) || `http://127.0.0.1:${port}`);
