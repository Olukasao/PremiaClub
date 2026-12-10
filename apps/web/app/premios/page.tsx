"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { StaticTicket } from "@/components/StaticTicket";
import { SHOWCASE } from "@/components/showcase-items";
import { PublicPage } from "@/components/site/SiteChrome";
import { use3d, useModels } from "@/components/useModels";

const PrizeViewer = dynamic(() => import("@/components/three/PrizeScene").then((m) => m.PrizeViewer), { ssr: false, loading: () => <div className="prize-viewer skeleton" /> });

/** Onde cada prêmio aparece hoje (campanhas de demonstração). */
const WHERE: Record<string, { text: string; href: string }> = {
  ticket: { text: "Cada fatura paga em dia vira um bilhete como este.", href: "/conferir" },
  console: { text: "Exemplo de prêmio. Veja nas campanhas abertas o que está valendo agora.", href: "/rifas" },
  phone: { text: "Exemplo de prêmio. Veja nas campanhas abertas o que está valendo agora.", href: "/rifas" },
  mug: { text: "Exemplo de brinde. Veja nas campanhas abertas o que está valendo agora.", href: "/rifas" },
  router: { text: "Exemplo de prêmio. Veja nas campanhas abertas o que está valendo agora.", href: "/rifas" },
  bill: { text: "Exemplo de prêmio. Veja nas campanhas abertas o que está valendo agora.", href: "/rifas" },
};

export default function Premios() {
  const [k, setK] = useState<string>("console");
  const mode = use3d();
  const { models, credits } = useModels();
  const item = SHOWCASE.find((x) => x.key === k) ?? SHOWCASE[0];
  return (
    <PublicPage title="Prêmios" intro="Exemplos do que uma campanha pode sortear. Os prêmios de cada campanha mudam e estão sempre no regulamento dela. Arraste para girar.">
      <section className="page-section">
        <div className="wrap prize-gallery">
          <div className="prize-stage">
            {mode === "3d" ? <PrizeViewer key={item.key} itemKey={item.key} url={models[item.key]} label={item.title} /> : <div className="prize-viewer prize-viewer-static"><StaticTicket number="047.829" size="lg" /></div>}
          </div>
          <div className="prize-side">
            <h2 className="h2">{item.title}</h2>
            <p className="body mt-3">{item.note}</p>
            <p className="small mt-3">{WHERE[item.key]?.text} <Link className="underline" href={WHERE[item.key]?.href ?? "/rifas"}>Ver campanhas</Link></p>
            <div className="prize-pick mt-8" role="group" aria-label="Escolher prêmio">
              {SHOWCASE.map((x) => <button key={x.key} type="button" aria-pressed={x.key === item.key} onClick={() => setK(x.key)}>{x.title}</button>)}
            </div>
            {credits[item.key] && <p className="small mt-6">{credits[item.key]}</p>}
            <p className="small mt-2">Imagens ilustrativas. Nenhum destes prêmios está garantido fora de uma campanha aberta.</p>
          </div>
        </div>
      </section>
    </PublicPage>
  );
}
