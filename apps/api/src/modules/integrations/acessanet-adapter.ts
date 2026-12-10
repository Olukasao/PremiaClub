import type { PaymentEvent } from "@premiaclub/shared";

/**
 * AcessanetPartnerAdapter — tradução do formato do parceiro → evento interno.
 * NESTA VERSÃO o formato de entrada é o próprio contrato interno (PaymentEventSchema), porque os campos
 * reais do SGP NÃO foram consultados nem inventados. Quando a integração for autorizada, este é o único
 * arquivo que muda: mapear a documentação oficial → PaymentEvent. O motor não conhece o SGP.
 */
export const AcessanetPartnerAdapter = {
  partnerSlug: "acessanet-demo",
  toInternal(e: PaymentEvent): PaymentEvent { return e; },
  /** Texto do componente de preview da Central do Assinante (somente local). */
  centralBannerText: "Sua fatura está em dia. Você recebeu um número da sorte na PremiaClub!",
};
