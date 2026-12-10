import { FORBIDDEN_TRUE_FLAGS } from "@premiaclub/shared";

/**
 * Configuração FAIL-CLOSED.
 * - Qualquer flag proibida = true → o processo não inicia.
 * - APP_ENV diferente de "sandbox"/"test" → o processo não inicia.
 * - Host diferente de loopback → o processo não inicia.
 * - Segredo ausente/curto → o processo não inicia.
 */
export class ConfigError extends Error {}

function req(name: string, minLen = 1): string {
  const v = process.env[name];
  if (!v || v.length < minLen) throw new ConfigError(`Variável obrigatória ausente ou curta: ${name}`);
  return v;
}

export function assertSandbox(env: NodeJS.ProcessEnv = process.env): void {
  const appEnv = env.APP_ENV ?? "sandbox";
  if (appEnv !== "sandbox" && appEnv !== "test") {
    throw new ConfigError(`APP_ENV=${appEnv} não é permitido. Esta versão só roda em sandbox.`);
  }
  if ((env.SANDBOX_MODE ?? "true") !== "true") throw new ConfigError("SANDBOX_MODE precisa ser true.");
  if ((env.PRIVATE_ACCESS_ONLY ?? "true") !== "true") throw new ConfigError("PRIVATE_ACCESS_ONLY precisa ser true.");
  for (const f of FORBIDDEN_TRUE_FLAGS) {
    const v = (env[f] ?? "false").toLowerCase();
    if (v !== "false" && v !== "0" && v !== "") {
      throw new ConfigError(`${f}=${env[f]} recusado: integrações/publicação reais não existem nesta versão.`);
    }
  }
}

const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);

export function loadConfig() {
  assertSandbox();
  const host = process.env.API_HOST ?? "127.0.0.1";
  if (!LOOPBACK.has(host)) throw new ConfigError(`API_HOST=${host} recusado: só loopback.`);
  return {
    appEnv: (process.env.APP_ENV ?? "sandbox") as "sandbox" | "test",
    host,
    port: Number(process.env.API_PORT ?? 4610),
    webOrigin: `http://127.0.0.1:${process.env.WEB_PORT ?? 4600}`,
    db: {
      socketPath: req("DB_SOCKET"),
      database: process.env.APP_ENV === "test" ? "premiaclub_test" : (process.env.DB_NAME ?? "premiaclub"),
      user: req("DB_USER"),
      password: req("DB_PASSWORD", 16),
    },
    sessionSecret: req("SESSION_SECRET", 32),
    auditChainKey: req("AUDIT_CHAIN_KEY", 32),
    dataKey: req("DATA_ENCRYPTION_KEY", 64),
    sessionTtlMs: 8 * 60 * 60 * 1000,
    sessionIdleMs: 30 * 60 * 1000,
  };
}
export type AppConfig = ReturnType<typeof loadConfig>;
