// Carrega o banco de provas padrão (src/domain/examsSeed.ts) no Postgres. Idempotente: atualiza as que já existem.
import { createPool } from './db.js';
import { SEED_EXAMS } from './domain.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('defina DATABASE_URL');
const db = createPool(url);
for (const e of SEED_EXAMS) {
  await db.query(
    `insert into tiquest.exams (id, track, tier, title, study, questions, block_paste) values ($1,$2,$3,$4,$5,$6,$7)
     on conflict (id) do update set track = excluded.track, tier = excluded.tier, title = excluded.title, study = excluded.study,
       questions = excluded.questions, block_paste = excluded.block_paste where not tiquest.exams.custom`,
    [e.id, e.track, e.tier, e.title, e.study, JSON.stringify(e.questions), !!e.blockPaste]);
}
console.log(`${SEED_EXAMS.length} provas carregadas`);
await db.end();
