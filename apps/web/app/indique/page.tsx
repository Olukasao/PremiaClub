import Link from "next/link";
import { PublicPage } from "@/components/site/SiteChrome";

const STEPS = [
  ["Pegue o seu código", "Ele fica na sua carteira, na aba Indique um amigo. É um código curto, de 8 letras e números."],
  ["Passe para um amigo", "Seu amigo informa o código quando contratar a empresa parceira (por exemplo, ao assinar a internet da Acessanet)."],
  ["Ganhe um número extra", "Quando a empresa confirma o contrato novo, você recebe 1 número da sorte na campanha aberta. Até 5 indicações premiadas por campanha."],
];

export default function Indique() {
  return (
    <PublicPage title="Indique um amigo" intro="Cada amigo que vira cliente vale um número da sorte a mais para você.">
      <section className="page-section">
        <div className="wrap grid gap-14">
          <ol className="howdraw">{STEPS.map(([t, d], i) => <li key={t}><span className="howdraw-n" aria-hidden="true">{i + 1}</span><div><h2 className="h3">{t}</h2><p className="body mt-2">{d}</p></div></li>)}</ol>
          <div className="split split-top">
            <div className="grid gap-4 body">
              <h2 className="h3">Regras</h2>
              <ul className="b2b-list">
                <li>Vale só para contrato novo. Um contrato conta uma vez, para quem indicou primeiro.</li>
                <li>Não vale indicar um contrato seu.</li>
                <li>O número extra sai na campanha aberta da empresa onde o amigo virou cliente.</li>
                <li>Até 5 indicações premiadas por campanha.</li>
                <li>Seu amigo não vê seus dados, e você não vê os dele.</li>
              </ul>
            </div>
            <div className="panel panel-pad grid gap-4">
              <h2 className="h3">Já é cliente?</h2>
              <p className="body">Seu código está na carteira.</p>
              <Link href="/carteira?aba=indique" className="btn btn-gold justify-self-start">Ver meu código</Link>
              <p className="small">Ambiente de demonstração: as indicações são confirmadas no painel, porque não há ligação com sistemas reais de cadastro.</p>
            </div>
          </div>
        </div>
      </section>
    </PublicPage>
  );
}
