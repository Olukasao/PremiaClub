import { hostname } from "node:os";
import { loadConfig } from "./config.js";
import { createPool } from "./db/pool.js";
import { claim, complete, fail, reclaimStale } from "./modules/jobs.js";
import { processPaymentEvent } from "./modules/integrations/payment-events.js";

/** Worker: processa a fila do banco. Rode quantos quiser (SKIP LOCKED evita disputa). Sem rede externa. */
const cfg = loadConfig();
const db = createPool(cfg.db, 12);
const id = `${hostname()}:${process.pid}`;
const CONCURRENCY = Number(process.env.WORKER_CONCURRENCY ?? 6);
let stop = false;
process.on("SIGINT", () => (stop = true));
process.on("SIGTERM", () => (stop = true));

const handlers: Record<string, (p: any) => Promise<unknown>> = {
  "payment_event.process": (p) => processPaymentEvent(db, cfg, p.paymentEventId),
};

console.log(`[worker ${id}] sandbox, concorrência ${CONCURRENCY}`);
let lastReclaim = 0, processed = 0;
while (!stop) {
  if (Date.now() - lastReclaim > 30_000) { await reclaimStale(db).catch(() => {}); lastReclaim = Date.now(); }
  const jobs = await claim(db, id, CONCURRENCY * 4).catch((e) => { console.error("claim", e.message); return []; });
  if (!jobs.length) { await new Promise((r) => setTimeout(r, 500)); continue; }
  for (let i = 0; i < jobs.length; i += CONCURRENCY) {
    await Promise.all(jobs.slice(i, i + CONCURRENCY).map(async (j) => {
      const h = handlers[j.kind];
      try { if (!h) throw new Error(`tipo de job desconhecido: ${j.kind}`); await h(j.payload); await complete(db, j.id); processed++; }
      catch (e) { await fail(db, j, e); }
    }));
  }
  if (processed && processed % 500 < CONCURRENCY * 4) console.log(`[worker] ${processed} jobs processados`);
}
await db.end();
