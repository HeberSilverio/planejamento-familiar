# Plano — <assunto>

`STATUS: PLANO PRONTO — AGUARDANDO APROVAÇÃO`
<!-- muda para: EM EXECUÇÃO → CONCLUÍDO | CONCLUÍDO COM PENDÊNCIAS -->

- **Criado em:** AAAA-MM-DD · **Projeto:** <nome/caminho> · **Branch/commit base:** <branch @ hash>
- **Aprovado em:** — <!-- data + palavras do usuário, ex.: "21/10 — 'pode seguir'" -->
- **Última atualização:** AAAA-MM-DD HH:MM — <o que mudou>

## Painel

| Item | Título | Onda | Depende de | Impl. | Revisão | Teste | Status |
|---|---|---|---|---|---|---|---|
| I-01 | … | 1 | — | [ ] | [ ] | [ ] | PENDENTE |
| I-02 | … | 1 | — | [ ] | [ ] | [ ] | PENDENTE |
| I-03 | … | 2 | I-01 | [ ] | [ ] | [ ] | PENDENTE |
| FINAL | Integração + regressão + E2E | — | todos | — | [ ] | [ ] | PENDENTE |

**Execução:** sequencial por onda · paralelo aprovado: não <!-- ou: "sim, I-01 ∥ I-02" -->

## Pedido original → itens (rastreio)

| # | Trecho do pedido (palavras do usuário, resumidas) | Coberto por |
|---|---|---|
| 1 | "…" | I-01 |
| 2 | "…" | I-02, I-03 |
| 3 | "…" | **Fora do escopo** — motivo |

## Telas aprovadas
<!-- obrigatório quando o pedido cria/muda tela (SKILL 1.5); senão escreva "sem telas neste pedido" -->
- **Protótipo:** `docs/implementation/anexos/AAAA-MM-DD-<assunto>-telas/index.html`
- **Aprovado em:** AAAA-MM-DD — "<palavras do usuário>"
- **Ajustes pedidos antes da aprovação:** …

## Prontidão (🔴 falta / 🟢 pronto) — conferido antes do plano
<!-- SKILL 1.6: o plano só vai para aprovação com tudo 🟢 -->

| Pré-requisito | Estado | Como foi conferido / o que fazer |
|---|---|---|
| <integração / chave / acesso / serviço / dado> | 🟢 pronto | <comando rodado → resultado> |
| <…> | 🔴 **FALTA** | <passo a passo numerado; quem faz> |

## Contexto levantado no repositório
- **Stack e onde roda:** …
- **Como se testa aqui:** `<comandos reais descobertos>` (ou: "sem suíte, verificação manual/real conforme cada item")
- **Linha de base (antes de mexer):** <resultado da suíte/checagens> <!-- preenchido no início da Fase 2 -->
- **Fatos comprovados:** …
- **Suposições (não comprovadas):** …
- **Mudanças alheias no working tree a preservar:** …

## Decisões
| # | Pergunta | Decisão | Quem decidiu |
|---|---|---|---|
| D1 | … | … | usuário / padrão recomendado |

## Fora do escopo
- …

---

## Itens

### I-01 — <título>  ·  `PENDENTE`
**Onda:** 1 · **Depende de:** — · **Paralelizável:** sim/não

**Objetivo:** o que muda para quem usa, em uma ou duas frases.

**Hoje:** como funciona agora (com `arquivo:linha`).

**Arquivos/áreas:** `caminho/a.ts`, `caminho/b.sql`, tabela `x`, rota `/y`, tela Z.

**Passos de implementação:**
1. …
2. …

**Banco / API / migração:** nenhum | descrever (reversível? afeta dado existente?)

**Casos de borda e falhas:** vazio, erro de rede, duplicado, permissão negada, …

**Riscos e rollback:** … / como desfazer.

**Critérios de aceite:**
- [ ] CA1 — <verificável: "dado X, quando Y, então Z">
- [ ] CA2 — …

**Plano de teste:**
- [ ] T1 (unitário) — `<comando>` → esperado: …
- [ ] T2 (integração) — `<comando ou passo>` → esperado: …
- [ ] T3 (manual/E2E) — <passos exatos> → esperado: …
- [ ] Regressão — `<comando>` → esperado: sem falha nova em relação à linha de base

**Checklist de execução:**
- [ ] Implementação
- [ ] Revisão do diff (lógica, bordas, segurança, estilo, escopo)
- [ ] Testes do item rodados e passando

**O que falta / Como retomar:** <!-- só se BLOCKED: o que destrava, quem faz, de qual passo seguir; "Caminho trocado: de X para Y" se houve rota alternativa -->
- …

**Evidência:**
<!-- comando rodado → resultado observado; caminho de print/log; hash do commit, se houver -->
- …

---

### I-02 — <título>  ·  `PENDENTE`
<!-- mesma estrutura -->

---

## FINAL — Integração, regressão e ponta a ponta
- [ ] Suíte completa / build — `<comando>` → resultado: …
- [ ] Fluxos que cruzam itens — <quais> → resultado: …
- [ ] Jornada E2E — <passos> → resultado: …

## Pendências e riscos em aberto
- …

## Aprendizados
<!-- preenchido no fim: no máximo 1 lição (só se algo falhou, a rota mudou ou o usuário corrigiu) e onde foi gravada; ou "sem lição nova" -->
- …

## Relatório final
<!-- preenchido no fim: o que mudou por item, status, testes rodados e resultados, o que ficou UNVERIFIED/BLOCKED e por quê, ações manuais do usuário -->
