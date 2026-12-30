---
name: entrega-da-implementacao
description: Fecha TODA implementação deste projeto com a entrega — relatório com ✅ (feito e testado) e ❌ (não feito / não deu / não testado) por item, um PRINT da tela real de cada item visível, com título e descrição, e o manifesto entrega.json na pasta da entrega. Use SEMPRE no fim de uma implementação (depois da implementation-orchestrator ou de uma correção leve que mudou algo visível) e quando pedirem "gera os prints do que você fez", "faz a entrega", "manda o resumo com as imagens".
---

# Entrega da implementação

Toda implementação termina mostrando, com prova, o que ficou pronto e o que não ficou. Quem recebe tem que entender
sem ler código.

## Quando
No FIM de toda implementação, inclusive correção leve com efeito visível. Se não houve nada visível (só banco,
script, infra, documentação), faça o relatório ✅/❌ e pule os prints.

## Os 3 passos

### 1. Relatório ✅ / ❌ (na resposta, sempre)
Uma linha por item do plano (ou por pedido, no processo leve):
- `✅ <item> — <o que mudou, em 1 linha> · <evidência curta: teste rodado / print>`
- `❌ <item> — <por que não: BLOCKED / FAIL / não testado de verdade + o que falta>`
- `👉 <ação que fica com alguém>` (opcional)

Regra de honestidade da `implementation-orchestrator`: ✅ só para o que foi implementado E testado de verdade.
UNVERIFIED, BLOCKED e FAIL viram ❌, com o motivo. Nunca ✅ por "compilou".

### 2. Prints de cada item ✅ visível
- Tire da tela REAL e diga qual: a produção depois do deploy, ou o ambiente local (`npm run dev` → http://localhost:8080)
  se ainda não subiu.
- Use o MCP de navegador que estiver disponível na máquina, numa aba nova (não reaproveite abas de quem está usando).
  Sem MCP de navegador, use um navegador sem janela (Playwright/Chromium) apontando para o mesmo endereço.
- Mostre o que a PESSOA que vai usar vê. Um print por item, enquadrado no que o item mudou (abra o modal, o
  formulário, role até a seção). Pode preencher formulário para mostrar, mas **NUNCA confirme** ação que grava
  (registrar, enviar, excluir, pagar) só para tirar print: mostre e cancele.
- Pasta da entrega: `~/Desktop/entregas/AAAA-MM-DD-<assunto>/` (se a máquina não tiver Mesa, use `.entregas/` na raiz
  do projeto, que o git ignora). Nomes: `1-<item>.png`, `2-<item>.png`…
- Olhe cada print antes de usar: tela vazia, erro, dado errado ou layout quebrado = refaça ou o item vira ❌.
- Prints e `entrega.json` não vão para o git.

### 3. Manifesto `entrega.json`
Grave na pasta da entrega:
```json
{"titulo": "Contatos → Importar planilha", "link": "<url-do-app>",
 "resumo": "1–2 frases, na língua de quem usa (sem jargão técnico, sem nome de tabela/função)",
 "itens": [
   {"status": "ok",    "titulo": "Importar contatos",  "descricao": "o que a pessoa consegue fazer agora", "imagem": "1-importar.png"},
   {"status": "falta", "titulo": "Aviso por e-mail",   "descricao": "por que ainda não"},
   {"status": "voce",  "titulo": "Atualizar a stack no Portainer", "descricao": "o que a pessoa precisa fazer"}]}
```
`status`: `ok` = ✅ pronto e testado (vai com o print) · `falta` = ❌ não implementado / não deu · `voce` = 👉 ação da
pessoa. É o mesmo formato usado nas outras máquinas da equipe, então a entrega pode ser reenviada de lá sem retrabalho.

No fim, mostre o caminho completo da pasta e dos prints na resposta.

## Texto para quem recebe
Escreva título e descrição para quem USA o sistema: o que a pessoa consegue fazer agora, não como foi feito.
