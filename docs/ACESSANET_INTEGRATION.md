# Integração com a Acessanet

## Estado: só demonstração

Nesta versão **não existe integração real** com a Acessanet:

- nenhum acesso ao SGP;
- nenhuma leitura de dado financeiro real;
- nenhuma mudança na Central do Assinante ou no site oficial.

A "Acessanet (demonstração)" do sandbox é uma empresa fictícia com 8.000 clientes sintéticos gerados pelo Lab.

Os campos e endpoints reais do SGP **não foram consultados nem inventados**. Toda a integração passa por um contrato interno, e só um arquivo traduz o formato do parceiro para ele.

## Peças

| Peça | Arquivo | Papel |
| --- | --- | --- |
| Contrato interno | `packages/shared` → `PaymentEventSchema` | O único formato que o motor entende |
| `AcessanetPartnerAdapter` | `apps/api/src/modules/integrations/acessanet-adapter.ts` | Tradução do formato do parceiro para o contrato. Hoje é a identidade, porque a entrada já é o contrato interno |
| `MockSGPProvider` | `integrations/providers.ts` | Gera faturas e pagamentos sintéticos para o Lab |
| `PartnerPaymentEventProvider` | `integrations/payment-events.ts` | Recepção assinada (HMAC), idempotência, fila e processamento |
| `MockSSOProvider` | `integrations/providers.ts` | Simula o login a partir da Central. Não emite token real |
| `MockNotificationProvider` | `integrations/providers.ts` | Grava avisos só no banco (`delivered_externally = 0`, garantido por CHECK) |
| Prévia da Central | `apps/web/app/central-preview` | Componente com o texto "Sua fatura está em dia. Você recebeu um número da sorte na PremiaClub!" dentro de uma moldura genérica, que não imita a Central real |

## Como seria a integração real (quando autorizada)

Nada abaixo foi feito. É a ordem sugerida:

1. **Autorização do dono** e da Acessanet, por escrito, e documentação oficial do SGP em mãos.
2. **Sentido dos dados.** O SGP (ou um serviço da Acessanet) **empurra** eventos de fatura paga, estornada ou cancelada para o endpoint assinado. A PremiaClub não lê o SGP e nunca escreve nele.
3. **Adaptador.** Mapear os campos oficiais para `PaymentEvent` no `AcessanetPartnerAdapter` e cobrir com testes usando exemplos da documentação. Nenhuma outra parte do motor muda.
4. **Identidade do cliente.** Usar o id de cliente do SGP (`externalCustomerId`) e o vínculo em `partner_customer_links`. O CPF nunca é usado como credencial nem trafega em URL. Se for preciso casar cadastros, usar um hash com chave, nunca o CPF em claro.
5. **Central do Assinante.** SSO assinado de curta duração (por exemplo, um código de uso único trocado servidor a servidor), sem token na URL, e o componente exibido só depois de revisão de segurança.
6. **Pontualidade não é faturamento.** O portal do parceiro mostra pagamento em dia. Antecipar recebimento não equivale a aumento de receita ou de lucro, e a comparação antes/depois não tem grupo de controle.
7. **Regulação.** Sorteio vinculado a pagamento é promoção comercial. Exige a autorização aplicável e a modalidade de apuração adequada (por exemplo, Loteria Federal) antes de valer de verdade. Ver [COMPLIANCE](COMPLIANCE.md).

## Testar a integração no sandbox

- Admin → Integrações: crie uma chave de parceiro para a empresa de demonstração.
- Lab → **Simular um pagamento**: 8 casos (`early` antecipado, `on_due` no dia, `late` atrasado, `partial` parcial, `late_clearing` compensação atrasada, `refund` estorno, `duplicate` reenvio, `renegotiated` renegociado).
- Lab → **Ataques de integração**: assinatura errada, corpo adulterado, replay, horário fora da janela, empresa no corpo, chave revogada.
- Exemplo de assinatura: `signPartnerRequest(segredo, corpo)` em `providers.ts`.
