"use client";
import { useState } from "react";
import { StaticTicket } from "@/components/StaticTicket";

/**
 * Prévia LOCAL de um componente que poderia, no futuro, aparecer na Central do Assinante da Acessanet.
 * Não é a Central real, não fala com o SGP e não está publicado em lugar nenhum.
 * A moldura em volta é genérica de propósito: não imita a marca nem o layout da Acessanet.
 */
export default function CentralPreview() {
  const [variant, setVariant] = useState<"ok" | "late" | "none">("ok");
  return (
    <main className="wrap grid grid-cols-1 gap-8 py-12">
      <div className="max-w-2xl"><h1 className="h2">Prévia do componente para a Central do Assinante</h1>
        <p className="body mt-3">Só um protótipo local. A moldura cinza representa uma área do cliente qualquer; não é a Central real e nada aqui é integrado.</p></div>
      <div className="pill-tabs" role="tablist" aria-label="Situação do cliente">{([["ok", "Fatura em dia"], ["late", "Fatura em atraso"], ["none", "Sem campanha ativa"]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={variant === k} aria-pressed={variant === k} onClick={() => setVariant(k)}>{l}</button>)}</div>
      <div className="central-frame">
        <div className="central-bar"><span /><span /><span /><em>Área do cliente (moldura genérica)</em></div>
        <div className="central-body">
          <div className="central-side" aria-hidden="true">{["Início", "Faturas", "Contrato", "Suporte"].map((x) => <div key={x}>{x}</div>)}</div>
          <div className="grid content-start gap-4">
            <div className="central-placeholder" aria-hidden="true" />
            {variant === "ok" && <aside className="pc-widget" aria-label="PremiaClub">
              <div className="pc-widget-ticket"><div><StaticTicket number="482.917" size="md" /></div></div>
              <div><p className="pc-widget-title">Sua fatura está em dia. Você recebeu um número da sorte na PremiaClub!</p>
                <p className="small mt-2">Campanha Conexão Premiada · apuração em 31/01/2027. Ver regulamento e todos os seus números na PremiaClub.</p>
                <button className="btn btn-gold btn-sm mt-4" type="button" onClick={() => alert("Prévia local: no futuro, abriria a PremiaClub com login próprio (SSO). Nenhum token vai na URL.")}>Ver meus números</button></div>
            </aside>}
            {variant === "late" && <aside className="pc-widget" aria-label="PremiaClub"><div><p className="pc-widget-title">Pague até o vencimento e ganhe números da sorte.</p><p className="small mt-2">Faturas pagas em dia geram números na campanha ativa. Esta fatura não gera número.</p></div></aside>}
            {variant === "none" && <p className="small">Sem campanha ativa: o componente não aparece.</p>}
            <div className="central-placeholder" style={{ height: 120 }} aria-hidden="true" />
          </div>
        </div>
      </div>
      <p className="small max-w-2xl">Para ir para a Central real seria preciso autorização separada, revisão de segurança, SSO assinado (sem CPF como senha e sem token em URL) e adequação regulatória.</p>
    </main>
  );
}
