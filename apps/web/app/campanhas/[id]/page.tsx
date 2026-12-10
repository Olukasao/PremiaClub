"use client";
import Link from "next/link";
import { use, useState } from "react";
import { SandboxNote } from "@/components/site/CampaignTicket";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import { brl, fmtDate, lucky, num } from "@/lib/api";
import { KIND, STATE, pub, useCanSignIn, usePublic, type PublicCampaign, type PublicDraw } from "@/lib/public";
import { chance } from "@/components/site/Extras";

/** Como se ganham números, por tipo de campanha (o detalhe fica no regulamento completo). */
const HOW_NUMBERS: Record<string, string> = {
  LOYALTY: "Cada fatura ou mensalidade paga inteira até o vencimento gera um número, sozinho.",
  FREE_PROMO: "Participação gratuita: os números saem pela regra da campanha, sem compra.",
  PARTNER_EXCLUSIVE: "Só para clientes da empresa parceira: cada compra identificada gera um número.",
  COLLECTIVE: "Clientes de todas as empresas participantes ganham números pela regra de cada uma.",
  INSTITUTIONAL: "Os números saem pela regra da campanha descrita no regulamento.",
  SEASONAL: "Campanha de época: pagamentos em dia no período geram números.",
  SANDBOX_EXPERIMENT: "Campanha de teste: os números saem pela compra de demonstração.",
};

type Detail = {
  campaign: PublicCampaign;
  prizes: { position: number; name: string; description: string | null; image: string | null; referenceValueCents: number | null }[];
  partners: { name: string; role: string }[];
  regulations: { version: number; sha256: string; created_at: string }[];
  draw: PublicDraw | null;
};

