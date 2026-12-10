"use client";
import Link from "next/link";
import { SandboxNote } from "@/components/site/CampaignTicket";
import { PublicPage } from "@/components/site/SiteChrome";
import { num } from "@/lib/api";
import { useCanSignIn, usePublic, type PublicStats } from "@/lib/public";

const PRINCIPLES: [string, string][] = [
  ["Ninguém escolhe ganhador", "O sistema não tem campo para isso. A apuração usa um gerador criptográfico sobre o snapshot congelado, e cada campanha só pode ser apurada uma vez."],
  ["Tudo pode ser conferido", "Cada sorteio registra o hash SHA-256 do snapshot e do relatório. Os regulamentos têm versão e hash próprios, e alterações ficam no histórico."],
  ["Regra antes de começar", "Data de apuração, prêmios e critérios de participação são definidos antes da campanha abrir e aparecem na página dela."],
  ["Seus dados ficam com quem você escolheu", "Cada empresa só vê os próprios participantes. Ganhadores aparecem em público só pelo primeiro nome, a inicial e a cidade."],
  ["Sem pressão", "Sem contadores falsos, sem urgência inventada e sem animações que fingem que você quase ganhou."],
];

export default function Sobre() {
  const { data: s } = usePublic<PublicStats>("stats");
  const canSignIn = useCanSignIn();
  return (
    <PublicPage title="Sobre o PremiaClub" intro="Uma plataforma de prêmios e fidelidade para empresas recompensarem quem já é cliente, com regras claras e apurações que qualquer pessoa pode conferir.">
      <section className="page-section">
        <div className="wrap about-grid">
          <div className="grid gap-6">
            <p className="about-slogan">Grandes possibilidades começam com uma oportunidade.</p>
            <p className="body">O PremiaClub reúne campanhas de várias empresas parceiras num só lugar. Quem participa recebe números da sorte por cumprir a regra de cada campanha, como pagar a fatura em dia ou fazer compras identificadas, e acompanha tudo numa carteira só.</p>
            <p className="body">Para as empresas, é uma forma de incentivar pontualidade e fidelidade sem montar a estrutura de sorteio do zero: a campanha é criada no painel, os números são emitidos automaticamente e a apuração fica registrada.</p>
            {s && (
              <dl className="hero-facts" style={{ marginTop: "1rem" }}>
                <div><dt>Campanhas abertas ou agendadas</dt><dd className="tabular">{num(s.openCampaigns)}</dd></div>
                <div><dt>Sorteios realizados</dt><dd className="tabular">{num(s.drawnCampaigns)}</dd></div>
                <div><dt>Empresas parceiras</dt><dd className="tabular">{num(s.partners)}</dd></div>
              </dl>
            )}
          </div>
          <div>
            <h2 className="h2">O que não muda</h2>
            <ul className="about-principles mt-8" role="list">
              {PRINCIPLES.map(([t, d]) => <li key={t}><h3>{t}</h3><p className="body">{d}</p></li>)}
            </ul>
          </div>
        </div>
      </section>
      <section className="page-section section-alt">
        <div className="wrap grid gap-8">
          <div className="split split-top">
            <div><h2 className="h2">Para participantes</h2><p className="body mt-4">Entre com a conta da empresa parceira para ver seus números, o histórico de cada campanha e os resultados.</p><div className="mt-6 flex flex-wrap gap-3"><Link href="/rifas" className="btn btn-gold">Ver campanhas</Link>{canSignIn && <Link href="/entrar" className="btn btn-ghost">Entrar</Link>}</div></div>
            <div><h2 className="h2">Para empresas</h2><p className="body mt-4">Provedores, varejo e serviços podem criar campanhas com a própria marca, regras próprias e painel isolado das demais empresas.</p><div className="mt-6"><Link href="/#parceiros" className="btn btn-ghost">Conhecer o modelo</Link></div></div>
          </div>
          <SandboxNote><strong>Situação atual:</strong> o PremiaClub está em desenvolvimento, num ambiente privado de demonstração. Nenhuma campanha aqui é oferta ao público, nenhum número é vendido e nenhum pagamento é real. Uma operação de verdade depende de modalidade autorizada e de revisão jurídica.</SandboxNote>
        </div>
      </section>
    </PublicPage>
  );
}
