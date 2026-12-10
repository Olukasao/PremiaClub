# Guia do sandbox

Passo a passo para usar o PremiaClub nesta máquina. Tudo é local e fictício.

## 1. Subir

```bash
./scripts/setup.sh        # só na primeira vez (idempotente)
npm run admin:create      # só na primeira vez
./scripts/dev.sh start
```

Abra http://127.0.0.1:4600. A faixa amarela "Sandbox privado" aparece em todas as páginas.

## 2. Entrar

O site abre sem login: Início, Rifas, Sorteios, Ganhadores e Sobre. Para o painel, use o botão **Entrar** no topo.

E-mail e senha inicial estão em `.data/admin-initial.txt` (só o seu usuário lê). No primeiro login, leia o QR com um app autenticador e digite o código.

## 3. Gerar dados

Admin → **Sandbox Lab** → **Gerar cenário completo**. O Lab cria:

| Empresa | Clientes sintéticos |
| --- | --- |
| Acessanet (demonstração) | 8.000 |
| Farma Vida (fictícia) | 500 |
| Academia Pulso (fictícia) | 400 |
| PremiaClub Lab (campanha experimental do checkout) | 0 |

Também cria 6 campanhas e 6 meses de faturas, e o worker processa tudo pela fila. Os documentos sintéticos usam o formato `SBX#########`, que nunca é um CPF.

## 4. Simular pagamentos

No Lab:

- **Simular um pagamento**: escolha a empresa e o caso. A resposta mostra a decisão do motor para cada campanha (elegível ou não, e o motivo).
- **Rajada concorrente**: 100 pagamentos, cada um enviado 3× em paralelo. O veredito esperado é "nenhum bilhete duplicado". Acima de 100, o limite de taxa responde 429, e isso é a proteção funcionando.
- **Ataques de integração**: assinatura errada, replay, corpo adulterado e outros, cada um com a resposta esperada.
- **Teste de isolamento**: uma empresa tenta alcançar os dados da outra.
- **Relógio virtual**: avança 1, 7 ou 30 dias para a simulação (vencimentos, expiração de pedidos). Sessões e TOTP continuam no relógio real.

## 5. Ver como outra pessoa

- Admin → **Participantes** → "Ver como" (participante) e depois `/carteira`.
- Admin → **Configurações** → simulador: Partner Admin, Marketing, Financeiro ou Auditor de uma empresa.
- "Sair da simulação" volta ao Super Admin.

Na carteira, a aba **Lab de bilhetes** tem o checkout fictício: revisar, aprovar, recusar, expirar e estornar. Nenhum valor é real.

## 6. Apurar

1. Admin → **Apurações**, ou o botão "Apuração de demonstração" do Lab.
2. Encerre a campanha (CLOSED) → **congele o snapshot** (hash SHA-256) → **apure**.
3. O relatório mostra o algoritmo, os bytes aleatórios usados e os hashes.
4. **PremiaClub Live**: `/live/{id da campanha}`. "Iniciar" revela os números já registrados, do último prêmio para o primeiro. Teclas: espaço (pausar), R (reiniciar), F (tela cheia), T (modo TV). Funciona sem WebGL.

## 7. Portal do parceiro e prévia da Central

- `/parceiro`: pontualidade por mês, antes e depois da campanha (sem grupo de controle), campanhas e eventos de integração. O Super Admin escolhe a empresa no topo.
- `/central-preview`: o componente que poderia, no futuro, aparecer na Central do Assinante. É só uma prévia local.

## 8. Zerar

Lab → **Resetar** (digite `RESETAR SANDBOX`). Apaga empresas, campanhas, participantes, bilhetes, pedidos, apurações e a trilha de auditoria. Zera o relógio virtual e o simulador. Mantém usuários, sessões, o conteúdo do CMS e as configurações. Só roda se todas as empresas forem de sandbox.

## 9. Parar

```bash
./scripts/dev.sh stop
npm run db:stop
```

Pare só por esses scripts ou pelo PID. Nunca use `pkill -f`: esta máquina roda outros serviços.