export default function CampaignPublic({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error } = usePublic<Detail>(`campaigns/${id}`);
  const [reg, setReg] = useState<{ version: number; body: string; sha256: string } | null>(null);
  const [regErr, setRegErr] = useState<string | null>(null);
  const latest = data?.regulations[0];
  const canSignIn = useCanSignIn();
  const c = data?.campaign;
  return (
    <div className="sorte">
      <SiteHeader />
      <main id="conteudo" className="wrap pb-24 pt-10">
        <Link href="/rifas" className="small hover:underline">Todas as campanhas</Link>
        {error && <div className="panel panel-pad mt-8"><p className="body">Campanha não encontrada. Ela pode ter sido encerrada ou ainda não ter sido publicada.</p><Link href="/rifas" className="btn btn-ghost btn-sm mt-4">Ver campanhas</Link></div>}
        {!data && !error && <div className="skeleton mt-8" style={{ height: 40, width: 320 }} />}
        {data && c && (
          <>
            <div className="split split-top mt-6">
              <div>
                <span className="status" data-tone={STATE[c.state]?.[1]}>{STATE[c.state]?.[0] ?? c.state}</span>
                <h1 className="display mt-4" style={{ fontSize: "clamp(2.4rem, 5vw, 4rem)" }}>{c.title}</h1>
                <p className="lede mt-5">{c.summary}</p>
                <dl className="meta-grid mt-8">
                  <div><dt>Participações</dt><dd>{fmtDate(c.startsAt)} a {fmtDate(c.endsAt)}</dd></div>
                  <div><dt>Apuração</dt><dd>{fmtDate(c.drawAt, true)}</dd></div>
                  <div><dt>Números emitidos</dt><dd className="tabular">{num(c.ticketsIssued)}</dd></div>
                  <div><dt>Modalidade</dt><dd>{KIND[c.kind] ?? c.kind}</dd></div>
                  <div><dt>{data.partners.length > 1 ? "Empresas" : "Empresa"}</dt><dd>{data.partners.map((p) => p.name).join(", ") || c.partner}</dd></div>
                </dl>
                <div className="mt-8 flex flex-wrap gap-3">
                  {canSignIn && <Link href="/carteira" className="btn btn-gold">Ver meus números</Link>}
                  {latest && <button className="btn btn-ghost" onClick={async () => { setRegErr(null); try { setReg(await pub(`campaigns/${id}/regulations/${latest.version}`)); } catch (e) { setRegErr((e as Error).message); } }}>Ler regulamento (v{latest.version})</button>}
                </div>
                {regErr && <p className="error-text mt-3">{regErr}</p>}
              </div>
              <div className="feature">
                <div className="feature-art"><img src={c.heroImage ?? "/prizes/ticket.svg"} alt="" /></div>
                <div className="feature-body">
                  <h2 className="h3">Prêmios</h2>
                  <ol className="result-list">{data.prizes.map((p) => <li key={p.position}><span className="result-num tabular">{p.position}º</span><span>{p.name}<span className="small block">{p.description}</span></span><span className="small">{p.referenceValueCents ? brl(p.referenceValueCents) : ""}</span></li>)}</ol>
                  <p className="small mt-4">Valores de referência fictícios.</p>
                </div>
              </div>
            </div>
            <section className="rules-short mt-12" aria-labelledby="rs-h">
              <h2 id="rs-h" className="h3">Regulamento resumido</h2>
              <dl className="rules-short-list mt-5">
                <div><dt>Quem participa</dt><dd>{c.kind === "PARTNER_EXCLUSIVE" ? "Clientes" : "Clientes em dia"} de {data.partners.map((p) => p.name).join(", ") || c.partner}.</dd></div>
                <div><dt>Como ganhar números</dt><dd>{HOW_NUMBERS[c.kind] ?? HOW_NUMBERS.INSTITUTIONAL}</dd></div>
                <div><dt>Período</dt><dd>De {fmtDate(c.startsAt)} a {fmtDate(c.endsAt)}, no horário de Brasília.</dd></div>
                <div><dt>Sorteio</dt><dd>{fmtDate(c.drawAt, true)}, sobre a lista de números travada no fim do período.{!data.draw && chance(c.ticketsIssued) ? ` Hoje, a chance com 1 número é de ${chance(c.ticketsIssued)}.` : ""} {!data.draw && <Link className="underline" href={`/ao-vivo/${c.id}`}>Assistir ao vivo</Link>}</dd></div>
                <div><dt>Prêmios</dt><dd>{data.prizes.length} {data.prizes.length === 1 ? "prêmio" : "prêmios"}; cada número pode ganhar uma vez só. A empresa responsável entra em contato com quem ganhar.</dd></div>
                <div><dt>Privacidade</dt><dd>O resultado mostra só primeiro nome, inicial do sobrenome e cidade.</dd></div>
              </dl>
              <p className="small mt-4">Este resumo não substitui o regulamento completo{latest ? ` (versão ${latest.version})` : ""}, que vale em caso de dúvida.</p>
            </section>
            {data.draw && (
              <section className="panel panel-pad mt-12" aria-labelledby="res-h">
                <h2 id="res-h" className="h3">Resultado da apuração, {fmtDate(data.draw.executedAt, true)}</h2>
                <ol className="result-list mt-4">{data.draw.results.map((w) => <li key={w.position}><span className="tabular result-num">{lucky(w.luckyNumber)}</span><span>{w.winnerAlias}{w.city ? `, ${w.city}` : ""}</span><span className="small">{w.prize || `${w.position}º prêmio`}</span></li>)}</ol>
                <dl className="draw-proof"><dt>Bilhetes no snapshot</dt><dd>{num(data.draw.snapshot.entries)}</dd><dt>Hash do snapshot</dt><dd>{data.draw.snapshot.sha256}</dd><dt>Hash do relatório</dt><dd>{data.draw.reportSha256}</dd><dt>Método</dt><dd>{data.draw.algorithmDescription || data.draw.algorithm}</dd></dl>
                <Link href={`/transparencia?campanha=${c.id}`} className="btn btn-ghost btn-sm mt-5">Refazer a conta deste sorteio</Link>
              </section>
            )}
            {reg && <section className="panel panel-pad mt-12" aria-label="Regulamento"><div className="flex flex-wrap justify-between gap-3"><h2 className="h3">Regulamento, versão {reg.version}</h2><span className="small font-mono break-all">SHA-256 {reg.sha256}</span></div><div className="body mt-5 whitespace-pre-wrap" style={{ maxWidth: "72ch" }}>{reg.body}</div></section>}
            <div className="mt-12"><SandboxNote>Campanha de demonstração, sem validade comercial. Nesta campanha nenhum número é vendido: eles são distribuídos pela regra da campanha.</SandboxNote></div>
          </>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
