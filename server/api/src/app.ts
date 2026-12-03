import cors from '@fastify/cors';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import type { Actor, AuthVerifier } from './auth.js';
import type { Config } from './config.js';
import type { Db } from './db.js';
import { autoScore, CLASSES, HUNT_RULES, monthPoints, PASS_SCORE, xpFromPoints, type Exam, type Question } from './domain.js';
import { GrtiEvent, ingestGrtiEvent, verifySignature } from './grti.js';
import type { RealtimeHub } from './realtime.js';

declare module 'fastify' {
  interface FastifyRequest { actor: Actor | null; rawBody?: string }
}

export type Deps = { db: Db; auth: AuthVerifier; config: Pick<Config, 'GRTI_EVENTS_SECRET' | 'CORS_ORIGINS' | 'TRUST_PROXY' | 'LOG_LEVEL'>; hub?: RealtimeHub; logger?: boolean };

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const bad = (m: string) => new HttpError(400, m);

/** Corpo validado com zod; erro vira 400 com a mensagem do campo. */
function parse<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body);
  if (!r.success) throw bad(r.error.issues.map((i) => `${i.path.join('.') || 'corpo'}: ${i.message}`).join('; '));
  return r.data;
}

/** Remove o gabarito antes de mandar a prova para o jogador. */
function publicExam(row: { id: string; track: string; tier: number; title: string; study: string; questions: Question[]; block_paste: boolean }) {
  return {
    id: row.id, track: row.track, tier: row.tier, title: row.title, study: row.study, blockPaste: row.block_paste,
    questions: row.questions.map((q) => {
      const { answer: _a, accept: _b, ...rest } = q as Question & { answer?: unknown; accept?: unknown };
      void _a; void _b;
      return rest;
    }),
  };
}

const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'heroi';

