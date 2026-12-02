# Auditoria de Segurança — GG Tech (01/12/2026)

**Escopo:** banco Supabase (via MCP, somente leitura), revisão de código (proxy, auth, headers, Zod,
rotas `app/api/*`, uso de chaves) e `npm audit`. Achados mapeados para o **OWASP Top 10:2025**.
**Fora do escopo / não verificado:** teste dinâmico (sem Strix), configurações de Auth do painel
(o MCP não lê essas telas — ver "Para conferir no painel"), variáveis de ambiente da Vercel e
A09 (logs e alertas).

## Resumo

| Gravidade | Qtd | Situação |
|-----------|-----|----------|
| Crítico   | 0   | Nenhum achado explorável confirmado |
| Alto      | 3   | 2 corrigidos no código · 1 depende de você no painel |
| Médio     | 4   | 2 na migração 017 · 1 parcial no código · 1 no painel |
| Baixo     | 7   | 4 corrigidos · 3 documentados |

**O que já está bom** (vale estudar como exemplo):
- **RLS ligado nas 18 tabelas**, todas com política `USING` **e** `WITH CHECK` (testado: usuário B
  não lê, não insere em nome de A, e A não consegue "doar" uma linha para B).
- **Sessão validada no servidor** em toda rota (`proxy.ts` chama `getUser()`, que confere o JWT no
  Supabase — não confia só no cookie).
- **`service_role` só no servidor**: usada em 3 rotas de API; a variável não tem prefixo `NEXT_PUBLIC_`,
  então o Next nunca a coloca no JavaScript do navegador. Nenhum segredo no histórico do git.
