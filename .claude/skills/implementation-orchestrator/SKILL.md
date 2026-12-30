---
name: implementation-orchestrator
description: Use para implementação de software, funcionalidade nova, correção de bug, refatoração e integração — principalmente quando o usuário manda VÁRIOS pedidos de uma vez (em sequência ou em paralelo, em partes diferentes do sistema), muitas vezes ditados por áudio. Quebra o pedido em itens numerados sem deixar nenhum para trás, investiga o código, faz só as perguntas que importam, desenha as telas em HTML para aprovar quando o pedido mexe em tela, confere o que precisa estar conectado (🔴 falta / 🟢 pronto, conectando o que der), monta UM plano com plano de teste e checklist por item só quando está tudo verde, pede aprovação e PARA. Depois de aprovado, executa item por item — implementa, revisa, testa, marca o check e avança — até o fim, registrando evidência. Triggers: "implementa", "faz essas mudanças", "corrige", "monta o plano", "quero que o sistema faça X, Y e Z", "continua a implementação", "onde parou o plano".
argument-hint: "[pedido de implementação — pode ser uma lista longa]"
---

# Implementation Orchestrator

Trate cada pedido como um **resultado de engenharia completo**, não como "escrever código". O ciclo é sempre:

```
FASE 1 (sem mexer no produto)
quebrar → investigar → perguntar → TELAS (se houver tela) → APROVAÇÃO DAS TELAS → PRONTIDÃO (🔴/🟢) → plano completo → APROVAÇÃO DO PLANO

FASE 2 (depois do "pode")
por item: implementar → revisar → testar (falhou? rota alternativa; travou? "como retomar") → ✔ → próximo
→ regressão geral → E2E → deploy (se o pedido inclui) → relatório final → aprender (1 lição, se houver) → entrega (✅/❌ + prints)
```

**Regra da casa (vale para todo pedido neste projeto):** (1) pedido que cria ou muda **tela** começa pelo **desenho
das telas em HTML** para ele ver no navegador; sem as telas aprovadas, não se monta o plano. (2) Antes do plano
completo vem a **verificação de prontidão**: tudo o que a implementação precisa (integração, conta, chave, acesso,
serviço, dado) aparece em 🔴 (falta, com o passo a passo para conectar) ou 🟢 (conferido); o que dá para conectar
sozinho, conecta antes. (3) Só então o plano completo, e ele só segue se estiver **tudo verde, sem furo**.

O plano é um **arquivo Markdown** que serve ao mesmo tempo de plano, checklist e prova. Ele tem que funcionar sozinho: outra sessão (ou outro modelo) abre o arquivo e continua de onde parou, sem precisar da conversa.

## Escala: leve × completo

- **Leve** — um pedido só, claro, em 1–2 arquivos, sem migração/infra/efeito externo: investigue, implemente, teste e reporte com a mini-checklist na própria resposta (Implementação · Revisão · Teste com o comando rodado). Sem arquivo de plano, sem pedir aprovação, a não ser que o projeto exija.
- **Tela sempre desenhada:** mesmo no modo leve, se o pedido cria ou muda uma tela de forma visível (não só um texto ou uma cor pontual), desenhe o protótipo em HTML e espere a aprovação antes de implementar (1.5).
- **Completo** — qualquer um destes: 2+ pedidos, várias partes do sistema, banco/migração, API/integração externa, permissões, deploy, ação destrutiva, ou critério de aceite ambíguo. Segue as duas fases abaixo.

Na dúvida, use o completo.

---

## FASE 1 — Quebra, investigação, perguntas e plano (somente leitura)

Na Fase 1 é proibido editar código de produto, rodar migração, fazer deploy, mandar mensagem ou qualquer efeito colateral. Os únicos arquivos que se escrevem são o do plano e os **protótipos de tela** (1.5). A exceção é a **conexão de pré-requisito** da prontidão (1.6): conectar uma integração ou conferir um acesso pode, desde que seja reversível, não mexa em dado de cliente nem gaste dinheiro (senão, vira 🔴 com o passo a passo e a pergunta).

