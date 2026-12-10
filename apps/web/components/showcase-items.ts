/** Itens da vitrine 3D do topo. Prêmios ilustrativos do ambiente de demonstração (sem logotipos de terceiros). */
export const SHOWCASE = [
  { key: "ticket", title: "Bilhete PremiaClub", note: "Cada mensalidade em dia vira um número da sorte." },
  { key: "console", title: "PlayStation 5", note: "Console de nova geração, com controle." },
  { key: "phone", title: "iPhone 18 Pro Max", note: "Celular topo de linha, cor vinho." },
  { key: "mug", title: "Caneca Acessanet", note: "Brinde exclusivo para quem participa." },
  { key: "router", title: "Internet 800 Mega", note: "Upgrade do seu plano de fibra." },
  { key: "bill", title: "Mensalidade paga", note: "Um mês de internet por conta do prêmio." },
] as const;

export type ShowcaseKey = (typeof SHOWCASE)[number]["key"];

/** Tempo de cada item na tela e da transição (ms). */
export const SHOWCASE_HOLD = 5200;
export const SHOWCASE_TRANSITION = 1900;
