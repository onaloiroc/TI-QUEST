import { createHmac, timingSafeEqual } from 'node:crypto';
import type pg from 'pg';
import { z } from 'zod';

/** Confere o cabeçalho `x-signature: sha256=<hex>` sobre o corpo bruto, em tempo constante. */
export function verifySignature(secret: string, rawBody: string, header: string | undefined): boolean {
  if (!header) return false;
  const got = Buffer.from(header.replace(/^sha256=/, ''), 'hex');
  const want = createHmac('sha256', secret).update(rawBody).digest();
  return got.length === want.length && timingSafeEqual(got, want);
}

export const GrtiEvent = z.object({
  event_id: z.string().min(1).max(200),
  event_type: z.enum(['ticket.assigned', 'ticket.closed', 'ticket.scored', 'ticket.reopened', 'ticket.rework']),
  user_id: z.string().uuid().nullable(),
  occurred_at: z.string().optional(),
  payload: z.object({
    ticket_id: z.union([z.string(), z.number()]).transform(String),
    title_short: z.string().nullish(),
    category_name: z.string().nullish(),
    points: z.number().nullish(),
  }).passthrough(),
});
export type GrtiEvent = z.infer<typeof GrtiEvent>;

export type IngestResult = 'duplicate' | 'ignored' | 'applied';

/**
 * Aplica um evento do GRTI (T45/T47), idempotente por event_id:
 * atribuído/reaberto = monstro adormecido; fechado ou pontuado = acordado com a pontuação (sem pontos, segue esperando).
 * Nenhum XP entra aqui: ele é coletado quando o técnico derrota o monstro.
 */
export async function ingestGrtiEvent(c: pg.PoolClient, e: GrtiEvent): Promise<IngestResult> {
  const ins = await c.query('insert into events_inbox (event_id, event_type, payload) values ($1, $2, $3) on conflict do nothing', [e.event_id, e.event_type, e]);
  if (ins.rowCount === 0) return 'duplicate';
  const at = e.occurred_at && !Number.isNaN(Date.parse(e.occurred_at)) ? new Date(e.occurred_at) : new Date();
  const { rows: [s] } = await c.query<{ go_live_at: Date }>('select go_live_at from settings');
  if (s && at < s.go_live_at) return 'ignored';                         // daqui pra frente
  if (!e.user_id) return 'ignored';
  const { rows: [ch] } = await c.query<{ id: string }>('select id from characters where user_id = $1 and is_active', [e.user_id]);
  if (!ch) return 'ignored';                                            // técnico ainda sem personagem
  const p = e.payload;
  const pts = p.points != null && p.points > 0 ? Math.round(p.points) : null;
  const title = p.title_short ? p.title_short.replace(/\s+/g, ' ').trim().slice(0, 80) : null;
  if (e.event_type === 'ticket.assigned' || e.event_type === 'ticket.reopened') {
    await c.query(
      `insert into tickets (ticket_id, character_id, title_short, category, status, points)
       values ($1, $2, $3, $4, 'OPEN', $5)
       on conflict (ticket_id) do update set character_id = excluded.character_id, status = 'OPEN', closed_at = null,
         updated_at = now(), points = coalesce(excluded.points, tickets.points),
         title_short = coalesce(excluded.title_short, tickets.title_short), category = coalesce(excluded.category, tickets.category)`,
      [p.ticket_id, ch.id, title, p.category_name ?? null, pts],
    );
    return 'applied';
  }
  if (e.event_type === 'ticket.closed' || e.event_type === 'ticket.scored') {
    await c.query(
      `insert into tickets (ticket_id, character_id, title_short, category, status, points, closed_at)
       values ($1, $2, $3, $4, case when $5::int is not null then 'CLOSED' else 'OPEN' end, $5, $6)
       on conflict (ticket_id) do update set
         points = coalesce(excluded.points, tickets.points),
         status = case when coalesce(excluded.points, tickets.points) is not null then 'CLOSED' else tickets.status end,
         closed_at = excluded.closed_at, updated_at = now(),
         title_short = coalesce(excluded.title_short, tickets.title_short), category = coalesce(excluded.category, tickets.category)`,
      [p.ticket_id, ch.id, title, p.category_name ?? null, pts, at],
    );
    return 'applied';
  }
  return 'ignored';
}