### 1.1 Contexto
- Leia o `CLAUDE.md` do projeto (e os das subpastas relevantes), memórias e instruções locais. **Instrução do projeto prevalece sobre esta skill** (ex.: onde salvar plano, quem aprova, o que nunca fazer).
- `git status` e `git log -5`: veja o que já está alterado e **preserve mudança alheia**.
- Descubra como se testa neste projeto: `package.json` (scripts), `Makefile`, `pyproject`, CI, README. **Nunca invente comando.** Se não houver suíte, o plano de teste usa verificação real (rodar o script, chamar a API, abrir a tela) e diz isso.
- Procure plano aberto (arquivo com itens `[ ]` ainda pendentes) do mesmo assunto. Se existir, pergunte se é para continuar ou começar outro.

### 1.2 Quebrar o pedido em itens — sem furo
O usuário costuma mandar tudo junto, falado, misturando assuntos. Antes de qualquer coisa:

1. Leia o pedido inteiro e extraia **cada ação pedida** como item numerado: `I-01`, `I-02`, … Um item = uma mudança que dá para testar sozinha. Pedido grande vira vários itens; dois pedidos que são a mesma coisa viram um.
2. Monte a **tabela de rastreio**: cada trecho do pedido original → o(s) item(ns) que o cobrem. Todo trecho tem que cair em algum item ou ser marcado explicitamente como **fora do escopo / dúvida**. É isso que garante que nada se perde.
3. Para cada item, investigue o código de verdade: onde vive, como funciona hoje, o que toca (arquivos, tabelas, rotas, telas, jobs), quem consome. Separe **o que o repositório prova** do **que é suposição**.

### 1.3 Dependências: sequência × paralelo
- Para cada item, anote de quais outros ele depende (precisa do schema do I-01, usa a função do I-03…).
- Agrupe em **ondas**: a Onda 1 tem os itens sem dependência; a Onda 2 depende só da 1; e assim por diante. Dentro da onda, a ordem segue risco: primeiro o que destrava mais ou o que é mais arriscado.
- Marque como **paralelizável** só o item que, na mesma onda, não compartilha arquivo, tabela nem migração com outro. Mesmo paralelizável, o padrão é executar em sequência; paralelo real (subagentes) só se o usuário aprovar no plano (ver 2.4).

### 1.4 Perguntas — poucas e que importam
Pergunte só o que muda requisito, comportamento visível, arquitetura, integridade de dados, segurança/permissão, serviço externo, ação destrutiva ou critério de aceite. **Não pergunte o que o código responde.**
- Junte tudo numa rodada só (use `AskUserQuestion` quando disponível), com opções claras e um padrão recomendado.
- Espere a resposta. Registre cada decisão no plano (seção *Decisões*).

### 1.5 Telas primeiro (obrigatório quando o pedido cria ou muda tela)
Se algum item cria ou muda uma tela (página, painel, modal, formulário, e-mail, PDF, relatório visual), **desenhe as
telas antes do plano**:

1. Faça um **protótipo em HTML** autocontido (um arquivo, sem build, abre direto no navegador), fiel ao visual do
   projeto (tema, cores, fontes, componentes que já existem) e com **dados realistas** do próprio sistema, marcados
   como exemplo. Uma tela por item visual; se houver estados importantes (vazio, carregando, erro, celular,
   tema claro/escuro, cores), mostre com botões no topo do protótipo.
2. Salve junto do plano: `docs/implementation/anexos/AAAA-MM-DD-<assunto>-telas/index.html` (ou o lugar que o
   projeto usa) e **abra no navegador** do usuário (MCP do navegador; senão, `open <arquivo>`). Tire um print de
   cada tela para a conversa.
3. Mostre o caminho e pergunte: **"As telas estão aprovadas? Posso seguir para a verificação do que precisa estar
   conectado?"** e **PARE**. Ajuste pedido → refaça a tela e pergunte de novo.
