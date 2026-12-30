# Horizonte — plano de reestruturação, banco novo e deploy

Status: **plano para aprovação**. Nenhuma migração foi aplicada e nenhum código foi alterado ainda.

## 1. Decisões que preciso de você antes de começar

1. **Nome do domínio** do app na VPS (ex.: `horizonte.seudominio.com.br`).
2. **Imagem no Docker Hub**: namespace e nome (ex.: `seuusuario/horizonte`).
3. **Nome da frente BrosAI**: o documento `explicacao.md` diz "PJ Brow AI", o painel de referência diz "BrosAI". Qual é o correto?
4. **Lovable**: manter o repositório conectado ao Lovable ou desligar a sincronização? Se desligar, a regra do `AGENTS.md` sobre não reescrever histórico deixa de ser necessária, e o código pode ser alterado sem o Lovable sobrescrever.
5. **Dados atuais**: começar do zero no Supabase novo ou importar os lançamentos do Supabase antigo (Lovable Cloud)?
6. **Open Finance** (consulta automática de saldo nos bancos): fica para uma fase posterior, porque exige contrato com um agregador e consentimento de cada banco. Enquanto isso, importação de extrato (OFX ou CSV) cobre a mesma necessidade. Aceita essa ordem?

## 2. Diagnóstico do código atual

- Não há `createServerFn` nem server functions no `src/`. O app funciona como SPA que só consome o Supabase pelo navegador. Isso permite um build estático, igual ao `client-hub`, servido por nginx.
- Pontos acoplados ao Lovable que precisam sair: `@lovable.dev/vite-tanstack-config` (o `vite.config.ts` depende dele e, por padrão, gera o build para Cloudflare), `@lovable.dev/cloud-auth-js` e `src/integrations/lovable/`, `lovable-error-reporting.ts`, e o `project_id` do Lovable no `supabase/config.toml`.
- `src/integrations/supabase/types.ts` é gerado a partir do banco atual. Precisa ser regenerado a partir do Supabase novo.
- Migrações existentes: `drizzle/migrations/0000` (base completa), `0001` (status de pagamento e frequência de renda), `0002` (vazia) e `supabase/schema.sql` (estado mais recente, com `obligation_payments` e `envelope_pct`). Vou consolidar tudo em um único conjunto ordenado, sem reaproveitar o `0002` vazio.

## 3. Banco novo: migrações

Convenção do `client-hub`: nomes com timestamp (`AAAAMMDDHHMMSS_descricao.sql`) e nenhuma migração já aplicada é editada. Toda tabela mantém `user_id` com RLS por usuário, como no `schema.sql` atual.

| Migração | Conteúdo |
|---|---|
| `0001_baseline` | Estrutura atual consolidada a partir do `schema.sql`, sem objetos específicos do Lovable |
| `0002_frentes` | Frentes (contextos): `pessoal`, `casa`, `pj`, `reembolsavel`. Todo lançamento tem `frente_id`, independente da conta ou do cartão de pagamento |
| `0003_contas_saldo` | Contas com tipo (corrente, poupança, carteira), `saldo_inicial` e `data_saldo_inicial`. Saldo calculado pelos lançamentos, não digitado |
| `0004_cartoes_faturas` | Cartões com `closing_day`, `due_day` e limite. Tabela `faturas` por cartão e mês. Compra cai na fatura seguinte conforme o fechamento. Pagamento da fatura sai de uma conta |
| `0005_transferencias` | Movimentos entre contas próprias e pró-labore (PJ → PF). Não contam como receita nem despesa, para não duplicar |
| `0006_envelopes_emprestimo` | Alocação mensal por envelope a partir da renda. Cada despesa registra o envelope de origem. Quando o envelope de destino não tem saldo, cria um empréstimo entre envelopes, com alerta |
| `0007_recorrencias_esperadas` | Recorrências com janela de vencimento e status `encontrado` ou `nao_encontrado`, ligado ao lançamento real (`transacao_id`) |
| `0008_reembolsaveis` | Gasto pago pela PF e reembolsado pela PJ, com status `a_receber` e `recebido`. Fica fora do gasto pessoal |
| `0009_caixa_preta` | Lacunas conhecidas por fonte (cartão sem lançamentos antes de uma data, conta não conectada) e achados da base |
| `0010_missao` | Metas que alimentam a telemetria (valor-alvo, percentual de investimento, distância até o objetivo) |

Seeds: apenas categorias e frentes padrão. Nenhum dado pessoal.

## 4. Regras do motor (`src/lib/finance/engine.ts`)

Mantém as regras atuais do `AGENTS.md` (pagamento por ocorrência, caixa separado de competência) e adiciona:

