# App para Barbeiros — versão para hospedar fora do Muse

Aplicativo de agendamento para **qualquer barbeiro usar**: cada barbeiro
cadastra a barbearia dele (nome, Instagram e uma chave de acesso criada por
ele), adiciona serviços com preço e duração, ajusta os dias e horários, e os
clientes escolhem o barbeiro, marcam um horário livre e confirmam no app,
recebendo um código para consultar ou cancelar a marcação depois. Na
confirmação, o app mostra a mensagem pronta e o botão para avisar o barbeiro
no Direct do Instagram.

A primeira barbearia já vem cadastrada: **Carlin Barbearia** (Carlos,
@carlosh_s.g), com Degradê R$ 45/40 min, Social R$ 45/20 min e Barba R$ 40/20
min, e horários seg–qui 10:00–20:00, sex 09:30–20:00, sáb 08:30–18:00,
domingo fechado.

Tema: preto e vermelho. Idioma: português (pt-BR).

## Como funciona

- **Servidor único, sem dependências**: `server.js` usa só o Node.js
  (HTTP embutido + SQLite embutido do Node 22+). Não precisa de `npm install`
  para rodar — mas o `npm install` não faz mal, porque não há dependências.
- **Banco**: SQLite em arquivo (`data/app.db`, criado sozinho no primeiro
  boot). As chaves de acesso são guardadas como hash SHA-256, nunca em texto.
- **Frontend**: `public/` — HTML, CSS e JS puros, sem build. A sessão do
  barbeiro fica salva no navegador, então atualizar a página não pede o
  cadastro de novo.

## Rodar no seu computador

```bash
node server.js
# abre em http://localhost:3000
```

Na primeira vez, o servidor cria a Carlin Barbearia e imprime a chave de
acesso dela no terminal. **Guarde essa chave.**

Para fixar a chave da Carlin antes do primeiro boot:

```bash
SEED_CARLIN_ACCESS_KEY=sua-chave-aqui node server.js
```

> A chave da Carlin é definida por variável de ambiente. Nunca coloque a
> chave direto no código nem no repositório.

## Publicar no GitHub (passo comum aos dois deploys)

