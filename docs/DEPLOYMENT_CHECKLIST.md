# Checklist antes de qualquer publicação

**Publicação não autorizada.** Este checklist existe para quando houver autorização. Nada aqui deve ser feito antes de o dono escrever exatamente:

> AUTORIZO A PUBLICAÇÃO DO PREMIACLUB EM PRODUÇÃO

A frase sozinha não basta. Cada bloco abaixo precisa estar concluído e com evidência.

## 1. Jurídico e regulatório

- [ ] Autorização da promoção comercial pelo órgão competente, para cada campanha.
- [ ] Modalidade de apuração exigida implementada (por exemplo, Loteria Federal) e testada.
- [ ] Regulamentos, termos e política de privacidade revisados por advogado.
- [ ] Contratos com cada empresa parceira: papel de operador/controlador (LGPD), responsabilidades e entrega de prêmios.
- [ ] Encarregado (DPO), registro de operações e plano de incidentes.

## 2. Integração Acessanet (se fizer parte)

- [ ] Autorização escrita da Acessanet e documentação oficial do SGP.
- [ ] `AcessanetPartnerAdapter` mapeado a partir da documentação, sem campos inventados, com testes.
- [ ] Fluxo só de entrada (SGP → PremiaClub), sem escrita no SGP.
- [ ] SSO da Central assinado, de uso único, sem token em URL, revisado.

## 3. Segurança (bloqueadores conhecidos)

- [ ] Nova revisão de segurança independente sobre o código que vai a produção, e teste de intrusão externo.
- [ ] HTTPS de ponta a ponta; cookie `Secure` e `__Host-`; HSTS.
- [ ] CSP sem `'unsafe-inline'` (nonces) e sem `'unsafe-eval'`.
- [ ] Limite de taxa compartilhado (Redis ou equivalente) e por conta, não só por IP; IP real atrás do proxy, com lista de proxies confiáveis.
- [ ] Remover o reset do Lab e o `@pc_lab_reset` do banco de produção; gatilhos contra DELETE também em `tickets` e `verification_records`.
- [ ] Papel por empresa (resolver A3 de verdade) e aprovação de regras de aderentes (A11).
- [ ] Segredos num cofre, fora de arquivos; rotação; sem segredo TOTP em disco; troca de senha e recuperação de conta.
- [ ] `replay_guard` com expiração; webhook não autenticado não grava no banco.
- [ ] Simulador de perfis desligado em produção, ou auditado e marcado em cada ação.
- [ ] `npm audit` e revisão de dependências; lockfile fixado.
- [ ] Backups cifrados, testados com restauração; banco com TLS e usuários de privilégio mínimo (como hoje).

## 4. Operação

- [ ] Ambiente de produção separado (banco, chaves, domínio). Nada reaproveitado do sandbox.
- [ ] Monitoramento, alertas de segurança e logs centralizados sem dado pessoal.
- [ ] Teste de carga com o volume real esperado; 3D medido em aparelhos com GPU.
- [ ] Plano de rollback.

## 5. Remover do código de produção

- [ ] Sandbox Lab, relógio virtual, checkout fictício e geradores sintéticos.
- [ ] Faixa "Sandbox", ou trocar por ambiente explícito.
- [ ] `cli/dev-login.ts` e `.data/dev-session.json`.