- **Saldo por conta:** saldo em uma data = saldo inicial + entradas − saídas até essa data, por conta.
- **Cartão:** a compra não sai da conta. Entra na fatura do mês de vencimento conforme o fechamento. A fatura sai da conta no vencimento.
- **Reembolsável:** gasto de PF pago para a PJ gera um crédito a receber e não conta como gasto pessoal.
- **Transferência e pró-labore:** não são receita nem despesa no balanço consolidado. Aparecem como movimento entre frentes.
- **Envelope:** teto = renda do mês × percentual. Gasto acima do envelope de origem vira empréstimo de outro envelope, com alerta de quem perdeu saldo e de quem está usando.
- **Telemetria:** progresso = fração do objetivo já coberta pelo saldo projetado; "distância até Marte" é o que falta.

Testes: os três arquivos atuais em `src/test/` serão reescritos para o novo modelo, com um teste para cada regra acima.

## 5. Dashboard "Missão"

Tela principal com linguagem de missão, usando os termos da referência:

- **Telemetria:** arco Terra → Marte com a posição do progresso, mais Receita, Gasto, Resultado e Média diária.
- **Nível de queima:** barras mensais de gasto e média diária.
- **Onde o combustível queima:** categorias com percentual e envelopes.
- **Maiores impactos no casco:** maiores lançamentos do período, com a frente marcada.
- **Combustível restante:** saldo por conta e limite usado por cartão.
- **Frentes da missão:** seletor por frente, com gasto e resultado de cada uma.
- **Recorrentes esperadas:** encontrado ou não encontrado, com data prevista.
- **Faturas:** próximas faturas por vencimento.
- **Caixa-preta:** lacunas e achados da base.

Visual: tema escuro espacial, com contraste alto nos números, sem animação obrigatória (respeita `prefers-reduced-motion`) e botão para ocultar valores. Os gráficos seguem a skill `dataviz`. Os tokens de cor ficam em `src/styles.css`.

## 6. Simulador de compra

Você informa item, valor, forma de pagamento (conta, cartão, parcelado), data desejada e frente. O sistema mostra:

- a conta ou fatura de onde sai e em que mês;
- o envelope que absorve o gasto e o que sobra;
- o efeito no saldo em 6 meses, 1, 2 e 5 anos;
- um plano: quanto guardar por mês e a partir de quando, para comprar à vista na data-alvo.

Simulações ficam separadas dos dados reais, como já previsto.

## 7. Deploy na Hetzner (mesmo padrão do `client-hub`)

- **Dockerfile** em dois estágios: build Vite com `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` como build args, e nginx servindo `dist/` com fallback de SPA.
- **Endpoint `/health`** em nginx, para o healthcheck da stack. O `deploy.sh` do `client-hub` espera esse endpoint e ele não existe no `nginx.conf` daquele projeto.
- **docker-stack.yml** com rótulos do Traefik (`Host`, `websecure`, `letsencryptresolver`, porta 80), rede externa `network_swarm_public`, `placement` com `node.labels.role == app`, limites de CPU e memória e `update_config` com rollback.
- **Portainer:** a stack recebe as variáveis de build pelo ambiente. Nenhuma chave de servidor entra no build.
- **Lições do `client-hub`:** não colocar segredo de servidor em variável `VITE_*`, porque ela vai para o bundle público (o `.env.example` daquele projeto tem um token de API nessa situação). A chave `service_role` nunca entra no front.

## 8. Ordem de execução

| Fase | Entrega | Validação |
|---|---|---|
| 0 | Decisões da seção 1; Supabase novo criado por você | Você confirma as migrações aplicadas |
| 1 | Desacoplar do Lovable; build estático; Dockerfile, stack e `/health` | App no ar no domínio com login, sem dados |
| 2 | Migrações 0001–0005 e motor de contas, cartões e transferências | Testes do motor passam |
| 3 | Envelopes com empréstimo e alertas (0006) | Teste de estouro de envelope |
| 4 | Recorrências esperadas, reembolsáveis e caixa-preta (0007–0009) | Conciliação manual de amostra |
| 5 | Dashboard Missão | Revisão visual em desktop e celular |
| 6 | Simulador com plano (0010) | Comparação com cálculo manual |
| 7 | Importação de extrato (OFX/CSV) | Importação de um mês real |
| Depois | Open Finance, se você quiser | Contrato com agregador |

Cada fase termina com build, testes e uma revisão no ambiente publicado, e um relatório do que não foi testado.

## 9. O que eu não consigo fazer daqui

- Criar o projeto no Supabase ou aplicar migrações nele: você executa pelo painel SQL ou pelo CLI, e eu forneço os arquivos.
- Acessar o Portainer, a VPS ou o Docker Hub: você faz o push da imagem e cria a stack, eu deixo os arquivos prontos.
