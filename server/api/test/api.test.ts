// Testes da API contra um Postgres de verdade (TEST_DATABASE_URL). Cada execução usa um banco novo.
import { createHmac } from 'node:crypto';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import type { Actor, AuthVerifier } from '../src/auth';
import { GrtiAuth } from '../src/auth';
import { createPool, migrate, type Db } from '../src/db';
import { RealtimeHub } from '../src/realtime';

const BASE = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@localhost:5433/postgres?host=/tmp';
const SECRET = 'segredo-de-teste-com-mais-de-32-caracteres';
const USERS: Record<string, Actor> = {
  tok_isa: { userId: '11111111-1111-4111-8111-111111111111', email: 'isa@ex', isMaster: false },
  tok_fel: { userId: '22222222-2222-4222-8222-222222222222', email: 'fel@ex', isMaster: false },
  tok_gm: { userId: '33333333-3333-4333-8333-333333333333', email: 'gm@ex', isMaster: true },
};
const fakeAuth: AuthVerifier = { verify: async (t) => USERS[t] ?? null };

let admin: pg.Client;
let db: Db;
let dbUrl: string;
let hub: RealtimeHub;
let app: Awaited<ReturnType<typeof buildApp>>;
const dbName = `tiquest_test_${process.pid}_${Date.now()}`;

const call = (method: 'GET' | 'POST', url: string, token?: string, body?: unknown) =>
  app.inject({ method, url, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, payload: body ? JSON.stringify(body) : undefined });

const sign = (raw: string) => `sha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}`;
const webhook = (ev: object, signature?: string) => {
  const raw = JSON.stringify(ev);
  return app.inject({ method: 'POST', url: '/api/grti/events', headers: { 'content-type': 'application/json', 'x-signature': signature ?? sign(raw) }, payload: raw });
};
const scored = (ticket: string, userId: string, points: number, at = '2026-12-05T12:00:00Z') => ({
  event_id: `ticket:${ticket}:scored:${points}`, event_type: 'ticket.scored', user_id: userId, occurred_at: at,
  payload: { ticket_id: ticket, title_short: `Chamado ${ticket}`, category_name: 'Rede', points },
});

beforeAll(async () => {
  admin = new pg.Client({ connectionString: BASE });
  await admin.connect();
  await admin.query(`create database ${dbName}`);
  const u = new URL(BASE);
  u.pathname = `/${dbName}`;
  dbUrl = u.toString();
  db = createPool(dbUrl);
  await migrate(db, join(__dirname, '..', 'migrations'));
  await db.query(`update tiquest.settings set organization_id = $1, go_live_at = '2026-12-01T00:00:00Z'`, ['44444444-4444-4444-8444-444444444444']);
  hub = new RealtimeHub();
  await hub.start(dbUrl);
  app = await buildApp({ db, auth: fakeAuth, hub, logger: false, config: { GRTI_EVENTS_SECRET: SECRET, CORS_ORIGINS: '', TRUST_PROXY: 'true', LOG_LEVEL: 'silent' } });
});

afterAll(async () => {
  await app?.close();
  await hub?.stop();
  await db?.end();
  await admin.query(`drop database if exists ${dbName} with (force)`);
  await admin.end();
});

describe('migrações e saúde', () => {
  it('migrar de novo não reaplica nada', async () => {
    expect(await migrate(db, join(__dirname, '..', 'migrations'))).toEqual([]);
  });
  it('/health responde', async () => {
    const r = await call('GET', '/health');
    expect(r.statusCode).toBe(200);
    expect(r.json().ok).toBe(true);
  });
});

describe('login e herói', () => {
  it('sem token: 401; token inválido: 401', async () => {
    expect((await call('GET', '/api/me')).statusCode).toBe(401);
    expect((await call('GET', '/api/me', 'tok_errado')).statusCode).toBe(401);
  });

  it('cria o herói uma vez por pessoa; classe é validada', async () => {
    expect((await call('GET', '/api/me', 'tok_isa')).json().character).toBeNull();
    expect((await call('POST', '/api/characters', 'tok_isa', { displayName: 'Isabelle', classId: 'nao_existe' })).statusCode).toBe(400);
    const r = await call('POST', '/api/characters', 'tok_isa', { displayName: 'Isabelle', jobTitle: 'Assistente de TI', classId: 'arquimago' });
    expect(r.statusCode).toBe(201);
    expect(r.json().id).toBe('char_isabelle');
    expect((await call('POST', '/api/characters', 'tok_isa', { displayName: 'Outra', classId: 'arquimago' })).statusCode).toBe(409);
    expect((await call('POST', '/api/characters', 'tok_fel', { displayName: 'Felipe', classId: 'cavaleiro_hardware' })).statusCode).toBe(201);
    const me = (await call('GET', '/api/me', 'tok_isa')).json();
    expect(me.character.id).toBe('char_isabelle');
    expect(me.isMaster).toBe(false);
  });
});

