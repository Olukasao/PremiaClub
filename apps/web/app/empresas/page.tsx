"use client";
import Link from "next/link";
import { useState } from "react";
import { PublicPage } from "@/components/site/SiteChrome";
import { num } from "@/lib/api";
import { usePublic, type PublicStats } from "@/lib/public";

const HOW = [
  ["Você escolhe o que premiar", "Pagamento em dia, renovação de plano, compra identificada. A regra fica escrita no regulamento e é aplicada pelo servidor."],
  ["Seu sistema avisa o PremiaClub", "Uma chamada assinada a cada pagamento ou compra. O número da sorte sai na hora, sem cadastro novo para o cliente."],
  ["O cliente acompanha tudo", "Carteira com os números, aviso de sorteio, página ao vivo e resultado que qualquer pessoa confere."],
];
const SEGMENTS = [
  ["Provedores de internet", "Menos atraso na mensalidade: o cliente que paga em dia ganha número todo mês."],
  ["Farmácias e varejo", "Compra identificada vira número. Ótimo para fidelizar sem dar desconto."],
  ["Academias e escolas", "Mensalidade em dia e indicação de alunos novos rendem chances extras."],
];

export default function Empresas() {
  const { data } = usePublic<PublicStats>("stats");
  const [sent, setSent] = useState(false);
  return (
    <PublicPage title="Para empresas" intro="Transforme pagamento em dia em motivo para o cliente ficar. Você define a regra, o PremiaClub emite os números e faz o sorteio de um jeito que qualquer pessoa confere.">
      <section className="page-section">
        <div className="wrap grid gap-16">
          {data && (
            <dl className="biz-stats">
              <div><dt>Empresas na plataforma</dt><dd className="tabular">{num(data.partners)}</dd></div>
              <div><dt>Campanhas abertas</dt><dd className="tabular">{num(data.openCampaigns)}</dd></div>
              <div><dt>Sorteios realizados</dt><dd className="tabular">{num(data.drawnCampaigns)}</dd></div>
              <div><dt>Ganhadores</dt><dd className="tabular">{num(data.winners)}</dd></div>
            </dl>
          )}
          <div>
            <h2 className="h2">Como funciona para a sua empresa</h2>
            <ol className="howdraw mt-8">{HOW.map(([t, d], i) => <li key={t}><span className="howdraw-n" aria-hidden="true">{i + 1}</span><div><h3 className="h3">{t}</h3><p className="body mt-2">{d}</p></div></li>)}</ol>
          </div>
          <div>
            <h2 className="h2">Quem já pode usar</h2>
            <ul className="biz-segs mt-8">{SEGMENTS.map(([t, d]) => <li key={t}><h3 className="h3">{t}</h3><p className="body mt-2">{d}</p></li>)}</ul>
          </div>
          <div className="split split-top">
            <div className="grid gap-4 body">
              <h2 className="h2">O que vem junto</h2>
              <ul className="b2b-list">
                <li>Campanhas com a sua marca, cores e prêmios</li>
                <li>Painel só com os seus clientes, isolado das outras empresas</li>
                <li>Integração por API assinada, sem mexer no seu sistema de cobrança</li>
                <li>Sorteio verificável e regulamento com histórico de versões</li>
                <li>Indique um amigo: cliente novo vira número extra para quem indicou</li>
              </ul>
              <p className="small">Antes de qualquer campanha real, a modalidade e o regulamento passam por revisão jurídica e autorização do órgão competente.</p>
            </div>
            <form className="panel panel-pad grid gap-4" onSubmit={(e) => { e.preventDefault(); setSent(true); }} aria-describedby="biz-note">
              <h2 className="h3">Quero conversar</h2>
              <div className="field"><label htmlFor="z-name">Nome da empresa</label><input id="z-name" className="input" required maxLength={120} /></div>
              <div className="field"><label htmlFor="z-seg">Segmento</label><select id="z-seg" className="select"><option>Provedor de internet</option><option>Farmácia ou varejo</option><option>Academia ou escola</option><option>Outro</option></select></div>
              <div className="field"><label htmlFor="z-n">Quantos clientes, mais ou menos?</label><select id="z-n" className="select"><option>Até 1.000</option><option>1.000 a 10.000</option><option>Mais de 10.000</option></select></div>
              <button className="btn btn-gold" type="submit">Enviar (demonstração)</button>
              <p id="biz-note" className="small" aria-live="polite">{sent ? "Recebido em modo demonstração: nada saiu deste computador." : "Modo demonstração: o formulário não envia dados."}</p>
            </form>
          </div>
          <p className="small">Quer ver por dentro? <Link className="underline" href="/transparencia">Veja como o sorteio é feito</Link> ou <Link className="underline" href="/sorteios">os sorteios já realizados</Link>.</p>
        </div>
      </section>
    </PublicPage>
  );
}
