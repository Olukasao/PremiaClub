"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import Ticket3D from "@/components/Ticket3D";
import { Logo } from "@/components/Logo";
import { TicketCard } from "@/components/TicketCard";
import { api, fmtDate, lucky } from "@/lib/api";

type Campaign = { id: string; title: string; summary: string; tenantName: string; kind: string; state: string; drawAt: string; heroImage: string | null; ticketsIssued: number; visualTheme: string };
type DrawRow = { campaign_id: string; title: string; state: string; draw_at: string; trade_name: string; draw_id: string | null; executed_at: string | null; canonical_sha256: string | null; entries_count: number | null };

const KIND: Record<string, string> = { FREE_PROMO: "Gratuita", LOYALTY: "Fidelidade", PARTNER_EXCLUSIVE: "Exclusiva de parceiro", COLLECTIVE: "Coletiva", INSTITUTIONAL: "Institucional", SEASONAL: "Sazonal", SANDBOX_EXPERIMENT: "Experimento" };
const STATE: Record<string, [string, string]> = { ACTIVE: ["Participações abertas", "ok"], SANDBOX_TESTING: ["Em teste", "volt"], SCHEDULED: ["Agendada", "warn"], PAUSED: ["Pausada", "warn"], CLOSED: ["Encerrada", ""], SNAPSHOT_LOCKED: ["Apuração em preparo", "gold"], DRAWN: ["Apurada", "gold"] };

function Header() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => { const f = () => setScrolled(window.scrollY > 24); f(); window.addEventListener("scroll", f, { passive: true }); return () => window.removeEventListener("scroll", f); }, []);
  return (
    <header className={`site-header ${scrolled ? "is-scrolled" : ""}`}>
      <div className="wrap flex h-16 items-center justify-between gap-3">
        <Logo />
        <nav aria-label="Seções" className="hidden items-center gap-7 text-sm lg:flex">
          <a href="#campanhas">Campanhas</a><a href="#como-funciona">Como funciona</a><a href="#resultados">Resultados</a><a href="#parceiros">Empresas parceiras</a><a href="#transparencia">Transparência</a>
        </nav>
        <div className="flex items-center gap-2">
          <Link href="/admin" className="btn btn-ghost btn-sm hidden sm:inline-flex">Painel</Link>
          <Link href="/carteira" className="btn btn-gold btn-sm">Minha carteira</Link>
        </div>
      </div>
    </header>
  );
}

function Hero({ campaigns }: { campaigns: Campaign[] }) {
  const active = campaigns.filter((c) => c.state === "ACTIVE").length;
  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="wrap hero-grid">
        <div className="hero-copy">
          <p className="small hero-kicker">Ambiente privado de demonstração</p>
          <h1 id="hero-title" className="display">O extraordinário começa com uma oportunidade.</h1>
          <p className="lede mt-6">Uma nova experiência em premiações, recompensas e benefícios exclusivos — com números da sorte emitidos por regras públicas e apurações registradas.</p>
          <div className="mt-9 flex flex-wrap gap-3">
            <a href="#campanhas" className="btn btn-gold">Ver campanhas</a>
            <a href="#como-funciona" className="btn btn-ghost">Entender como funciona</a>
          </div>
          <dl className="hero-facts">
            <div><dt>Campanhas abertas</dt><dd className="tabular">{active || "—"}</dd></div>
            <div><dt>Apuração</dt><dd>Snapshot congelado e hash SHA-256</dd></div>
            <div><dt>Regulamento</dt><dd>Versionado, com histórico</dd></div>
          </dl>
        </div>
        <div className="hero-visual"><Ticket3D number="047.829" scrollDriven /></div>
      </div>
    </section>
  );
}

