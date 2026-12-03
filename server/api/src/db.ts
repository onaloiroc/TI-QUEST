import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import pg from 'pg';

export type Db = pg.Pool;

export function createPool(url: string): Db {
  return new pg.Pool({ connectionString: url, max: 10, idleTimeoutMillis: 30_000, options: '-c search_path=tiquest,public' });
}

/** Aplica as migrações .sql em ordem, uma vez cada, com trava para dois processos não migrarem juntos. */
export async function migrate(pool: Db, dir: string): Promise<string[]> {
  const c = await pool.connect();
  try {
    await c.query('select pg_advisory_lock(7302001)');
    await c.query('create table if not exists public.tiquest_migrations (name text primary key, applied_at timestamptz not null default now())');
    const done = new Set((await c.query<{ name: string }>('select name from public.tiquest_migrations')).rows.map((r) => r.name));
    const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
    const applied: string[] = [];
    for (const f of files) {
      if (done.has(f)) continue;
      const sql = await readFile(join(dir, f), 'utf8');
      await c.query('begin');
      try {
        await c.query(sql);
        await c.query('insert into public.tiquest_migrations (name) values ($1)', [f]);
        await c.query('commit');
        applied.push(f);
      } catch (e) {
        await c.query('rollback');
        throw new Error(`Migração ${f} falhou: ${(e as Error).message}`);
      }
    }
    return applied;
  } finally {
    await c.query('select pg_advisory_unlock(7302001)').catch(() => {});
    c.release();
  }
}