- **Webhook da Stripe** confere a assinatura HMAC antes de qualquer coisa.
- **Zod `.strict()`** bloqueia campos extras (mass assignment) e o banco tem CHECKs espelhando.
- **Headers**: CSP, HSTS com preload, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`,
  `Permissions-Policy`.
- Sem views, sem buckets de Storage, sem `dangerouslySetInnerHTML`/`eval`, upload OFX com limite de tamanho.

---

## ALTO

### A1. Next.js 16.3.3 com 17 vulnerabilidades conhecidas (3 de RCE) — ✅ corrigido
**OWASP A03 — Falhas na cadeia de suprimentos de software**

**O que é:** o `npm audit` compara as versões instaladas com um banco público de vulnerabilidades
(GitHub Advisories). O Next 16.3.3 tinha avisos críticos: execução remota de código no otimizador de
imagens com SVG, SSRF no otimizador, vazamento de cache entre usuários etc.

**Por que "Alto" e não "Crítico":** os ataques mais graves dependem de recursos que o app **não usa**
(`next/og`, `"use cache"`, SVG no `next/image`). Mas o otimizador de imagens está ativo (`next/image`
no logo) e a correção é barata — vulnerabilidade conhecida em framework é a primeira coisa que robôs testam.

**Correção:** `next` e `eslint-config-next` → **16.4.6** (versão fixada, sem `^`). `npm audit fix`
também atualizou `zod` (4.6.7), `sharp`, `cross-spawn`, `fast-uri`, `xmldom`, `serialize-javascript`…
Resultado: **29 → 4** vulnerabilidades, e as 4 restantes são só de ferramentas de desenvolvimento (ver B7).

### A2. Capacitor Android com falha crítica de origem — ✅ corrigido no código, ⚠️ falta gerar o APK
**OWASP A03 — cadeia de suprimentos**

**O que é:** em `@capacitor/android` 8.3.5–8.4.2 um conteúdo remoto podia ser carregado "como se
fosse" da origem do app, pelo proxy HTTP interno (GHSA-rvm3-566m-v7fv). Num app que já roda em
*server-mode* (a WebView carrega a URL da Vercel), confundir origens é exatamente o que você não quer.

**Correção:** `@capacitor/android`, `core` e `cli` alinhados em **^8.6.3**.
**Atenção:** isso é código **nativo** — o APK que está no seu celular continua com a versão antiga até
você rodar `npm run cap:sync` e gerar um APK novo no Android Studio. Deploy na Vercel **não** resolve este.

### A3. Cadastro público aberto num app de uso pessoal — ⚠️ ação no painel
**OWASP A07 — Falhas de autenticação · A06 — Design inseguro**

**O que é:** a tela de login tem "Criar conta", e mesmo que você esconda o botão, o endpoint
`/auth/v1/signup` do Supabase aceita cadastro de qualquer pessoa que tenha a **chave anon** — e a chave
anon é pública por definição (está no JavaScript do site).

**Por que importa, se o RLS isola os dados?** O RLS impede que um estranho veja os **seus** dados, mas
quase todo ataque interessante (explorar uma política mal escrita, uma função RPC, um bug futuro) exige
**estar logado**. Cadastro aberto entrega esse primeiro degrau de graça. Também permite usar seu projeto
para disparar e-mails de confirmação a terceiros.

**Sobre o honeypot:** o campo-armadilha no formulário só pega robôs burros que preenchem o HTML. Um
robô de verdade chama a API do Supabase direto e nunca vê o formulário. Proteção de bot só vale
**no servidor** (o Turnstile, quando a Secret Key está no Supabase, é validado lá).

**Correção (painel):** Supabase → *Authentication → Sign In / Providers* → desligar
**"Allow new users to sign up"**. Se um dia voltar a vender, religue junto com o Turnstile.
*(Não consegui conferir o estado atual — o MCP não lê configurações de Auth.)*

---

## MÉDIO

### M1. Usuário podia se dar assinatura paga de graça — ✅ migração 017
**OWASP A01 — Controle de acesso quebrado**

**O que é:** a tabela `subscriptions` tinha a mesma política `user_own` das outras, **FOR ALL**
(ler, inserir, alterar, apagar). Ela garante que você só mexe na **sua** linha… mas na sua linha você
pode escrever o que quiser. Pelo console do navegador:

```js
await supabase.from("subscriptions").update({ status: "active", current_period_end: "2099-01-01" })
```

Reproduzi isso num Postgres de teste: **funcionou**. Hoje o gate está desligado, então o impacto é zero —
é uma bomba-relógio para o dia em que você religar a cobrança.

**Lição:** "o dono da linha pode tudo nela" serve para dados que o usuário cria (lançamentos). Não serve
para dados que **o sistema** decide (plano, saldo de créditos, papel/admin). Esses são só leitura para o
usuário; quem escreve é o servidor com `service_role` (aqui: webhook da Stripe e `/api/checkout`).

**Correção:** política vira `user_own_read` **FOR SELECT** e os privilégios de escrita são revogados.

### M2. Visitante não logado (`anon`) tinha GRANT total nas tabelas — ✅ migração 017
**OWASP A01 · A02 — Configuração incorreta**

**O que é:** no Postgres há **duas trancas** independentes:
1. **GRANT** — o papel pode tocar na tabela? (`SELECT`, `INSERT`, `TRUNCATE`…)
2. **RLS** — quais **linhas** ele vê?

O Supabase, por padrão, dá GRANT total a `anon` e `authenticated` e deixa tudo para o RLS. Hoje o
`anon` não vê nada porque as políticas são `TO authenticated`. Mas se o RLS de uma tabela for desligado
por engano — **aconteceu na 009 deste projeto** — qualquer pessoa com a chave pública leria e apagaria
tudo. Com o GRANT revogado, as duas trancas precisariam falhar juntas.

Também tirei `TRUNCATE`, `REFERENCES` e `TRIGGER` do `authenticated`: o RLS **não se aplica ao TRUNCATE**
(ele apaga a tabela inteira, de todos os usuários). Não é chamável pela API REST hoje, mas não há motivo
para o privilégio existir.

### M3. Token de sessão legível por JavaScript + CSP com `'unsafe-inline'` — 🟡 parcialmente corrigido
**OWASP A07 · A05 — Injeção (XSS)**

**O que é:** o `@supabase/ssr` no navegador grava a sessão com `document.cookie`, então o cookie **não
pode** ser `HttpOnly`. Se algum dia entrar um XSS (script injetado), ele lê o token e sequestra a conta.
A defesa contra XSS é a CSP — mas a sua permite `'unsafe-inline'` em `script-src` (necessário hoje para
o Next hidratar a página), o que enfraquece justamente essa defesa.

**Correção feita:** o cookie criado no navegador saía com `SameSite=Lax`, **sem `Secure`** e validade de
**400 dias** (o default da biblioteca), diferente do que o proxy grava e do "Lembrar-me por 30 dias" que a
tela promete. Agora: `SameSite=Strict`, `Secure` em produção, **30 dias** (`lib/supabase.ts`).
**Pendente (follow-up):** CSP com *nonce* por requisição no `proxy.ts`, eliminando `'unsafe-inline'`.

### M4. Proteção contra senhas vazadas desligada — ⚠️ ação no painel
**OWASP A07** · *Security Advisor: `auth_leaked_password_protection`*

**O que é:** o Supabase pode recusar senhas que já apareceram em vazamentos (base HaveIBeenPwned).
Atacantes testam essas listas primeiro (*credential stuffing*).
**Correção:** *Authentication → Policies/Passwords* → ligar **Leaked password protection** (exige plano Pro)
e conferir o tamanho mínimo de senha (sugiro ≥ 10).

---

## BAIXO

### B1. Funções `SECURITY DEFINER` expostas em `/rest/v1/rpc/*` — ✅ migração 017
*Security Advisor 0028/0029 · OWASP A01*

`SECURITY DEFINER` = a função roda com o poder do **dono** (postgres, que ignora RLS). Toda função no
schema `public` vira um endpoint de API e, por padrão, **qualquer um** tem `EXECUTE`.
Aqui o risco real é quase nulo: `set_user_id`, `handle_new_user_subscription` e `rls_auto_enable` são
funções de trigger, e o Postgres se recusa a chamá-las fora de um trigger. Mesmo assim: `set_user_id`
**não precisava** de DEFINER (`auth.uid()` funciona com o próprio usuário) e virou `INVOKER`; as quatro
funções de trigger perderam o `EXECUTE` público (o Postgres só confere esse privilégio ao **criar** o
trigger, então nada quebra — testado). As RPCs de leitura agora são só para `authenticated`.

### B2. `set_updated_at` sem `search_path` fixo — ✅ migração 017
*Security Advisor 0011.* Sem `search_path` fixo, uma função pode resolver nomes num schema que um
atacante controla e executar a função "errada". Fixado em `''`.

### B3. Chaves estrangeiras não verificam o dono — 📝 documentado
**OWASP A01**

Checagem de FK roda **sem RLS**. Então o usuário B pode gravar um lançamento com `account_id` (ou
`debt_id`, `origin_expense_id`…) apontando para o UUID de um registro **de A**. Ele não lê nada de A, mas
pode: (a) descobrir se um UUID existe; (b) impedir A de apagar aquele registro (FK `NO ACTION`).
**Por que Baixo:** exige adivinhar um UUID v4 (2¹²² possibilidades) — e, com A3 resolvido, nem existe B.
**Correção completa (follow-up):** FKs compostas `(account_id, user_id) → accounts(id, user_id)`.

### B4. Header `X-Powered-By: Next.js` — ✅ corrigido
Entrega de graça qual framework e facilita casar com CVEs conhecidas. `poweredByHeader: false`.

### B5. Mensagens de erro cruas do Supabase na tela — 📝 documentado
**OWASP A07 / A10.** No cadastro, "User already registered" revela que aquele e-mail tem conta
(*enumeração de usuários*). Com o cadastro desligado (A3) deixa de existir.

### B6. Gate de assinatura "fail-open" — 📝 documentado (dormente)
**OWASP A10 — Tratamento de condições excepcionais.** Em `proxy.ts`, se a consulta da assinatura der
exceção, o acesso é **liberado**. Para um paywall, o seguro é *fail-closed*. Só importa se o gate voltar.

### B7. 4 vulnerabilidades restantes no `npm audit` — 📝 aceitas
`brace-expansion`, `glob`, `minimatch` (DoS por regex/expansão) vindas do **ESLint** e do **CLI do
Capacitor** — ferramentas que rodam na sua máquina, não vão para o site. Corrigir exige `--force`
(sobe o ESLint fora da versão fixada). Reavaliar quando atualizar o ESLint.

---

## Desempenho (Performance Advisor) — ✅ migração 017

- **`auth_rls_initplan` (18 tabelas):** `user_id = auth.uid()` chama a função **uma vez por linha**.
  `user_id = (SELECT auth.uid())` vira um *InitPlan*: calcula **uma vez por consulta**. Mesma regra,
  muito mais rápido quando as tabelas crescerem.
- **14 FKs sem índice:** criados (incluindo `user_id` em 4 tabelas, que é o filtro de toda política RLS).
- **11 índices "não usados":** ignorado — o banco é jovem e as estatísticas ainda não refletem o uso real.

---

## Para conferir no painel do Supabase (não acessível pelo MCP)

1. *Authentication → Sign In / Providers*: **desligar cadastro** (A3); "Confirm email" ligado.
2. *Authentication → Policies/Passwords*: senhas vazadas (M4), tamanho mínimo.
3. *Authentication → Sessions*: expiração do JWT (padrão 1h está ok).
4. *Authentication → Attack Protection*: CAPTCHA (Turnstile) se o cadastro voltar.

## Como aplicar a migração 017

1. Abrir `supabase/migrations/017_hardening_seguranca.sql`, ler os comentários de cada bloco.
2. SQL Editor → colar → **Run** (roda numa transação: ou aplica tudo, ou nada).
3. Rodar as 3 consultas da seção **VERIFICAÇÃO** no fim do arquivo e reabrir o Security Advisor.
4. No app: criar/editar/excluir um lançamento e abrir o Início (usa as RPCs).

A migração foi validada num Postgres local descartável (PGlite) que replica o estado atual do banco:
**19/19 verificações OK**, incluindo reproduzir o M1 antes e confirmar o bloqueio depois, e rodar
duas vezes seguidas sem erro.

---

## Teste dinâmico (caixa-preta) — 01/12/2026, à noite

Ataques reais, **não destrutivos**, contra a produção (`calculo-comiss-o.vercel.app`) e a API do
Supabase usando só a chave **anon** (a mesma que qualquer visitante tem). Escritas foram testadas com
filtro que não casa com nenhuma linha (`DELETE ?id=eq.0000…`), então nada foi alterado.
Script: 79 verificações.

### O que ainda está aberto
| # | Achado | Prova | Causa |
|---|--------|-------|-------|
| D1 | **Migração 017 não aplicada** | `GET /rest/v1/<tabela>` como anon → `200 []` (deveria ser `42501`); `DELETE` como anon → `204`; `rpc/get_monthly_totals` como anon → `200 []` | Arquivo existe, mas não foi rodado no SQL Editor. Hoje o RLS é a **única** tranca (M1 e M2 continuam válidos) |
| D2 | **Cadastro público ligado** | `GET /auth/v1/settings` → `disable_signup: false` | A3 — ajuste no painel ainda não feito |
| D3 | **Correções de código não publicadas** | resposta com `X-Powered-By: Next.js`; `origin/master` sem o commit `b84d061` | Next 16.3.3 (vulnerável, A1) e cookie sem `Secure`/30 dias (M3) continuam em produção até o push |

### O que resistiu (PASS)
- Anon **não lê nenhuma linha** das 18 tabelas; OpenAPI (`/rest/v1/`) não lista tabelas (`401`).
- Funções de trigger não são chamáveis por RPC; GraphQL desligado; nenhum bucket de Storage.
- **JWT forjado** (`alg: none`, `role: service_role`) recusado pela API (`401`) e pelo Auth (`403`).
- **Cookie de sessão falso** no site → redirecionado para `/login` (o `proxy.ts` valida no servidor).
- Todas as páginas privadas exigem login; `/api/checkout` e `/api/portal` → `401`;
  webhook da Stripe com assinatura falsa → `400`, sem stack trace; CORS não libera origem estranha.
- HTTP → HTTPS (`308`); CSP, HSTS (preload), `X-Frame-Options`, `nosniff`, `Referrer-Policy`,
  `Permissions-Policy` presentes.
- `.env`, `.git`, `package.json`, migrações, `backups/` **não** acessíveis; sem source maps públicos;
  os 18 arquivos JS públicos (1,1 MB) só contêm o JWT de papel `anon` — nenhuma chave Stripe/service_role.
- Sem open redirect (`?next=`, `?redirect=`, `//evil`) nem XSS refletido na tela de login.
- Histórico do git: os únicos "segredos" encontrados são **placeholders** do `.env.local.example`
  (`sk_live_aqui`, `whsec_gerado…`).
- `npm audit --omit=dev`: 1 alto (`brace-expansion`, via `workbox-build`, só roda no build) →
  corrigido com `npm audit fix` sem `--force` → **0 vulnerabilidades** em produção.

### Não testado (precisa de uma 2ª conta ou de senha)
Isolamento entre usuários **logados** (IDOR) — já validado no PGlite na auditoria estática;
rate limit/força bruta no login (evitado de propósito: não se testa senha em produção);
senha vazada (M4).
