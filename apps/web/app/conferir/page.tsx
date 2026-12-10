"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { CheckForm } from "@/components/site/Extras";
import { PublicPage } from "@/components/site/SiteChrome";

export default function Conferir() {
  const [initial, setInitial] = useState<string | null>(null);
  useEffect(() => { setInitial(new URLSearchParams(location.search).get("codigo") ?? ""); }, []);
  return (
    <PublicPage title="Confira seu número" intro="Qualquer pessoa pode conferir um bilhete pelo código de verificação: se ele é válido, de qual campanha é e se foi sorteado.">
      <section className="page-section">
        <div className="wrap split split-top">
          <div className="panel panel-pad">{initial !== null && <CheckForm initial={initial} />}</div>
          <div className="grid gap-5 body">
            <h2 className="h3">Onde fica o código</h2>
            <p>Cada número da sorte vem com um código de 12 letras e números, como <span className="font-mono">K7Q2-M9XA-3BHD</span>. Ele aparece na sua carteira, embaixo do número.</p>
            <p>O código prova que o bilhete existe sem mostrar quem é o dono. Por isso a consulta não pede login, CPF nem telefone, e a resposta nunca traz dados pessoais.</p>
            <p className="small">Não tem o código? Entre na <Link className="underline" href="/carteira">sua carteira</Link> para ver todos os seus números.</p>
          </div>
        </div>
      </section>
    </PublicPage>
  );
}
