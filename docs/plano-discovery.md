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
| `0006_envelopes_emprestimo` | Alocação mensal por envelope a partir da renda. Implementado (migração 14): a categoria da despesa é o envelope; quando estoura, o usuário escolhe de qual envelope pegar, o empréstimo fica registrado no mês e gera alerta |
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
| 7 | Importação de extrato (PDF, OFX e CSV): implementada, falta testar com o PDF real do Itaú | Importação de um mês real |
| Pedido | Importação da fatura do cartão, criando o cartão e as parcelas; envelopes no guia: implementado, falta testar com a fatura real | Fatura real confere com o total |
| Backlog | Lançamento por WhatsApp, em texto e áudio (seção 12) | Áudio real de um gasto vira lançamento correto |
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
- **Status dos itens de cartão: implementado.** Compras, parcelas e assinaturas no cartão vencem com a fatura e ficam pagas quando ela é paga. O caixa sai no mês do vencimento ou do pagamento.

## 12. Lançar gastos pelo WhatsApp (backlog)

**Situação:** em backlog por decisão do responsável em 30/12/2026. As decisões W1 a W5 ficam em aberto até a retomada.

**Objetivo:** no mercado, mandar um áudio ou texto ("gastei 87 e 90 na feira, no débito do Itaú") e o gasto aparecer certo no Discovery.

### Como a pessoa usa

1. Em Mais → Configurações, toca em "Conectar WhatsApp" e envia o código que aparece para o número do Discovery. Só depois disso o número é aceito.
2. Manda áudio ou texto. O Discovery responde: "Feira, R$ 87,90, Supermercado, Itaú, hoje. Lançado. Responda *desfazer* se errei."
3. Se faltar o valor, ou a conta for ambígua, ele pergunta só isso antes de gravar.
4. Também entende "desfazer", "foi no cartão", "era 78" e "quanto ainda posso gastar no mercado?".

### Caminho da mensagem

| Etapa | O que faz |
|---|---|
| Receber | `POST /api/whatsapp` no servidor do Discovery. Confere a assinatura `X-Hub-Signature-256` e responde na hora; o resto roda em seguida |
| Identificar | encontra a pessoa e a família pelo contato conectado. Contato desconhecido recebe só a instrução de conexão |
| Transcrever | baixa o áudio, transcreve em português e apaga o arquivo |
| Entender | um modelo de linguagem devolve dados estruturados: valor, descrição, data, parcelas, conta ou cartão e categoria, escolhidos entre os cadastrados na família |
| Conferir | regras do app, sem modelo: valor maior que zero, conta e categoria da própria família, data válida. Dúvida vira pergunta |
| Gravar | mesma regra do lançamento rápido: conta sai paga; cartão entra na fatura; parcelado vira compromisso |
| Responder | confirma o que gravou e quanto resta no envelope |

### Banco (migração futura)

- `whatsapp_links`: contato conectado, pessoa, família, data e código de confirmação com validade curta.
- `whatsapp_messages`: identificador único da mensagem (a mesma entregue duas vezes não duplica o gasto), texto, resultado e o lançamento criado (permite desfazer).
- As duas com `user_id`, RLS e políticas, como as demais.
- O contato deve ser guardado pelo identificador de usuário da Meta além do telefone: quem usa nome de usuário pode chegar sem número.

### Segurança e privacidade

- Token da Meta, segredo do app e chaves de transcrição e do modelo só no servidor, nunca em `VITE_*`.
- O servidor passa a gravar em nome da pessoa. Proposta: função no banco que recebe a família já identificada e só insere lançamento, em vez de liberar acesso geral.
- O modelo recebe apenas a frase e os nomes de contas e categorias. Não recebe saldos nem CPF.
- Áudio e texto passam por fornecedores externos: a Política de Privacidade precisa dizer isso, e a conexão pede consentimento.

### Custos e regras da Meta (documentação consultada em 30/12/2026)

- O app só responde a quem escreveu nas últimas 24 horas. Avisar antes de a pessoa escrever exige modelo de mensagem aprovado.
- Desde 01/10/2026 a Meta cobra por resposta entregue, inclusive nessas conversas, e exige forma de pagamento cadastrada. Conferir a tabela do Brasil antes de fechar o preço do plano. Fonte: <https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing>
- Assistentes de IA de uso geral têm regras e preços próprios. O Discovery é um serviço financeiro que usa IA para lançar gastos; confirmar o enquadramento com a Meta antes de vender. Fonte: <https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/ai-providers>
- Transcrição e modelo são cobrados à parte pelos fornecedores.

### Decisões que faltam

| # | Decisão | Proposta |
|---|---|---|
| W1 | API oficial da Meta ou serviço não oficial | oficial: o não oficial arrisca bloqueio do número, ruim para um produto vendido |
| W2 | Número do Discovery | um número novo, só para isso |
| W3 | Gravar direto ou confirmar antes | gravar direto quando estiver claro, com *desfazer*; perguntar quando faltar algo |
| W4 | Fornecedor de transcrição e modelo | comparar com 30 áudios reais em português, com ruído de mercado |
| W5 | Membros da família também usam | sim, cada um conecta o próprio número |

### Ordem

1. App publicado no domínio (a Meta precisa de endereço público com HTTPS).
2. Conexão do número e gasto por **texto**.
3. **Áudio**.
4. Correções, desfazer e perguntas sobre envelopes.

Pronto quando: um conjunto de frases e áudios de teste for lançado com valor, conta e categoria certos; mensagem repetida não duplicar; número não conectado não gravar nada; e uma família nunca alcançar dados de outra.