describe('webhook do GRTI → monstro → XP (T45/T47)', () => {
  it('assinatura inválida é recusada', async () => {
    const r = await webhook(scored('900', USERS.tok_isa!.userId, 3), 'sha256=deadbeef');
    expect(r.statusCode).toBe(401);
  });

  it('chamado pontuado vira monstro pronto só para o dono; repetido é idempotente', async () => {
    const ev = scored('1001', USERS.tok_isa!.userId, 9);
    expect((await webhook(ev)).json().result).toBe('applied');
    expect((await webhook(ev)).json().result).toBe('duplicate');
    const mine = (await call('GET', '/api/tickets', 'tok_isa')).json();
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ ticket_id: '1001', state: 'pronto', points: 9, xp: 90 });
    expect((await call('GET', '/api/tickets', 'tok_fel')).json()).toHaveLength(0);
  });

  it('daqui pra frente: evento anterior ao início é ignorado', async () => {
    const r = await webhook(scored('1002', USERS.tok_isa!.userId, 5, '2026-11-20T10:00:00Z'));
    expect(r.json().result).toBe('ignored');
  });

  it('fechado sem pontos fica adormecido; a pontuação depois acorda', async () => {
    const uid = USERS.tok_isa!.userId;
    await webhook({ event_id: 'c-1003', event_type: 'ticket.closed', user_id: uid, occurred_at: '2026-12-05T13:00:00Z', payload: { ticket_id: '1003' } });
    let t = (await call('GET', '/api/tickets', 'tok_isa')).json().find((x: { ticket_id: string }) => x.ticket_id === '1003');
    expect(t.state).toBe('aberto');
    await webhook(scored('1003', uid, 4, '2026-12-05T13:05:00Z'));
    t = (await call('GET', '/api/tickets', 'tok_isa')).json().find((x: { ticket_id: string }) => x.ticket_id === '1003');
    expect(t).toMatchObject({ state: 'pronto', xp: 40 });
  });

  it('derrotar o monstro dá o XP uma vez; outro técnico não coleta', async () => {
    expect((await call('POST', '/api/tickets/1001/claim', 'tok_fel')).statusCode).toBe(404);
    expect((await call('POST', '/api/tickets/1001/claim', 'tok_isa')).json()).toEqual({ xp: 90, alreadyClaimed: false });
    expect((await call('POST', '/api/tickets/1001/claim', 'tok_isa')).json()).toEqual({ xp: 0, alreadyClaimed: true });
    const led = (await call('GET', '/api/ledger', 'tok_isa')).json();
    expect(led.total).toBe(90);
    const t = (await call('GET', '/api/tickets', 'tok_isa')).json().find((x: { ticket_id: string }) => x.ticket_id === '1001');
    expect(t.state).toBe('coletado');
  });

  it('jogador não vê os chamados de outro pedindo pelo id; o Mestre vê', async () => {
    const asPlayer = (await call('GET', '/api/tickets?characterId=char_isabelle', 'tok_fel')).json();
    expect(asPlayer).toHaveLength(0);
    const asGm = (await call('GET', '/api/tickets?characterId=char_isabelle', 'tok_gm')).json();
    expect(asGm.length).toBeGreaterThan(0);
  });
});

describe('tempo real (SSE)', () => {
  it('o NOTIFY do banco chega ao dono do chamado', async () => {
    const got: string[] = [];
    const fake = { raw: { write: (s: string) => { got.push(s); return true; }, on: () => {} } };
    hub.subscribe('char_isabelle', fake as never);
    await webhook(scored('1004', USERS.tok_isa!.userId, 2));
    for (let i = 0; i < 40 && !got.some((s) => s.includes('1004')); i++) await new Promise((r) => setTimeout(r, 50));
    expect(got.join('')).toContain('event: ticket');
    expect(got.join('')).toContain('1004');
  });
});