function Campaigns({ items }: { items: Campaign[] }) {
  const order = ["ACTIVE", "SCHEDULED", "SANDBOX_TESTING", "PAUSED", "CLOSED", "SNAPSHOT_LOCKED", "DRAWN"];
  const shown = items.filter((c) => c.kind !== "SANDBOX_EXPERIMENT" && !c.title.startsWith("Apuração de teste")).sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || b.ticketsIssued - a.ticketsIssued);
  const [feature, ...rest] = shown;
  return (
    <section id="campanhas" className="section" aria-labelledby="camp-title">
      <div className="wrap">
        <div className="section-head"><h2 id="camp-title" className="h2">Campanhas em destaque</h2><p className="body">Cada campanha tem empresa responsável, regulamento versionado e data de apuração. Todas as campanhas abaixo são demonstrações do sandbox.</p></div>
        {!feature ? <div className="panel panel-pad mt-10"><p className="body">Nenhuma campanha ainda. Gere o cenário de demonstração no <Link className="underline" href="/admin/lab">PremiaClub Lab</Link>.</p></div> : (
          <div className="showcase mt-12">
            <article className="feature">
              <div className="feature-art"><img src={feature.heroImage ?? "/prizes/ticket.svg"} alt="" width={400} height={300} /></div>
              <div className="feature-body">
                <span className="status" data-tone={STATE[feature.state]?.[1]}>{STATE[feature.state]?.[0] ?? feature.state}</span>
                <h3 className="h2 mt-3">{feature.title}</h3>
                <p className="body mt-3">{feature.summary}</p>
                <dl className="meta-grid mt-6">
                  <div><dt>Responsável</dt><dd>{feature.tenantName}</dd></div>
                  <div><dt>Modalidade</dt><dd>{KIND[feature.kind]}</dd></div>
                  <div><dt>Apuração</dt><dd>{fmtDate(feature.drawAt)}</dd></div>
                  <div><dt>Números emitidos</dt><dd className="tabular">{feature.ticketsIssued.toLocaleString("pt-BR")}</dd></div>
                </dl>
                <div className="mt-7 flex gap-3"><Link href={`/campanhas/${feature.id}`} className="btn btn-gold">Ver detalhes e regulamento</Link></div>
              </div>
            </article>
            <ul className="shelf" role="list">
              {rest.map((c) => (
                <li key={c.id}>
                  <Link href={`/campanhas/${c.id}`} className="shelf-row">
                    <img src={c.heroImage ?? "/prizes/ticket.svg"} alt="" width={96} height={72} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-3"><span className="h3">{c.title}</span></div>
                      <p className="small mt-1 truncate">{c.tenantName} · {KIND[c.kind]}</p>
                    </div>
                    <div className="shelf-side"><span className="status" data-tone={STATE[c.state]?.[1]}>{STATE[c.state]?.[0] ?? c.state}</span><span className="small">Apuração {fmtDate(c.drawAt)}</span></div>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

function HowItWorks() {
  const steps = [
    ["Escolha uma campanha elegível", "Veja quem é a empresa responsável, o regulamento e o que conta para participar — por exemplo, pagar a fatura até o vencimento."],
    ["Receba seus números da sorte", "Quando a regra é cumprida, o número é emitido automaticamente e aparece na sua carteira, com código de verificação."],
    ["Acompanhe a apuração", "Na data marcada, os bilhetes válidos são congelados num snapshot com hash e o resultado é registrado antes de qualquer exibição."],
  ];
  return (
    <section id="como-funciona" className="section section-alt" aria-labelledby="how-title">
      <div className="wrap how">
        <h2 id="how-title" className="h2">Três passos, nenhuma letra miúda escondida.</h2>
        <ol className="how-steps">
          {steps.map(([t, d], i) => (
            <li key={t}><span className="how-n tabular" aria-hidden="true">{i + 1}</span><div><h3 className="h3">{t}</h3><p className="body mt-2">{d}</p></div></li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function WalletDemo() {
  const demo = [
    { id: "d1", luckyNumber: 47829, campaign: "Conexão Premiada", partner: "Acessanet (demonstração)", origin: "partner_payment", status: "valid", issuedAt: "2026-11-10T13:20:00.000Z", verificationCode: "K7Q2M9XAP4RT" },
    { id: "d2", luckyNumber: 318204, campaign: "Setup dos Sonhos", partner: "Acessanet (demonstração)", origin: "partner_payment", status: "valid", issuedAt: "2026-10-10T14:05:00.000Z", verificationCode: "H3W8NC2ZLQ6E", theme: "electric" },
    { id: "d3", luckyNumber: 902117, campaign: "Rota Livre", partner: "Academia Pulso (fictícia)", origin: "partner_payment", status: "valid", issuedAt: "2026-08-21T11:40:00.000Z", verificationCode: "P5T9DV4MRK2B", theme: "aurora" },
  ];
  const [i, setI] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const t = demo[i]!;
  return (
    <section className="section" aria-labelledby="wallet-title">
      <div className="wrap split">
        <div>
          <h2 id="wallet-title" className="h2">Seus bilhetes, guardados como deveriam.</h2>
          <p className="body mt-5">Cada número da sorte vira um bilhete digital com campanha, origem, data de emissão e código de verificação. Clique no bilhete para ver o verso.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <button type="button" className="btn btn-gold" onClick={() => setRevealed(true)} disabled={revealed}>Revelar número</button>
            <button type="button" className="btn btn-ghost" onClick={() => { setI((i + 1) % demo.length); setRevealed(false); }}>Próximo bilhete</button>
          </div>
          <p className="small mt-4" aria-live="polite">Bilhete {i + 1} de {demo.length} · {t.campaign}</p>
        </div>
        <div className="wallet-stage">
          <div className="wallet-stack" aria-hidden="true"><span /><span /></div>
          <div key={t.id} className="wallet-current"><TicketCard t={t} revealed={revealed} /></div>
        </div>
      </div>
    </section>
  );
}

function Partners() {
  return (
    <section id="parceiros" className="section section-alt" aria-labelledby="partners-title">
      <div className="wrap split">
        <div>
          <h2 id="partners-title" className="h2">Sua internet também pode trazer novas oportunidades.</h2>
          <p className="body mt-5">A Acessanet é a primeira parceira de demonstração. No modelo planejado, clientes elegíveis recebem um número da sorte a cada fatura paga até o vencimento — sem cadastro duplicado, com acesso pela Central do Assinante.</p>
          <p className="small mt-4">Parceria exibida apenas como demonstração. A integração real depende de autorização formal e revisão jurídica.</p>
        </div>
        <div className="partner-card">
          <div className="flex items-center justify-between"><span className="partner-logo" style={{ background: "#1FA2FF" }}>AN</span><span className="status" data-tone="volt">Demonstração</span></div>
          <h3 className="h3 mt-6">Acessanet × PremiaClub</h3>
          <ul className="partner-flow mt-5">
            <li>Fatura paga até o vencimento</li><li>Evento financeiro autenticado (HMAC)</li><li>Regra de elegibilidade aplicada</li><li>Número emitido na carteira</li>
          </ul>
          <Link href="/central-preview" className="btn btn-ghost btn-sm mt-7">Ver prévia na Central do Assinante</Link>
        </div>
      </div>
    </section>
  );
}

function Transparency() {
  const rows = [
    ["Modalidade", "Cada campanha informa sua modalidade. Nesta versão, todas são demonstrações sem validade comercial."],
    ["Elegibilidade", "As regras ficam no regulamento e são aplicadas no servidor; o navegador nunca decide quem participa."],
    ["Responsáveis", "Empresa responsável e empresas aderentes aparecem em cada campanha."],
    ["Regulamento", "Versionado, com hash de cada versão e histórico público dentro da campanha."],
    ["Apuração", "Bilhetes válidos são congelados num snapshot; o sorteio usa gerador criptográfico e o resultado é gravado antes da exibição. Ninguém escolhe o contemplado."],
    ["Segurança dos dados", "Dados pessoais cifrados e separados; contemplados aparecem só com primeiro nome e inicial."],
    ["Autorizações", "Nenhum certificado de autorização foi emitido para estas demonstrações — e por isso nenhum é exibido."],
  ];
  return (
    <section id="transparencia" className="section" aria-labelledby="transp-title">
      <div className="wrap split split-top">
        <h2 id="transp-title" className="h2">O que você pode verificar.</h2>
        <dl className="transp">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      </div>
    </section>
  );
}

function Results({ draws }: { draws: { row: DrawRow; report: any }[] }) {
  return (
    <section id="resultados" className="section section-alt" aria-labelledby="res-title">
      <div className="wrap">
        <div className="section-head"><h2 id="res-title" className="h2">Resultados anteriores</h2><p className="body">Ganhadores fictícios gerados no sandbox. Cada resultado traz o hash do snapshot que o originou.</p></div>
        {draws.length === 0 ? <p className="body mt-8">Ainda não há apurações. Execute uma no Lab para ver o histórico aqui.</p> : (
          <div className="results mt-10">
            {draws.map(({ row, report }) => (
              <article key={row.campaign_id} className="result">
                <div className="result-head"><h3 className="h3">{row.title}</h3><span className="small">{row.trade_name} · apurada em {fmtDate(row.executed_at)}</span></div>
                <ol className="result-list">
                  {report.results.map((r: any) => (
                    <li key={r.position}><span className="tabular result-num">{lucky(r.luckyNumber)}</span><span>{r.winnerAlias}{r.city ? `, ${r.city}` : ""}</span><span className="small">{r.prize ?? `${r.position}º prêmio`}</span></li>
                  ))}
                </ol>
                <p className="small mt-4 break-all font-mono">snapshot {row.canonical_sha256?.slice(0, 24)}… · {row.entries_count} bilhetes</p>
                <Link href={`/live/${row.campaign_id}`} className="btn btn-ghost btn-sm mt-4">Assistir no PremiaClub Live</Link>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function B2B() {
  const [sent, setSent] = useState(false);
  const items = ["Campanhas personalizadas com a sua marca", "Incentivo à pontualidade e fidelização", "Integração com sistemas financeiros por API assinada", "Painel de resultados por empresa, isolado das demais", "White label e domínio próprio (futuro)"];
  return (
    <section className="section" aria-labelledby="b2b-title">
      <div className="wrap split split-top">
        <div>
          <h2 id="b2b-title" className="h2">Seja uma empresa parceira.</h2>
          <ul className="b2b-list mt-7">{items.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
        <form className="panel panel-pad grid gap-4" onSubmit={(e) => { e.preventDefault(); setSent(true); }} aria-describedby="b2b-note">
          <div className="field"><label htmlFor="b-name">Nome da empresa</label><input id="b-name" className="input" required maxLength={120} /></div>
          <div className="field"><label htmlFor="b-seg">Segmento</label><select id="b-seg" className="select"><option>Provedor de internet</option><option>Varejo</option><option>Saúde e bem-estar</option><option>Outro</option></select></div>
          <div className="field"><label htmlFor="b-msg">O que você quer incentivar?</label><textarea id="b-msg" className="textarea" maxLength={800} placeholder="Ex.: pagamento em dia, renovação de plano…" /></div>
          <button className="btn btn-gold" type="submit">Simular envio</button>
          <p id="b2b-note" className="small" aria-live="polite">{sent ? "Recebido em modo demonstração — nada foi enviado para fora deste computador." : "Modo demonstração: o formulário não envia dados."}</p>
        </form>
      </div>
    </section>
  );
}

function Faq() {
  const qs = [
    ["Isso é uma rifa?", "Não. Esta versão é um ambiente privado de demonstração, sem venda de bilhetes, sem pagamentos reais e sem validade comercial. Campanhas reais exigirão modalidade autorizada e revisão jurídica."],
    ["Como recebo um número da sorte?", "Cumprindo a regra da campanha. No exemplo da Acessanet, cada fatura paga integralmente até o vencimento gera um número."],
    ["Pagar no dia do vencimento conta?", "Sim, na regra padrão. A data é considerada no horário de Brasília, então um pagamento às 23h30 do vencimento ainda conta."],
    ["E se o pagamento for estornado?", "O bilhete daquela fatura é cancelado, desde que a campanha ainda não tenha congelado os bilhetes para a apuração."],
    ["Alguém pode escolher o ganhador?", "Não. O sistema não tem nenhum campo para isso: o sorteio usa um gerador criptográfico sobre o snapshot congelado e cada campanha só pode ser apurada uma vez."],
    ["Meus dados aparecem para outras empresas?", "Não. Cada empresa só vê os próprios participantes, e o isolamento é verificado no servidor e em testes automatizados."],
  ];
  return (
    <section className="section section-alt" aria-labelledby="faq-title">
      <div className="wrap split split-top">
        <h2 id="faq-title" className="h2">Perguntas frequentes</h2>
        <div className="faq">{qs.map(([q, a]) => <details key={q}><summary>{q}</summary><p className="body">{a}</p></details>)}</div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="footer">
      <div className="wrap footer-grid">
        <div><Logo /><p className="small mt-4 max-w-xs">Grandes possibilidades começam com uma oportunidade.</p></div>
        <nav aria-label="Institucional" className="footer-col"><span>Plataforma</span><a href="#campanhas">Campanhas</a><a href="#parceiros">Empresas parceiras</a><a href="#transparencia">Transparência</a></nav>
        <nav aria-label="Documentos" className="footer-col"><span>Documentos</span><Link href="/documentos/regulamentos">Regulamentos</Link><Link href="/documentos/privacidade">Política de privacidade</Link><Link href="/documentos/termos">Termos de uso</Link></nav>
        <div className="footer-col"><span>Ambiente</span><p className="small">Sandbox local em 127.0.0.1. Nenhum serviço público ativo. Contato desativado nesta versão.</p></div>
      </div>
    </footer>
  );
}

export default function Landing() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [draws, setDraws] = useState<{ row: DrawRow; report: any }[]>([]);
  useEffect(() => {
    api<{ items: Campaign[] }>("/api/v1/campaigns").then((r) => setCampaigns(r.items)).catch(() => {});
    api<{ items: DrawRow[] }>("/api/v1/draws").then(async (r) => {
      const done = r.items.filter((d) => d.draw_id).slice(0, 4);
      setDraws(await Promise.all(done.map(async (row) => ({ row, report: (await api(`/api/v1/campaigns/${row.campaign_id}/draw`)).report }))));
    }).catch(() => {});
  }, []);
  return (
    <>
      <Header />
      <main id="conteudo">
        <Hero campaigns={campaigns} />
        <Campaigns items={campaigns} />
        <HowItWorks />
        <WalletDemo />
        <Partners />
        <Transparency />
        <Results draws={draws} />
        <B2B />
        <Faq />
      </main>
      <Footer />
    </>
  );
}
