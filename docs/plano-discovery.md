# Discovery — plano de reestruturação, banco novo e deploy

Status: **plano para aprovação**. Nenhuma migração foi aplicada e nenhum código foi alterado ainda.

## 1. Pendências e dúvidas

Esta tabela é a fonte oficial das decisões em aberto. Cada linha tem uma pergunta, o que depende dela e o status.

| # | Pergunta | Depende de | Status |
|---|---|---|---|
| P1 | Domínio final do app na VPS | deploy | aberto |
| P2 | Nome da imagem no Docker Hub (`DISCOVERY_IMAGE`) | deploy | aberto |
| P3 | Importar lançamentos do banco antigo ou começar do zero | migração de dados | aberto (começar do zero até decidir) |
| P4 | Open Finance fica para depois; importação de extrato (OFX/CSV) vem antes | fase 7 | respondido (seção 10) |
| P5 | Recorrências e compromissos: a qual conta sai o pagamento | fase 2 | respondido (seção 10) |
| P6 | Um login por família ou vários logins com permissões (tabela de membros da família) | multi-tenant | aberto |
| P7 | Textos dos Termos de Uso e da Política de Privacidade | cadastro | minuta pronta, aguarda revisão jurídica |

Decisões já tomadas (não são pendências):
- Cada família cadastra as próprias contas, cartões, categorias e membros. Nada é pré-cadastrado com nomes de terceiros ou de referências.
- A "frente" (Pessoal, Casa, PJ, Reembolsável) é um tipo de lançamento, não uma conta. Nenhuma conta se chama "BrosAI" ou "Sem Segredos Tech": esses nomes vinham do painel de referência.
- Cada conta do usuário tem o próprio `user_id`, e todas as tabelas referenciam `profiles(id)`.

## 2. Diagnóstico do código atual

- Não há `createServerFn` nem server functions no `src/`. O app funciona como SPA que só consome o Supabase pelo navegador. Isso permite um build estático, igual ao `client-hub`, servido por nginx.
- Desacoplamento já feito: configuração do Vite sem pacote de terceiros, login Google pelo Supabase, remoção de `src/integrations/lovable/`, do relatório de erro externo e do `project_id` antigo.
- `src/integrations/supabase/types.ts` é gerado a partir do banco atual. Precisa ser regenerado a partir do Supabase novo.
- Migrações existentes: `drizzle/migrations/0000` (base completa), `0001` (status de pagamento e frequência de renda), `0002` (vazia) e `supabase/schema.sql` (estado mais recente, com `obligation_payments` e `envelope_pct`). Vou consolidar tudo em um único conjunto ordenado, sem reaproveitar o `0002` vazio.

## 3. Banco novo: migrações

Convenção do `client-hub`: nomes com timestamp (`AAAAMMDDHHMMSS_descricao.sql`) e nenhuma migração já aplicada é editada. Toda tabela mantém `user_id` com RLS por usuário, como no `schema.sql` atual.

| Migração | Conteúdo |
|---|---|
| `0001_baseline` | Estrutura atual consolidada a partir do `schema.sql` |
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

Mantém as regras de negócio do `CLAUDE.md` (pagamento por ocorrência, caixa separado de competência) e adiciona:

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

- **Dockerfile** em dois estágios (implementado): build Vite com `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` como build args, e runtime Node 22 executando `.output/server/index.mjs`. O app tem renderização no servidor (Nitro `node-server`), então não usa nginx como o `client-hub`.
- **Endpoint `/health`** (implementado em `src/routes/health.tsx`), usado pelo healthcheck da imagem e da stack.
- **docker-stack.yml** com rótulos do Traefik (`Host`, `websecure`, `letsencryptresolver`, porta 80), rede externa `network_swarm_public`, `placement` com `node.labels.role == app`, limites de CPU e memória e `update_config` com rollback.
- **Portainer:** a stack recebe as variáveis de build pelo ambiente. Nenhuma chave de servidor entra no build.
- **Lições do `client-hub`:** não colocar segredo de servidor em variável `VITE_*`, porque ela vai para o bundle público (o `.env.example` daquele projeto tem um token de API nessa situação). A chave `service_role` nunca entra no front.

