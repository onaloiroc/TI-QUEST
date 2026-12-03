import type { FastifyReply } from 'fastify';
import pg from 'pg';

/**
 * Tempo real (T80): o Postgres avisa (NOTIFY tiquest_tickets) a cada mudança de chamado; a API repassa por SSE
 * só para as conexões do dono do chamado. Substitui o Realtime do Supabase.
 */
export class RealtimeHub {
  private subs = new Map<string, Set<FastifyReply>>();
  private client: pg.Client | null = null;
  private ping: NodeJS.Timeout | null = null;

  async start(url: string) {
    this.client = new pg.Client({ connectionString: url });
    this.client.on('notification', (n) => {
      if (n.channel !== 'tiquest_tickets' || !n.payload) return;
      try {
        const { character_id, ticket_id } = JSON.parse(n.payload) as { character_id: string; ticket_id: string };
        this.send(character_id, 'ticket', { ticket_id });
      } catch { /* aviso inválido: ignora */ }
    });
    this.client.on('error', () => void this.restart(url));
    await this.client.connect();
    await this.client.query('listen tiquest_tickets');
    this.ping = setInterval(() => this.broadcastComment(), 25_000);   // mantém a conexão viva atrás do proxy
  }

  private async restart(url: string) {
    await this.stop();
    setTimeout(() => void this.start(url).catch(() => void this.restart(url)), 3000);
  }

  async stop() {
    if (this.ping) clearInterval(this.ping);
    this.ping = null;
    const c = this.client;
    this.client = null;
    await c?.end().catch(() => {});
  }

  subscribe(characterId: string, reply: FastifyReply) {
    let set = this.subs.get(characterId);
    if (!set) this.subs.set(characterId, (set = new Set()));
    set.add(reply);
    reply.raw.on('close', () => {
      set!.delete(reply);
      if (set!.size === 0) this.subs.delete(characterId);
    });
  }

  send(characterId: string, event: string, data: unknown) {
    for (const r of this.subs.get(characterId) ?? []) r.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  private broadcastComment() {
    for (const set of this.subs.values()) for (const r of set) r.raw.write(': ping\n\n');
  }

  get connections() {
    let n = 0;
    for (const s of this.subs.values()) n += s.size;
    return n;
  }
}
