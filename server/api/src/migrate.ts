// Aplica as migrações e sai (uso: npm run migrate, com DATABASE_URL no ambiente).
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createPool, migrate } from './db.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('defina DATABASE_URL');
const db = createPool(url);
const applied = await migrate(db, join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations'));
console.log(applied.length ? `aplicadas: ${applied.join(', ')}` : 'banco já está em dia');
await db.end();