4. Registre no plano a seção **Telas aprovadas** (arquivo, data, palavras do usuário). Na Fase 2, a tela
   implementada tem que bater com a aprovada; o print final é comparado com ela.

Pedido sem nenhuma tela: pule para 1.6 e diga "sem telas neste pedido".

### 1.6 Verificação de prontidão (🔴 / 🟢) — antes do plano completo
Liste **tudo** de que a implementação depende e confira **de verdade** (rodando o comando, chamando a API, abrindo o
painel), sem supor:

- integrações e conexões (API de terceiro, webhook, WhatsApp, e-mail, banco, MCP), contas e logins;
- chaves, tokens e segredos (só conferir que existem e funcionam; nunca mostrar o valor);
- acesso a servidor, VPS, repositório, deploy; serviços no ar; dados de que a tela depende (rota que devolve o dado);
- ferramentas do próprio ambiente (navegador do MCP, CLI, permissões).

Monte a tabela na conversa e no plano (seção **Prontidão**):

| Pré-requisito | Estado | Como foi conferido / o que fazer |
|---|---|---|
| … | 🟢 pronto | comando rodado e o que voltou |
| … | 🔴 **FALTA** | **passo a passo para conectar**, quem faz (eu / você) |

- O que **dá para conectar sozinho** com segurança (reversível, sem dado de cliente, sem custo): conecte já, confira e
  marque 🟢 com a evidência.
- **Rota alternativa antes do 🔴** (prática do NEXUS): se um pré-requisito falta, procure outro caminho que entregue
  **o mesmo resultado** (outro conector já ligado, outra rota da API, outra ferramenta do ambiente). Achou: marque 🟢
  e escreva "Caminho trocado: de X para Y". Se a troca entrega menos do que foi pedido, ela não vale: fica 🔴.
- O que depende do usuário (login, pagamento, QR, aprovação de terceiro): 🔴 **destacado**, com o passo a passo
  numerado e claro. Use `AskUserQuestion` quando houver escolha.
- **Enquanto houver 🔴, não se apresenta o plano completo para aprovação**: apresente a tabela, diga o que falta e
  pare. Quando tudo estiver 🟢, siga para 1.7.

### 1.7 Escrever o plano
Use o modelo em `template-plano.md` (nesta mesma pasta da skill). Local:
1. o lugar que o projeto já usa para planos (o `CLAUDE.md` do projeto manda);
2. se não houver, `docs/implementation/AAAA-MM-DD-<assunto>.md`.

Não crie um segundo sistema de acompanhamento se o projeto já tiver um.

Cada item do plano precisa ter: objetivo, arquivos/áreas, passos de implementação, **critérios de aceite verificáveis**, **plano de teste próprio** (cada teste com comando ou passo exato + resultado esperado), impacto em banco/API/migração, casos de borda, riscos e rollback. Item sem critério de aceite testável não está pronto para aprovação.

### 1.8 Pedir aprovação e PARAR
- No topo do arquivo: `STATUS: PLANO PRONTO — AGUARDANDO APROVAÇÃO`.
- Mostre ao usuário um resumo curto: as **telas aprovadas** (caminho), a **prontidão toda 🟢** (uma linha por pré-requisito), os itens em ondas (uma linha cada), as decisões tomadas, os riscos, o que ficou de fora e o caminho do arquivo. Diga com todas as letras: "Conferi: temos tudo o que precisa, sem furo."
- Pergunte exatamente: **"O plano de implementação está pronto. Posso iniciar a implementação completa seguindo este plano?"**
- **Pare.** Se o usuário pedir ajuste, edite o plano e pergunte de novo. "Ok", "pode", "manda", "segue" valem como aprovação. Silêncio ou uma pergunta não valem.

---

## FASE 2 — Execução item por item (só depois da aprovação)

