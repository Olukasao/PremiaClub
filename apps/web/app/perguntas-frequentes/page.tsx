import Link from "next/link";
import { PublicPage } from "@/components/site/SiteChrome";

const GROUPS: { title: string; qs: [string, React.ReactNode][] }[] = [
  { title: "Números da sorte", qs: [
    ["Como recebo um número da sorte?", "Cumprindo a regra da campanha. Na Acessanet, cada fatura paga inteira até o vencimento gera um número, sem você precisar fazer nada."],
    ["Pagar no dia do vencimento conta?", "Sim. Vale o horário de Brasília: um pagamento às 23h30 do dia do vencimento ainda conta."],
    ["E se eu pagar atrasado?", "A fatura paga depois do vencimento não gera número. As próximas faturas pagas em dia voltam a gerar normalmente."],
    ["E se o pagamento for estornado?", "O número daquela fatura é cancelado, desde que a lista do sorteio ainda não tenha sido travada."],
    ["Onde vejo meus números?", <>Na <Link className="underline" href="/carteira">sua carteira</Link>. Cada número tem um código de verificação que qualquer pessoa pode <Link className="underline" href="/conferir">conferir aqui</Link>.</>],
    ["Posso comprar números?", <>Em <Link className="underline" href="/comprar">Comprar bilhetes</Link> existe uma compra de demonstração, com pagamento fictício. Vender números de sorteio de verdade exige autorização do governo, que o PremiaClub ainda não tem.</>],
  ] },
  { title: "Sorteio", qs: [
    ["Alguém pode escolher o ganhador?", <>Não. O sistema não tem nenhum campo para isso. O sorteio usa um gerador criptográfico sobre a lista travada, e cada campanha só pode ser apurada uma vez. <Link className="underline" href="/transparencia">Veja como é feito</Link>.</>],
    ["Posso assistir ao sorteio?", <>Sim. Cada sorteio tem uma página ao vivo, com contagem regressiva, que mostra o resultado assim que a apuração é feita. Os links estão no <Link className="underline" href="/sorteios">calendário de sorteios</Link>.</>],
    ["Quanto mais números, mais chance?", "Sim, na mesma proporção. Com 5 números você tem 5 vezes a chance de quem tem 1. O site mostra a chance de cada sorteio, atualizada com o total de números na disputa."],
  ] },
  { title: "Prêmios", qs: [
    ["Como sei se ganhei?", <>A empresa responsável pela campanha entra em contato. Você também pode <Link className="underline" href="/conferir">conferir seu número</Link> a qualquer momento.</>],
    ["Como recebo o prêmio?", "A entrega é combinada com a empresa responsável, que confirma seus dados antes. O PremiaClub nunca pede pagamento para liberar prêmio."],
    ["Meu nome aparece no site?", "Só o primeiro nome com a inicial do sobrenome e a cidade. Foto e depoimento da entrega aparecem só se você autorizar."],
  ] },
  { title: "Indicação e privacidade", qs: [
    ["Como funciona o Indique um amigo?", <>Você passa o seu código para um amigo. Quando ele vira cliente, você ganha um número extra na campanha aberta. <Link className="underline" href="/indique">Saiba mais</Link>.</>],
    ["Meus dados aparecem para outras empresas?", "Não. Cada empresa vê só os próprios clientes, e esse isolamento é conferido no servidor e em testes automáticos."],
  ] },
];

export default function Faq() {
  return (
    <PublicPage title="Perguntas frequentes" intro="Respostas curtas para as dúvidas mais comuns. Não achou a sua? Fale com a empresa responsável pela campanha.">
      <section className="page-section">
        <div className="wrap grid gap-12">
          {GROUPS.map((g) => (
            <div key={g.title} className="split split-top">
              <h2 className="h3">{g.title}</h2>
              <div className="faq">{g.qs.map(([q, a]) => <details key={q}><summary>{q}</summary><p className="body">{a}</p></details>)}</div>
            </div>
          ))}
          <p className="small">Ambiente de demonstração: campanhas, prêmios e ganhadores são fictícios e não têm validade comercial.</p>
        </div>
      </section>
    </PublicPage>
  );
}
