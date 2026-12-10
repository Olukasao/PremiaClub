"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { CampaignTicket, SandboxNote } from "@/components/site/CampaignTicket";
import { PublicPage } from "@/components/site/SiteChrome";
import { usePublic, type PublicCampaign } from "@/lib/public";

const FILTERS = [
  { id: "abertas", label: "Abertas", states: ["ACTIVE"] },
  { id: "em-breve", label: "Em breve", states: ["SCHEDULED", "PAUSED"] },
  { id: "encerradas", label: "Encerradas", states: ["CLOSED", "SNAPSHOT_LOCKED", "DRAWN"] },
  { id: "todas", label: "Todas", states: null },
] as const;

export default function Rifas() {
  const { data, error } = usePublic<{ items: PublicCampaign[] }>("campaigns");
  const [f, setF] = useState<(typeof FILTERS)[number]["id"]>("abertas");
  const items = useMemo(() => (data?.items ?? []).filter((c) => c.kind !== "SANDBOX_EXPERIMENT"), [data]);
  const count = (states: readonly string[] | null) => items.filter((c) => !states || states.includes(c.state)).length;
  const active = FILTERS.find((x) => x.id === f)!;
  const shown = items.filter((c) => !active.states || (active.states as readonly string[]).includes(c.state));
  return (
    <PublicPage title="Rifas e campanhas" intro="Cada campanha tem uma empresa responsável, um regulamento com versão registrada e uma data de apuração definida antes de começar.">
      <section className="page-section">
        <div className="wrap grid gap-8">
          <SandboxNote><strong>Nestas campanhas nenhum número é vendido.</strong> Os números da sorte são distribuídos por regra da campanha, por exemplo pagar a fatura em dia. A compra de números fica em <Link className="underline" href="/comprar">Comprar bilhetes</Link>, só como demonstração. Este é um ambiente de demonstração: campanhas e prêmios são fictícios e não têm validade comercial.</SandboxNote>
          <div className="filter-row" role="group" aria-label="Filtrar campanhas">
            {FILTERS.map((x) => <button key={x.id} type="button" aria-pressed={f === x.id} onClick={() => setF(x.id)}>{x.label}<span>{data ? count(x.states) : ""}</span></button>)}
          </div>
          {error && <p className="error-text">{error}</p>}
          {!data && !error && <div className="ticket-grid">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 208, borderRadius: 14 }} />)}</div>}
          {data && (shown.length === 0
            ? <div className="panel panel-pad"><p className="body">Nenhuma campanha {active.label.toLowerCase()} agora. Veja as <button type="button" className="underline" onClick={() => setF("todas")}>demais campanhas</button>.</p></div>
            : <div className="ticket-grid">{shown.map((c) => <CampaignTicket key={c.id} c={c} />)}</div>)}
        </div>
      </section>
    </PublicPage>
  );
}