describe('mês, caça e provas', () => {
  it('só o Mestre fecha o mês; check-in uma vez entrega o pacote', async () => {
    expect((await call('POST', '/api/gm/months/2026-11/close', 'tok_isa', { entries: [{ characterId: 'char_isabelle', absences: 1 }] })).statusCode).toBe(403);
    expect((await call('POST', '/api/gm/months/2026-11/close', 'tok_gm', { entries: [{ characterId: 'char_isabelle', absences: 1 }] })).json().updated).toBe(1);
    const [m] = (await call('GET', '/api/months', 'tok_isa')).json();
    expect(m.points).toBe(20);
    expect((await call('POST', `/api/months/${m.id}/claim`, 'tok_isa')).json().points).toBe(20);
    expect((await call('POST', `/api/months/${m.id}/claim`, 'tok_isa')).statusCode).toBe(404);
    // mês já resgatado não muda
    await call('POST', '/api/gm/months/2026-11/close', 'tok_gm', { entries: [{ characterId: 'char_isabelle', absences: 5 }] });
    expect((await call('GET', '/api/months', 'tok_isa')).json()[0].points).toBe(20);
  });

  it('caça: o limite diário de 30 pontos vale no servidor', async () => {
    expect((await call('POST', '/api/hunt', 'tok_fel', { points: 25, progress: 0.4 })).json().awarded).toBe(25);
    expect((await call('POST', '/api/hunt', 'tok_fel', { points: 25, progress: 0.5 })).json()).toMatchObject({ awarded: 5, usedToday: 30 });
    expect((await call('POST', '/api/hunt', 'tok_fel', { points: 99, progress: 0.5 })).statusCode).toBe(400);
  });

  it('prova: jogador nunca recebe o gabarito; nota é do servidor; Mestre valida', async () => {
    await db.query(`insert into tiquest.exams (id, track, tier, title, questions) values ('t1', 'sql', 1, 'Teste', $1)`,
      [JSON.stringify([{ kind: 'choice', text: 'a?', options: ['x', 'y'], answer: 1 }, { kind: 'short', text: 'b?', accept: ['select'] }])]);
    const [ex] = (await call('GET', '/api/exams', 'tok_isa')).json();
    expect(JSON.stringify(ex)).not.toContain('"answer"');
    expect(JSON.stringify(ex)).not.toContain('accept');
    expect((await call('POST', '/api/exams/t1/attempts', 'tok_isa', { answers: [0, 'nada'] })).json()).toMatchObject({ passed: false, score: 0 });
    const ok = await call('POST', '/api/exams/t1/attempts', 'tok_isa', { answers: [1, ' SELECT '], telemetry: { pastes: [] } });
    expect(ok.statusCode).toBe(201);
    expect((await call('POST', '/api/exams/t1/attempts', 'tok_isa', { answers: [1, 'select'] })).statusCode).toBe(409);
    expect((await call('GET', '/api/gm/attempts', 'tok_isa')).statusCode).toBe(403);
    const [pend] = (await call('GET', '/api/gm/attempts', 'tok_gm')).json();
    expect(pend.display_name).toBe('Isabelle');
    expect((await call('POST', `/api/gm/attempts/${pend.id}/review`, 'tok_gm', { status: 'APPROVED' })).json().ok).toBe(true);
    expect((await call('POST', `/api/gm/attempts/${pend.id}/review`, 'tok_gm', { status: 'APPROVED' })).statusCode).toBe(404);
  });
});

describe('login único com o GRTI (GrtiAuth)', () => {
  it('confere o token no Auth do GRTI e pergunta se é admin da T.I; guarda em cache', async () => {
    const calls: string[] = [];
    const fakeFetch = (async (url: string, init?: RequestInit) => {
      calls.push(url);
      const auth = (init?.headers as Record<string, string>).Authorization;
      if (url.endsWith('/auth/v1/user')) {
        return auth === 'Bearer bom' || auth === 'Bearer chefe'
          ? new Response(JSON.stringify({ id: auth === 'Bearer bom' ? 'u-1' : 'u-2', email: 'a@b' }), { status: 200 })
          : new Response('{}', { status: 401 });
      }
      return new Response(JSON.stringify(auth === 'Bearer chefe'), { status: 200 });
    }) as typeof fetch;
    const a = new GrtiAuth('https://grti.example', 'anon', 'org', fakeFetch);
    expect(await a.verify('ruim')).toBeNull();
    expect(await a.verify('bom')).toEqual({ userId: 'u-1', email: 'a@b', isMaster: false });
    expect(await a.verify('chefe')).toMatchObject({ isMaster: true });
    const before = calls.length;
    await a.verify('bom');
    expect(calls.length).toBe(before);
    expect(calls.some((c) => c.endsWith('/rest/v1/rpc/has_role_in_org'))).toBe(true);
  });
});