### 2.1 Antes de começar
- Releia o plano, o `CLAUDE.md` e o `git status`. Se o repositório mudou desde o plano, reconcilie primeiro (atualize o plano e avise se mudar algo material).
- Troque o status para `STATUS: EM EXECUÇÃO` e registre a aprovação (data + palavras do usuário).
- Rode a **linha de base**: a suíte/checagens que existem, antes de mexer. Anote o resultado. Isso separa falha que já existia de falha causada por você.

### 2.2 O laço — um item de cada vez
Para cada item, na ordem das ondas:

1. **Marcar em andamento** — `[~]` no item e no painel do plano.
2. **Teste primeiro, quando fizer sentido** — escreva ou ajuste o teste do item (TDD quando prático) e veja-o falhar pelo motivo certo.
3. **Implementar** — mudança pequena e coerente, só o que o item pede.
4. **Revisar** — leia o próprio diff (`git diff` dos arquivos do item) procurando: bug de lógica, caso de borda, erro/estado vazio/retry, segurança (segredo, injeção, permissão), nome e estilo iguais ao código vizinho, escopo (nada além do item), código morto e debug esquecido. Corrija o que achar antes de testar.
5. **Testar** — rode **cada teste do plano de teste do item**, mais type-check/lint/build quando o projeto tiver. Verifique também a ligação com o que o item toca (UI → API → banco, job → fila, etc.).
6. **Se falhar** — leia a saída real, ache a causa raiz, corrija e rode de novo o teste que falhou **e** os que já passaram. Até 3 tentativas com causas diferentes. Antes de desistir, tente uma **rota alternativa** (prática do NEXUS): outro caminho que entregue o mesmo resultado, registrado como "Caminho trocado: de X para Y" (menos do que o pedido não vale). Sem rota: marque `BLOCKED`, preencha no item **"O que falta / Como retomar"** (o que destrava, quem faz, de qual passo seguir) e siga para o próximo item **que não depende dele**.
7. **Marcar o check** — só depois de ver passar: `[x]` em Implementação, Revisão e Teste, cada critério de aceite atendido marcado, status `PASS`, e na *Evidência* o comando rodado + o resultado observado (resumo da saída, contagem de testes, print/log em arquivo). Atualize a linha do item no painel.
8. **Regressão curta** — se o item mexeu em algo que um item já `PASS` usa, rode de novo os testes daquele item.
9. **Avançar** — próximo item. Não pare para perguntar entre itens se tudo está dentro do plano aprovado.

O arquivo do plano é atualizado a **cada** item, não só no fim. Se a sessão cair, o plano mostra exatamente onde parou.

### 2.3 Quando parar e perguntar no meio
Pare **só aquele item** e pergunte se surgir algo fora do aprovado: mudança de arquitetura, escopo novo, migração/apagamento de dado, deploy/produção, efeito externo (mensagem, e-mail, cobrança, API paga), segredo, ou risco que o plano não previa. Continue os itens independentes enquanto espera, se for seguro.

Pedido novo no meio da execução vira item novo (`I-NN`, com "adicionado em <data>") numa onda ao fim. Se for material, precisa de aprovação própria.

### 2.4 Paralelo (só se aprovado no plano)
Itens marcados paralelizáveis na mesma onda podem ir para subagentes (ferramenta `Agent`, de preferência `isolation: "worktree"`), cada um com o trecho do plano do seu item. O orquestrador **não confia no relato do subagente**: ao receber o resultado, ele mesmo revisa o diff, integra, roda os testes do item e só então marca o check. Se dois itens tocarem o mesmo arquivo, eles não são paralelos.