1. Crie uma conta no [GitHub](https://github.com) (grátis) e um repositório
   novo (ex.: `app-para-barbeiros`).
2. Nesta pasta, rode:
   ```bash
   git init
   git add .
   git commit -m "App para Barbeiros"
   git branch -M main
   git remote add origin https://github.com/SEU-USUARIO/app-para-barbeiros.git
   git push -u origin main
   ```
   (O arquivo do banco `data/app.db` não vai para o Git — está no
   `.gitignore`. Cada deploy cria o seu próprio banco, com a Carlin
   cadastrada.)

## Opção A — Render (recomendada: app completo num só lugar)

O Render roda o servidor inteiro (frontend + API + banco) num único serviço
web. É o jeito mais simples de ter o link público do app completo.

1. Crie uma conta grátis no [Render](https://render.com) (pode entrar com
   o GitHub).
2. No painel, clique em **New → Web Service** e escolha o repositório
   `app-para-barbeiros`.
3. O arquivo `render.yaml` já deixa tudo configurado: ambiente Node 24,
   `npm install` como build e `node server.js` como start. Confirme e
   clique em **Deploy**.
4. Antes do primeiro deploy, em **Environment**, adicione a variável:
   - `SEED_CARLIN_ACCESS_KEY` = a chave de acesso que você quer para a
     Carlin (crie uma sua, com pelo menos 4 caracteres).
   - Se não definir, o servidor gera uma chave aleatória e mostra no log —
     procure por `[seed]` nos logs do serviço e guarde-a.
5. Quando o deploy terminar, o Render mostra a URL pública, algo como
   `https://app-para-barbeiros.onrender.com`. Esse é o link do app — pode
   colocar na bio do Instagram.

### O que o plano grátis do Render inclui (e o que não inclui)

- **Inclui**: hospedagem do serviço web, HTTPS, deploys automáticos a cada
  `git push`, 750 horas/mês.
- **Não inclui**: o serviço **dorme após 15 minutos sem acesso** e demora
  cerca de 1 minuto para acordar no primeiro acesso — o primeiro visitante
  do dia espera um pouco. O disco é efêmero no plano grátis: **as
  marcações e cadastros podem se perder quando o serviço reinicia ou faz
  novo deploy**. Para dados permanentes, use um disco persistente ou um
  banco externo (plano pago) — ou exporte a agenda com frequência.
- Para acordar mais rápido / não dormir, o Render oferece planos pagos a
  partir de alguns dólares por mês.

## Opção B — Vercel (só o frontend) + Render (backend)

A Vercel não roda um servidor Node permanente com banco SQLite, então ela
só hospeda a parte visual. O backend continua no Render (Opção A).

1. Faça primeiro a **Opção A** no Render e anote a URL pública do backend,
   ex.: `https://app-para-barbeiros.onrender.com`.
2. Crie uma conta grátis na [Vercel](https://vercel.com) (pode entrar com
   o GitHub).
3. Em **Add New → Project**, importe o mesmo repositório
   `app-para-barbeiros`. O `vercel.json` já está configurado para servir a
   pasta `public/` como site estático.
4. Antes de deployar, edite o arquivo `public/config.js` no repositório e
   coloque a URL do backend:
   ```js
   window.APP_API_BASE = "https://app-para-barbeiros.onrender.com";
   ```
   Faça `git commit` e `git push` — a Vercel redeploya sozinha.
5. A Vercel mostra a URL pública do frontend, ex.:
   `https://app-para-barbeiros.vercel.app`. Esse é o link para os clientes.

### O que o plano grátis da Vercel inclui

- **Inclui**: hospedagem do site estático, HTTPS, deploys automáticos,
  sem dormir — o site abre rápido sempre.
- **Não inclui**: backend nem banco de dados — por isso o backend fica no
  Render (Opção A). O plano grátis é para uso pessoal/não comercial.

## Resumo: qual escolher?

| | Render (Opção A) | Vercel + Render (Opção B) |
|---|---|---|
| Link público | Sim, um só | Sim, um só (frontend) |
| App completo | Sim | Sim (backend no Render) |
| Primeiro acesso | Pode demorar ~1 min (serviço dorme) | Rápido (frontend), API pode demorar ~1 min |
| Dados salvos | Podem se perder no plano grátis | Idem (banco fica no Render) |
| Complexidade | Mais simples | Um passo a mais (config.js) |

## Endpoints da API

- `GET /api/barbers` — lista as barbearias
- `GET /api/barbers/:id` — perfil público (serviços e horários)
- `POST /api/barbers` — cadastra barbearia `{shop_name, barber_name, instagram, access_key}`
- `POST /api/barbers/:id/login` — login do profissional
- `GET /api/barbers/:id/availability?service_id=&date=` — horários livres (30 dias)
- `POST /api/bookings` — cria marcação (retorna o código)
- `GET /api/bookings/:code` — consulta marcação pelo código
- `DELETE /api/bookings/:code` — cancela pelo código
- `GET /api/barbers/:id/agenda` — agenda do barbeiro (header `X-Access-Key`)
- `POST /api/barbers/:id/services` · `PUT /api/services/:id` · `DELETE /api/services/:id`
- `PUT /api/barbers/:id/schedule` · `PUT /api/barbers/:id/profile` · `POST /api/barbers/:id/change-key`

## Segurança

- A chave de acesso de cada barbeiro é guardada como hash, e a área do
  profissional só abre com ela (header `X-Access-Key`).
- Nunca suba o arquivo `data/app.db` nem um arquivo `.env` para o Git.
- Para trocar a chave da Carlin depois, use a aba **Perfil** na área do
  profissional (opção "Trocar chave").