## 8. Ordem de execução

| Fase | Entrega | Validação |
|---|---|---|
| 0 | Decisões da seção 1; Supabase novo criado por você | Você confirma as migrações aplicadas |
| 1 | Desacoplamento concluído; Dockerfile, stack e `/health` | App no ar no domínio com login, sem dados |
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


Pendencias:

P1	Domínio final do app na VPS:  'discovery.figtree-ia.com'
P2	Nome da imagem no Docker Hub: 'insightagency/discovery:v0.0.1'
P3	Importar lançamentos do banco antigo ou começar do zero: começar do zero
P4	Open Finance (consulta automática de saldo) fica para depois; importação de extrato (OFX/CSV) vem antes	fase 7	proposto:
Resposta: eu tenho conta Itau e a PJ é no CoraPJ tem como integrar aqui no projeto para fazer conciliação?
P5	Recorrências e compromissos: a qual conta sai o pagamento (conta padrão por recorrência):
Resposta: o usuário escolhe de qual conta saiu o pagamento no momento do lançamento do gasto.
P6	Um login por família ou vários logins com permissões (tabela de membros da família): Vamos permitir que membros da família crie suas contas.
P7	Textos dos Termos de Uso e da Política de Privacidade: Pode deixar que depois atualizo manualmente



## 10. Decisões registradas (respostas às pendências)

| # | Decisão | Consequência no código |
|---|---|---|
| P1 | Domínio: `discovery.figtree-ia.com` | `APP_DOMAIN` no Portainer; Site URL do Supabase (Instructions.md, seção 6) |
| P2 | Imagem: `insightagency/discovery:v0.0.1` | `DISCOVERY_IMAGE` e `IMAGE_TAG` no Portainer |
| P3 | Começar do zero | nenhuma migração de dados do banco antigo |
| P4 | Itaú (pessoal) e CoraPJ (empresa): integração e conciliação | importação de extrato OFX/CSV primeiro; integração direta com Itaú e Cora fica para depois, a confirmar disponibilidade de API de cada banco |
| P5 | O usuário escolhe, em cada gasto, de qual conta saiu o pagamento | sem conta padrão por recorrência; o lançamento tem `account_id` |
| P6 | Membros da família criam as próprias contas | exige vínculo de membros ao mesmo tenant (ver item 11) |
| P7 | Textos legais atualizados manualmente depois | nada a fazer agora |

## 11. Próximas decisões técnicas

- **Membros da família com login (P6): implementado (migração 10).** `user_id` continua sendo o tenant (UID do titular). `current_tenant()` devolve a família do usuário logado ou ele mesmo, e todas as políticas usam esse valor. O titular gera convite por e-mail (válido 7 dias); quem não tem conta vai do link direto ao cadastro e entra na família ao confirmar o e-mail (migração 12); quem já tem conta faz login e aceita em `/convite`, pela função `accept_invitation`. Regras: quem já tem membros não pode entrar em outra família; membro não convida; o titular remove membros a qualquer momento. Ao aceitar, os dados que o convidado tinha na conta própria são apagados em definitivo (decisão do responsável, migração 11); perfil e configurações ficam, e a tela pede confirmação.
- **Parcelas no cartão: implementado.** A fatura soma lançamentos e compromissos ligados ao cartão; o 1º vencimento é o da fatura da primeira parcela.
- **Fatura paga não marca os itens como pagos (em aberto).** Registrar o pagamento desconta da conta, mas compras e parcelas continuam como pendentes nas telas de vencimento. Proposta: item de cartão é considerado pago quando a fatura dele está paga. Muda a regra de status de pagamento, por isso aguarda confirmação.
