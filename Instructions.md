# Discovery: instruções de deploy

Este arquivo descreve como gerar a imagem e subir o Discovery em um Docker Swarm com Portainer e Traefik.
Os valores reais (domínio, nome da imagem, chaves) ficam fora do repositório.

## para descartar arquivo routeTree
```bash
git checkout -- src/routeTree.gen.ts
git pull origin main
```

## 1. O que você precisa antes

- VPS com Docker Swarm ativo (`docker info | grep Swarm` deve mostrar `active`).
- Rede externa `network_swarm_public` criada no Swarm.
- Traefik no Swarm com o resolver `letsencryptresolver` e entrypoint `websecure`.
- Um nó com o rótulo `role=app` (`docker node update --label-add role=app <NOME-DO-NÓ>`).
- DNS do domínio apontando para o IP da VPS.
- Conta no registro de imagens (Docker Hub), com login feito na máquina que gera a imagem.
- Projeto Supabase criado, com as migrações aplicadas.

## 2. Valores que você vai usar

| Valor | Onde entra | Exemplo |
|---|---|---|
| `VITE_SUPABASE_URL` | build da imagem | `https://xxxx.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | build da imagem | `sb_publishable_...` |
| `DISCOVERY_IMAGE` | stack (Portainer) | `insightagency/discovery` |
| `IMAGE_TAG` | stack (Portainer) | `v0.1.0` |
| `APP_DOMAIN` | stack (Portainer) | `discovery.seudominio.com.br` |

Só use chaves públicas no build. Nunca coloque `service_role` ou senha do banco aqui.

## 3. Gerar e enviar a imagem

Rode na raiz do projeto, trocando os valores:

```bash
docker build \
  --build-arg VITE_SUPABASE_URL=https://SEU-PROJETO.supabase.co \
  --build-arg VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_SUA_CHAVE \
  -t insightagency/discovery:v0.0.1  .

docker push insightagency/discovery:v0.0.1 
```

Para a primeira vez, teste a imagem localmente antes de subir:

```bash
docker run --rm -p 3000:3000 insightagency/discovery:v0.0.1 
curl http://127.0.0.1:3000/health   # deve responder {"status":"ok"}
```

Use uma versão nova a cada build (`v0.1.1`, `v0.2.0`...). Não reutilize tag, para o rollback funcionar.

## 4. Subir a stack no Portainer

1. Portainer → **Stacks** → **Add stack**.
2. Nome: `discovery`.
3. Em **Build method**, escolha **Web editor** e cole o conteúdo de `docker-stack.yml`.
4. Em **Environment variables**, adicione:
   - `DISCOVERY_IMAGE` = `insightagency/discovery`
   - `IMAGE_TAG` = `v0.1.0`
   - `APP_DOMAIN` = `discovery.seudominio.com.br`
5. Clique em **Deploy the stack**.

Ou pela linha de comando, na VPS:

```bash
DISCOVERY_IMAGE=insightagency/discovery IMAGE_TAG=v0.1.0 APP_DOMAIN=discovery.seudominio.com.br \
  docker stack deploy -c docker-stack.yml discovery
```

## 5. Conferir

```bash
docker service ls | grep discovery          # réplica deve estar 1/1
docker service logs discovery_app --tail 50
curl -I https://discovery.seudominio.com.br/health
```

Depois abra `https://discovery.seudominio.com.br/auth` no navegador e faça um cadastro de teste.

## 6. Configurar o Supabase para o domínio de produção

No painel do Supabase, em **Authentication → URL Configuration**:

- **Site URL:** `https://discovery.seudominio.com.br`
- **Redirect URLs:** adicione `https://discovery.seudominio.com.br/**`

Sem isso, o link de confirmação do e-mail e o login com Google não voltam para o app.

## 7. Atualizar a versão

1. Gere a nova imagem com outra tag (seção 3) e envie para o registro.
2. Portainer → **Stacks** → `discovery` → **Environment variables**: troque `IMAGE_TAG` pela nova versão.
3. Clique em **Update the stack**.

O Swarm faz a troca com uma réplica por vez. Se a nova versão não passar no healthcheck, o Swarm faz rollback sozinho.

## 8. Voltar uma versão

Troque `IMAGE_TAG` pela versão anterior e atualize a stack, como na seção 7. Ou, na VPS:

```bash
docker service rollback discovery_app
```

## 9. Problemas comuns

| Sintoma | Causa provável |
|---|---|
| `required variable DISCOVERY_IMAGE is missing` | variável não preenchida no Portainer |
| Certificado não emite | DNS ainda não aponta para a VPS, ou o domínio não está no Traefik |
| Página abre, mas login falha | URL do Supabase errada no build, ou Site URL sem o domínio de produção |
| Tela em branco após login | a imagem foi gerada sem as variáveis `VITE_*`: gere de novo com os `--build-arg` |
| Healthcheck falha | veja `docker service logs discovery_app`; o `/health` não depende do Supabase |

## 10. Regras

- Não commite `.env`, chaves ou senhas. O `.env` fica só na sua máquina.
- Não coloque `service_role` no build nem em variável `VITE_*`.
- Não rode migrações em produção sem conferir antes no Supabase de teste.