export async function buildApp(deps: Deps) {
  const { db, auth, config, hub } = deps;
  const app = Fastify({
    logger: deps.logger === false ? false : {
      level: config.LOG_LEVEL,
      redact: ['req.headers.authorization', 'req.headers["x-signature"]', 'req.query.token'],
    },
    trustProxy: config.TRUST_PROXY === 'true',
    bodyLimit: 512 * 1024,
  });

  const origins = config.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
  await app.register(cors, { origin: origins.length ? origins : false, credentials: false });

  // Corpo bruto guardado para conferir a assinatura do webhook.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    (req as FastifyRequest).rawBody = body as string;
    try { done(null, body === '' ? {} : JSON.parse(body as string)); } catch { done(bad('JSON inválido'), undefined); }
  });

  app.decorateRequest('actor', null);
  app.addHook('onRequest', async (req) => {
    const h = req.headers.authorization;
    const q = (req.query as { token?: string } | undefined)?.token;     // EventSource não envia cabeçalho
    const token = h?.startsWith('Bearer ') ? h.slice(7) : req.url.startsWith('/api/stream') ? q : undefined;
    req.actor = token ? await auth.verify(token) : null;
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.message });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.status(status).send({ error: (err as Error).message });
    app.log.error(err);
    return reply.status(500).send({ error: 'erro interno' });
  });

  const needUser = (req: FastifyRequest): Actor => {
    if (!req.actor) throw new HttpError(401, 'faça login com a conta do GRTI');
    return req.actor;
  };
  const needMaster = (req: FastifyRequest): Actor => {
    const a = needUser(req);
    if (!a.isMaster) throw new HttpError(403, 'apenas o Mestre');
    return a;
  };
  const myCharacter = async (a: Actor, q: pg.Pool | pg.PoolClient = db) => {
    const { rows: [c] } = await q.query<{ id: string }>('select id from characters where user_id = $1 and is_active', [a.userId]);
    if (!c) throw new HttpError(409, 'crie seu herói primeiro');
    return c.id;
  };
  const tx = async <T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> => {
    const c = await db.connect();
    try {
      await c.query('begin');
      const r = await fn(c);
      await c.query('commit');
      return r;
    } catch (e) {
      await c.query('rollback').catch(() => {});
      throw e;
    } finally { c.release(); }
  };

  // ───────────── saúde ─────────────
  app.get('/health', async () => {
    await db.query('select 1');
    return { ok: true, sse: hub?.connections ?? 0 };
  });

  // ───────────── sessão e herói ─────────────
  app.get('/api/me', async (req) => {
    const a = needUser(req);
    const { rows: [c] } = await db.query('select id, display_name, job_title, class_id, avatar_id, weapon, appearance, title from characters where user_id = $1', [a.userId]);
    return { userId: a.userId, email: a.email, isMaster: a.isMaster, character: c ?? null };
  });

  app.post('/api/characters', async (req, reply) => {
    const a = needUser(req);
    const b = parse(z.object({
      displayName: z.string().trim().min(1).max(60),
      jobTitle: z.string().trim().max(80).default(''),
      classId: z.string().refine((k) => k in CLASSES, 'classe inexistente'),
      avatarId: z.string().max(40).default('av_bot'),
    }), req.body);
    const created = await tx(async (c) => {
      const exists = await c.query('select 1 from characters where user_id = $1', [a.userId]);
      if (exists.rowCount) throw new HttpError(409, 'você já tem um herói');
      const base = `char_${slug(b.displayName)}`;
      const { rows } = await c.query<{ id: string }>('select id from characters where id = $1 or id like $2', [base, `${base}\\_%`]);
      const taken = new Set(rows.map((r) => r.id));
      let id = base;
      for (let i = 2; taken.has(id); i++) id = `${base}_${i}`;
      await c.query('insert into characters (id, user_id, display_name, job_title, class_id, avatar_id) values ($1,$2,$3,$4,$5,$6)', [id, a.userId, b.displayName, b.jobTitle, b.classId, b.avatarId]);
      await c.query('insert into wallets (character_id) values ($1)', [id]);
      await c.query('insert into progress (character_id) values ($1)', [id]);
      return id;
    });
    return reply.status(201).send({ id: created });
  });

  app.get('/api/characters', async (req) => {
    needUser(req);                                                     // nome e classe aparecem na vila para todos
    const { rows } = await db.query('select id, display_name, job_title, class_id, avatar_id, weapon, appearance, title from characters where is_active order by display_name');
    return rows;
  });

  // ───────────── XP ─────────────
  app.get('/api/ledger', async (req) => {
    const a = needUser(req);
    const who = (req.query as { characterId?: string }).characterId;
    const id = who && a.isMaster ? who : await myCharacter(a);
    const { rows } = await db.query('select id, source_type, source_id, amount, reason, approved_by, granted_at from xp_ledger where character_id = $1 order by granted_at', [id]);
    return { characterId: id, total: rows.reduce((n, r) => n + r.amount, 0), entries: rows };
  });

  // ───────────── chamados (monstros) ─────────────
  app.get('/api/tickets', async (req) => {
    const a = needUser(req);
    const who = (req.query as { characterId?: string }).characterId;
    const id = who && a.isMaster ? who : await myCharacter(a);
    const { rows } = await db.query<{ ticket_id: string; title_short: string | null; category: string | null; status: string; points: number | null; closed_at: Date | null; claimed: boolean }>(
      `select t.ticket_id, t.title_short, t.category, t.status, t.points, t.closed_at,
              exists (select 1 from xp_ledger l where l.character_id = t.character_id and l.source_type = 'QUEST' and l.source_id = 'grti:' || t.ticket_id) as claimed
       from tickets t where t.character_id = $1 order by t.updated_at desc`, [id]);
    return rows.map((t) => ({
      ...t,
      state: t.status === 'CLOSED' ? (t.claimed ? 'coletado' : 'pronto') : 'aberto',
      xp: xpFromPoints(t.points ?? 0),
    }));
  });

  // Derrotou o monstro do próprio chamado fechado: XP = 10 por ponto, uma única vez (T45).
  app.post('/api/tickets/:ticketId/claim', async (req) => {
    const a = needUser(req);
    const { ticketId } = req.params as { ticketId: string };
    return tx(async (c) => {
      const me = await myCharacter(a, c);
      const { rows: [t] } = await c.query<{ points: number | null; title_short: string | null }>(
        `select points, title_short from tickets where ticket_id = $1 and character_id = $2 and status = 'CLOSED' for update`, [ticketId, me]);
      if (!t) throw new HttpError(404, 'chamado não está pronto para este herói');
      const xp = xpFromPoints(t.points ?? 0);
      const ins = await c.query(
        `insert into xp_ledger (id, character_id, source_type, source_id, amount, reason, approved_by)
         values ($1, $2, 'QUEST', $3, $4, $5, 'grti') on conflict (character_id, source_type, source_id) do nothing`,
        [`xp_${me}::QUEST::grti:${ticketId}`, me, `grti:${ticketId}`, xp,
          `Monstro do chamado derrotado${t.title_short ? `: ${t.title_short}` : ''} (${t.points ?? 0} pts)`]);
      return { xp: ins.rowCount ? xp : 0, alreadyClaimed: !ins.rowCount };
    });
  });

  // ───────────── webhook do GRTI (T47) ─────────────
  app.post('/api/grti/events', async (req, reply) => {
    if (!verifySignature(config.GRTI_EVENTS_SECRET, req.rawBody ?? '', req.headers['x-signature'] as string | undefined)) {
      return reply.status(401).send({ error: 'assinatura inválida' });
    }
    const e = parse(GrtiEvent, req.body);
    const result = await tx((c) => ingestGrtiEvent(c, e));
    return { ok: true, result };
  });

  // ───────────── tempo real (SSE) ─────────────
  app.get('/api/stream', async (req, reply) => {
    const a = needUser(req);
    const me = await myCharacter(a);
    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',                                        // Nginx não segura o stream
    });
    reply.raw.write(`event: hello\ndata: ${JSON.stringify({ characterId: me })}\n\n`);
    hub?.subscribe(me, reply);
  });

  // ───────────── mês (pontos de atributo) ─────────────
  app.post('/api/gm/months/:month/close', async (req) => {
    const a = needMaster(req);
    const { month } = req.params as { month: string };
    if (!/^\d{4}-\d{2}$/.test(month)) throw bad('mês no formato AAAA-MM');
    const { entries } = parse(z.object({ entries: z.array(z.object({ characterId: z.string(), absences: z.number().int().min(0).max(31) })).min(1).max(500) }), req.body);
    return tx(async (c) => {
      let n = 0;
      for (const e of entries) {
        const r = await c.query(
          `insert into month_grants (id, character_id, month, points, granted_by) values ($1, $2, $3, $4, $5)
           on conflict (character_id, month) do update set points = excluded.points, granted_by = excluded.granted_by, granted_at = now()
           where month_grants.claimed_at is null`,
          [`mg_${month}_${e.characterId}`, e.characterId, month, monthPoints(e.absences), a.userId]);
        n += r.rowCount ?? 0;
      }
      return { updated: n };
    });
  });

  app.get('/api/months', async (req) => {
    const me = await myCharacter(needUser(req));
    const { rows } = await db.query('select id, month, points, claimed_at from month_grants where character_id = $1 order by month desc', [me]);
    return rows;
  });

  app.post('/api/months/:grantId/claim', async (req) => {
    const a = needUser(req);
    const { grantId } = req.params as { grantId: string };
    return tx(async (c) => {
      const me = await myCharacter(a, c);
      const r = await c.query('update month_grants set claimed_at = now() where id = $1 and character_id = $2 and claimed_at is null returning points', [grantId, me]);
      if (!r.rowCount) throw new HttpError(404, 'mês não disponível para check-in');
      await c.query('insert into wallets (character_id) values ($1) on conflict do nothing', [me]);
      await c.query(`update wallets set items = jsonb_build_object(
          'pocao_vida', coalesce((items->>'pocao_vida')::int, 0) + 3,
          'pocao_mana', coalesce((items->>'pocao_mana')::int, 0) + 3,
          'elixir', coalesce((items->>'elixir')::int, 0) + 1) where character_id = $1`, [me]);
      return { points: r.rows[0].points as number };
    });
  });

  // ───────────── caça: pontos de habilidade com limite diário aplicado AQUI ─────────────
  app.post('/api/hunt', async (req) => {
    const a = needUser(req);
    const b = parse(z.object({ points: z.number().int().min(0).max(HUNT_RULES.dailyCap), progress: z.number().min(0).max(1) }), req.body);
    return tx(async (c) => {
      const me = await myCharacter(a, c);
      await c.query('insert into progress (character_id) values ($1) on conflict do nothing', [me]);
      const day = today();
      const { rows: [p] } = await c.query<{ used: number }>(`select case when hunt_date = $2::date then hunt_points else 0 end as used from progress where character_id = $1 for update`, [me, day]);
      const ok = Math.max(0, Math.min(b.points, HUNT_RULES.dailyCap - (p?.used ?? 0)));
      await c.query('update progress set skill_points = skill_points + $2, skill_progress = least($3, 0.99), hunt_date = $4::date, hunt_points = $5 where character_id = $1',
        [me, ok, b.progress, day, (p?.used ?? 0) + ok]);
      return { awarded: ok, usedToday: (p?.used ?? 0) + ok, cap: HUNT_RULES.dailyCap };
    });
  });

  // ───────────── provas (nota calculada no servidor) ─────────────
  app.get('/api/exams', async (req) => {
    needUser(req);
    const { rows } = await db.query('select id, track, tier, title, study, questions, block_paste from exams order by track, tier, id');
    return rows.map(publicExam);
  });

  app.post('/api/exams/:examId/attempts', async (req, reply) => {
    const a = needUser(req);
    const { examId } = req.params as { examId: string };
    const b = parse(z.object({ answers: z.array(z.union([z.number(), z.string().max(2000), z.null()])).max(100), telemetry: z.record(z.unknown()).optional() }), req.body);
    const me = await myCharacter(a);
    const { rows: [ex] } = await db.query('select id, track, tier, title, study, questions, block_paste from exams where id = $1', [examId]);
    if (!ex) throw new HttpError(404, 'prova inexistente');
    const score = autoScore({ ...ex, blockPaste: ex.block_paste } as unknown as Exam, b.answers);
    if (score < PASS_SCORE) return { passed: false, score };
    try {
      const { rows: [att] } = await db.query('insert into exam_attempts (character_id, exam_id, answers, auto_score, telemetry) values ($1,$2,$3,$4,$5) returning id',
        [me, examId, JSON.stringify(b.answers), score, b.telemetry ? JSON.stringify(b.telemetry) : null]);
      return reply.status(201).send({ passed: true, score, attemptId: att.id, status: 'PENDING' });
    } catch (e) {
      if ((e as { code?: string }).code === '23505') throw new HttpError(409, 'já existe uma tentativa desta prova aguardando o Mestre');
      throw e;
    }
  });

  app.get('/api/gm/attempts', async (req) => {
    needMaster(req);
    const status = (req.query as { status?: string }).status ?? 'PENDING';
    const { rows } = await db.query(
      `select a.id, a.character_id, c.display_name, a.exam_id, e.title, a.auto_score, a.status, a.telemetry, a.created_at, a.note
       from exam_attempts a join characters c on c.id = a.character_id join exams e on e.id = a.exam_id
       where a.status = $1 order by a.created_at`, [status]);
    return rows;
  });

  app.post('/api/gm/attempts/:id/review', async (req) => {
    const a = needMaster(req);
    const { id } = req.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) throw bad('tentativa inválida');
    const b = parse(z.object({ status: z.enum(['APPROVED', 'REJECTED', 'RETRY']), note: z.string().max(1000).optional() }), req.body);
    const r = await db.query(`update exam_attempts set status = $2, note = nullif(trim($3), ''), reviewed_by = $4, reviewed_at = now()
                              where id = $1 and status = 'PENDING'`, [id, b.status, b.note ?? '', a.userId]);
    if (!r.rowCount) throw new HttpError(404, 'tentativa não está pendente');
    return { ok: true };
  });

  return app;
}

/** Retenção da telemetria das provas (T42): apaga 90 dias depois da validação. */
export async function purgeOldTelemetry(db: Db): Promise<number> {
  const r = await db.query(`update exam_attempts set telemetry = null where telemetry is not null and reviewed_at < now() - interval '90 days'`);
  return r.rowCount ?? 0;
}

export type { FastifyReply };