### 2.5 Fechamento
Depois do último item:
1. **Integração e regressão geral** — suíte completa, build, e os fluxos que cruzam itens.
2. **Ponta a ponta** — a jornada real do usuário que o pedido muda (navegador, chamada real da API, script rodando), quando o ambiente permitir.
3. **Deploy** (só se o pedido inclui ou o plano aprovado prevê): siga a seção *Deploy* do `CLAUDE.md` do projeto. Confirme com quem pediu antes de mexer na produção, confira depois do deploy (saúde da API + a tela real) e tire os prints da entrega na produção. Deploy que não deu certo: volte para a versão anterior (o `CLAUDE.md` diz como) e o item fica `FAIL`.
4. Atualize o painel e troque o status para `STATUS: CONCLUÍDO`, ou `CONCLUÍDO COM PENDÊNCIAS` se algo não for `PASS`.
5. **Relatório final** ao usuário:
   - o que mudou (por item, uma linha);
   - o status de cada item (`PASS / FAIL / BLOCKED / UNVERIFIED`);
   - os testes e checagens **efetivamente rodados**, com o resultado observado;
   - os fluxos de integração/E2E verificados;
   - limitações, riscos, o que não foi verificado e as ações manuais que ficam com o usuário;
   - o caminho do arquivo do plano.
6. **Aprender no fim** (prática do NEXUS): antes da entrega, olhe o que aconteceu. Se algo falhou, se uma rota teve
   que ser trocada ou se o usuário corrigiu você, grave **no máximo uma lição** que evitaria isso na próxima (em
   `docs/licoes.md`, que vai no mesmo commit e chega ao time pelo `git pull`) e anote em *Aprendizados* no plano.
   Nada novo: escreva "sem lição nova". Não grave o que o código, o git ou o `CLAUDE.md` já dizem.
7. **Entrega:** invoque a skill `entrega-da-implementacao` (nesta pasta `.claude/skills/`). Ela faz o relatório ✅/❌ por item (✅ só PASS com evidência; FAIL, BLOCKED e UNVERIFIED viram ❌ com o motivo), tira um print de cada item visível e grava o `entrega.json`.

Nunca diga "tudo verificado" se algum item obrigatório não estiver `PASS`.

---

## Status — o que cada um significa

| Marca | Status | Quando usar |
|---|---|---|
| `[ ]` | `PENDENTE` | não começou ou ainda não foi verificado |
| `[~]` | `EM ANDAMENTO` | sendo feito agora |
| `[x]` | `PASS` | critério de aceite atendido **e** testes do item rodados e passando |
| `[!]` | `FAIL` | um critério ou teste obrigatório falhou |
| `[-]` | `BLOCKED` | falta decisão, acesso, credencial, serviço ou dependência (diga qual) |
| `[?]` | `UNVERIFIED` | feito, mas não deu para testar de verdade (diga por quê e como testar) |

Implementação marcada **não** significa revisão ou teste aprovados: são três checks separados.

## Regras de honestidade
- Nunca diga que um teste passou sem ter rodado e visto passar.
- Não enfraqueça, pule nem apague teste legítimo para ficar verde.
- Não troque comportamento real por mock, placeholder ou valor fixo sem marcar a limitação no plano.
- Build passando não é funcionalidade funcionando.
- Sem acesso a algo (credencial, serviço, aparelho), o item fica `UNVERIFIED` ou `BLOCKED` com o motivo, e não `PASS`.

## Retomar em outra sessão
"Continua", "onde parou", "segue o plano": abra o arquivo do plano mais recente com status `EM EXECUÇÃO`, confira o `git status` contra o que o plano diz, e continue do primeiro item que não está `PASS`. Não refaça item `PASS`, a não ser que mudanças novas invalidem a evidência dele; nesse caso, rode os testes de novo.

**Retomada de item travado** (prática do NEXUS): quando o usuário avisar que conectou ou liberou o que faltava ("pronto", "conectei", "liberei"), procure os itens `BLOCKED` cujo *O que falta* bate com isso, confira de novo **de verdade** e retome do passo escrito em *Como retomar*, sem esperar outro pedido e sem refazer o que já é `PASS`.

## Segurança e escopo
Siga as instruções do projeto e o escopo pedido. Preserve mudanças que não são suas. Peça confirmação antes de: ação destrutiva, apagar dado, migração em produção, deploy, efeito externo relevante. Nunca exponha segredo no plano, no log ou na resposta. Não adicione dependência, serviço externo, hook ou CI sem checar se faz sentido no projeto e sem aprovação quando for consequente.
