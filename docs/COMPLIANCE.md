# Conformidade

> Este documento é técnico. Não é parecer jurídico. Antes de qualquer uso real, a operação precisa de advogado e da autorização dos órgãos competentes.

## Sorteios e promoções comerciais

No Brasil, distribuir prêmios por sorteio, vale-brinde ou concurso vinculado a compra ou pagamento é promoção comercial regulada. Ela depende de autorização prévia do órgão competente e de regras sobre modalidade, apuração, prazos, prestação de contas e entrega dos prêmios. O PremiaClub **não tem essa autorização**, e por isso:

- toda campanha e todo bilhete carregam `is_sandbox = 1`, exibem "sem validade comercial" e não há apuração com validade;
- a apuração usa um CSPRNG local, que é adequado para demonstração. Uma apuração real normalmente usa a modalidade exigida pela autorização (por exemplo, extração da Loteria Federal), que **não está implementada** (ver [KNOWN_LIMITATIONS](KNOWN_LIMITATIONS.md));
- o checkout é fictício e diz isso na própria tela. A aba pública **Comprar bilhetes** (`/comprar`, pedida pelo dono em 10/12) usa esse mesmo checkout: só campanhas `SANDBOX_EXPERIMENT`, preço do servidor, `MockPaymentProvider`, e um aviso no topo de que vender números de sorteio exige autorização que o PremiaClub não tem. Na rede do escritório ela só mostra a oferta;
- a página pública **Rifas** usa a palavra a pedido do dono, mas avisa no topo que nenhum número é vendido e que os números vêm da regra da campanha. Antes de qualquer operação real, o nome da seção e a modalidade precisam passar por revisão jurídica: rifa com venda de bilhetes, sem autorização, não é permitida.

### ComplianceGate

Cada campanha tem um checklist de 13 itens (`campaigns.ts`) que o painel mostra na etapa "Validação" do editor e na página da campanha:

- autorização regulatória;
- regulamento publicado e versionado;
- modalidade de apuração;
- prêmios, com valor de referência e entrega;
- política de privacidade e termos;
- canal de atendimento;
- prestação de contas;
- e os demais itens do checklist.

A validação do sandbox libera SCHEDULED/ACTIVE **dentro do sandbox**. `productionAllowed` é sempre `false` no código: não existe caminho para marcar uma campanha como apta à produção.

### O que o produto já faz a favor da conformidade

- **Regulamento versionado** com sha256. O participante vê a versão e o hash.
- **Apuração reproduzível**: snapshot congelado com hash, algoritmo descrito no relatório, bytes aleatórios usados e relatório com o próprio hash.
- **Ninguém escolhe vencedor**: a rota não aceita parâmetro e o banco impede alterar o resultado.
- **Sem padrões enganosos**: nenhum selo oficial falso, nenhuma contagem regressiva ou escassez inventada, nenhuma animação de "quase ganhou", nenhuma estética de cassino.
- **Pontualidade ≠ faturamento**: o portal do parceiro avisa isso, e a comparação antes/depois não tem grupo de controle.

## LGPD

| Princípio | No PremiaClub |
| --- | --- |
| Minimização | O participante aparece por apelido e cidade. O nome e o documento ficam separados (`participant_pii`), cifrados com AES-256-GCM. O documento é mostrado mascarado |
| Finalidade | Dados usados só para elegibilidade, emissão, apuração e aviso |
| Segurança | Ver [SECURITY_REVIEW](SECURITY_REVIEW.md) e [THREAT_MODEL](THREAT_MODEL.md) |
| Direitos do titular | Exportação (`GET /participants/:id/export`) e anonimização (`POST /participants/:id/anonymize`) |
| Logs | A auditoria remove campos sensíveis (senha, token, CPF/documento, e-mail, telefone, assinatura) |
| Consentimento | Tabela `participant_consents` modelada. Não há fluxo real de coleta, porque não há participante real |
| Credencial | O CPF nunca é credencial nem aparece em URL |
| Ganhadores públicos | A página `/ganhadores` e a vitrine mostram só apelido (primeiro nome + inicial) e cidade, vindos do relatório da apuração. Nada de documento, telefone, endereço ou id |

### Antes de tratar dado real

- Base legal definida para cada finalidade, e contrato de operador com cada empresa parceira (que é a controladora dos dados dos próprios clientes).
- Política de privacidade e termos revisados por advogado. Os textos de `/documentos/*` são rascunhos do sandbox.
- Registro das operações de tratamento, encarregado (DPO) nomeado e plano de resposta a incidentes.
- Prazo de retenção e descarte de bilhetes, eventos e auditoria.

## Ganhadores, indicação e textos de prêmio (10/12)

- Depoimento e foto de entrega só existem com autorização registrada (`winner_stories.consent_at` e `consent_note`); sem isso o painel não salva. O site mostra apenas apelido e cidade, como antes.
- "Indique um amigo" dá número extra por contrato novo confirmado. Fora do sandbox, a indicação também precisa estar prevista no regulamento de cada campanha.
- Os prêmios da home e da página Prêmios são exemplos: o texto diz que cada campanha tem os próprios prêmios no regulamento.
