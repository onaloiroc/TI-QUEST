import { createHash } from 'node:crypto';

/** Quem está chamando a API. `isMaster` = admin (ou super_admin) da organização T.I no GRTI. */
export type Actor = { userId: string; email: string | null; isMaster: boolean };

export interface AuthVerifier {
  verify(token: string): Promise<Actor | null>;
}

/**
 * Login único (T80): o jogo entra com a conta do GRTI (Supabase Auth do GRTI) e manda o access token.
 * A API confere o token no próprio Auth do GRTI e pergunta ao GRTI, com o token da pessoa, se ela é admin da T.I
 * (função has_role_in_org). Nenhuma chave de serviço do GRTI fica na VPS. Resultado em cache por 60 s.
 */
export class GrtiAuth implements AuthVerifier {
  private cache = new Map<string, { actor: Actor | null; until: number }>();
  constructor(
    private url: string,
    private anonKey: string,
    private orgId: string,
    private fetchFn: typeof fetch = fetch,
    private ttlMs = 60_000,
  ) {}

  async verify(token: string): Promise<Actor | null> {
    if (!token || token.length > 4096) return null;
    const key = createHash('sha256').update(token).digest('hex');
    const hit = this.cache.get(key);
    if (hit && hit.until > Date.now()) return hit.actor;
    const actor = await this.lookup(token).catch(() => null);
    this.cache.set(key, { actor, until: Date.now() + (actor ? this.ttlMs : 5_000) });
    if (this.cache.size > 5000) this.cache.clear();
    return actor;
  }

  private async lookup(token: string): Promise<Actor | null> {
    const headers = { apikey: this.anonKey, Authorization: `Bearer ${token}` };
    const u = await this.fetchFn(`${this.url}/auth/v1/user`, { headers, signal: AbortSignal.timeout(5000) });
    if (!u.ok) return null;
    const user = (await u.json()) as { id?: string; email?: string };
    if (!user.id) return null;
    const r = await this.fetchFn(`${this.url}/rest/v1/rpc/has_role_in_org`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ _user_id: user.id, _role: 'admin', _org: this.orgId }),
      signal: AbortSignal.timeout(5000),
    });
    const isMaster = r.ok && (await r.json()) === true;
    return { userId: user.id, email: user.email ?? null, isMaster };
  }
}
