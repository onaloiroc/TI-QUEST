import { z } from 'zod';

/** Variáveis de ambiente da API. Segredos ficam só no .env da VPS (nunca no repositório). */
const Env = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().default(8080),
  HOST: z.string().default('0.0.0.0'),
  /** Projeto Supabase do GRTI: o login é o mesmo do GRTI (T80). */
  GRTI_SUPABASE_URL: z.string().url(),
  GRTI_SUPABASE_ANON_KEY: z.string().min(1),
  /** organization_id da T.I no GRTI: admin dessa organização = Mestre. */
  GRTI_ORG_ID: z.string().uuid(),
  /** Segredo HMAC compartilhado com o webhook do GRTI (Vault do GRTI: tiquest_webhook_secret). */
  GRTI_EVENTS_SECRET: z.string().min(32, 'use um segredo com pelo menos 32 caracteres'),
  /** Início da integração (T47): eventos anteriores não viram monstros. */
  GO_LIVE_AT: z.string().datetime({ offset: true }).optional(),
  /** Origens do jogo autorizadas (CORS), separadas por vírgula. */
  CORS_ORIGINS: z.string().default(''),
  /** Atrás de proxy reverso (Traefik/Nginx): confia no X-Forwarded-For. */
  TRUST_PROXY: z.enum(['true', 'false']).default('true'),
  MIGRATE_ON_START: z.enum(['true', 'false']).default('true'),
  LOG_LEVEL: z.string().default('info'),
});
export type Config = z.infer<typeof Env>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const r = Env.safeParse(env);
  if (!r.success) {
    const msg = r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuração inválida: ${msg}`);
  }
  return r.data;
}
