# GG Tech — Controle Financeiro Pessoal

## Visão Geral

Controle financeiro pessoal "estilo planilha, só que fácil": receitas, despesas, **fixos que se repetem
sozinhos todo mês**, compras parceladas, contas com saldo contínuo, cartões/faturas, orçamento por
categoria, metas (caixinhas), projeção de 12 meses e relatórios.

> **Histórico:** até 30/11/2026 o app também calculava comissão comercial (OS, faixas 1,5/2/2,5%,
> comissão parcelada). Esse módulo foi **removido** (pivot — ver `docs/PLANO-PIVOT-FINANCEIRO.md`).
> O código antigo está na tag git `v1-comissao-final`; o backup dos dados fica em `backups/` (fora do git).
> Não reintroduzir nada de comissão.

**Stack:** Next.js 16 (App Router, `--webpack` por causa do next-pwa) · TypeScript · Tailwind CSS · Shadcn UI · Recharts · Framer Motion · Supabase · @supabase/ssr · Zod · @ducanh2912/next-pwa · Capacitor (Android APK)

**Deploy:** Vercel (auto-deploy a cada push em `master`). URL: `https://calculo-comiss-o.vercel.app`

**APK Android:** Capacitor em server-mode — a WebView carrega a URL Vercel em tempo real. Cada deploy Vercel atualiza o app automaticamente sem rebuildar o APK.

---

## Autenticação e Segurança

### Arquitetura de Auth
| Arquivo | Papel |
|---------|-------|
| `proxy.ts` | (antigo `middleware.ts`, convenção Next 16) Sem cookie → `/login`. Com cookie → **valida o JWT no Supabase (`getUser()`) em toda rota** e refresca cookies. Gate de assinatura só se `SUBSCRIPTION_GATE_ENABLED` |
| `lib/supabase-server.ts` | `createSupabaseServer()` — cliente servidor com cookies |
| `lib/supabase-middleware.ts` | `createMiddlewareClient()` — cliente ligado a request/response no Edge |
| `lib/supabase.ts` | `createBrowserClient` + `signIn`, `signUp`, `signOut`, `getUser` (só auth) |
| `lib/subscription.ts` | **PURO (edge-safe)** — `SUBSCRIPTION_GATE_ENABLED = false`, `isSubscriptionActive`, `isProtectedPath` |
| `components/auth/LoginForm.tsx` | Login e cadastro, "Lembrar-me", Turnstile + honeypot |
| `components/layout/ConditionalLayout.tsx` | Sidebar/BottomNav fora de `/login`; `ModulePrefsProvider` + `FinanceRefsProvider` |

### SaaS / Stripe (dormente)
Decisão de 30/11/2026: app de **uso pessoal** → `SUBSCRIPTION_GATE_ENABLED = false` em `lib/subscription.ts`.
Tabela `subscriptions`, `/checkout`, `app/api/{checkout,portal,webhooks/stripe}` continuam no projeto;
para voltar a vender basta ligar a flag.

### "Lembrar-me"
- `rememberMe = true` → `localStorage.remember_me`; senão `sessionStorage.session_only`.
- `ConditionalLayout` no mount: se nenhuma flag existir, faz signOut (nova janela sem "lembrar").

### Row Level Security (RLS)
**REGRA CRÍTICA: Nunca desativar o RLS. Toda tabela nova DEVE ter RLS + política `user_own` + trigger `set_user_id`.**
```sql
CREATE POLICY "user_own" ON public.<tabela>
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());
```
`set_user_id()` (SECURITY DEFINER) preenche `user_id = auth.uid()` quando vier nulo. Funções SQL de leitura
(`get_monthly_totals`, `get_account_movements`) são **SECURITY INVOKER** — respeitam o RLS de quem chama.

> ⚠️ **Lição (009):** RLS pode estar desligado mesmo com a política existindo. Verifique com
> `SELECT relname, relrowsecurity FROM pg_class WHERE relname = '<tabela>';`

### Migrações (rodar em ordem no SQL Editor do Supabase)
`001`–`013` são históricas (as tabelas de comissão que elas criam são apagadas pela 014).
**`014_pivot_financeiro.sql`** — remove comissão; categorias livres (`categories`); `accounts` + `transfers`;
motor de recorrência (`recurring_templates`, `template_skips`, colunas `template_id`) migrando
`recurring_services` e despesas `is_recurring` (receitas recorrentes antigas NÃO viram fixo — eram do
emprego anterior); `installment_purchases`; `goals` + `goal_contributions`; `income_entries.due_day`;
funções `get_monthly_totals()` e `get_account_movements()`. Roda numa transação.
Foi validada com PGlite (Postgres WASM) rodando 001→014 sobre uma cópia dos dados reais.
**`015_dividas.sql`** — `debts` + `debt_payments` (quem me deve / a quem eu devo), categoria de despesa
"Empréstimo" e correção do `start_month` dos fixos migrados (a 014 usou `now()` em UTC → ficaram em dez/26).
**`016_dividas_parceladas.sql`** — `debts.installments` + `debt_id` (ON DELETE CASCADE) em receitas/despesas e
`installment_number/total` em receitas: dívida parcelada gera 1 lançamento pendente por mês.
**`017_hardening_seguranca.sql`** — auditoria de 01/12/2026 (`docs/AUDITORIA-SEGURANCA-2026-12-01.md`):
`subscriptions` vira **só leitura** para o usuário (política `user_own_read`; escrita só via service_role),
`anon` sem GRANT nas tabelas, sem TRUNCATE para `authenticated`, funções de trigger sem EXECUTE público,
`set_user_id` → INVOKER, políticas com `(SELECT auth.uid())` e índices nas FKs.

> **Exceção à regra `user_own`:** tabelas cujo conteúdo **o sistema** decide (assinatura, plano, papel)
> ganham só política de SELECT — nunca FOR ALL, senão o usuário edita o próprio plano.

> ⚠️ **Lição (fuso):** o Postgres do Supabase roda em **UTC**. Nunca use `now()`/`current_date` para
> decidir competência numa migração; no front, nunca `new Date().toISOString().slice(0,10)` para "hoje"
> (vira o dia às 21h no Brasil) — use `todayISO()` / `getCurrentCompetencia()` de `lib/utils.ts`.

---

## Design System — Dark Sci-Fi Sleek

> **REGRA:** Toda nova feature DEVE seguir este design system estritamente.

### Paleta de Cores

| Token | Valor | Uso |
|-------|-------|-----|
| Background | `#09090b` (zinc-950) | Fundo da aplicação |
| Card | `rgba(22,27,38,0.8)` | Cards e modais |
| Neon Cyan | `#06b6d4` | Destaque principal, métricas, bordas ativas |
| Neon Green | `#10b981` | Valores pagos, metas atingidas, sucesso |
| Neon Purple | `#8b5cf6` | Alertas, OS pendentes |
| Neon Orange | `#f97316` | Avisos secundários, empréstimos |
| Neon Gold | `#f59e0b` | Mega Meta |

### Tipografia

- **Interface geral:** Inter (`var(--font-inter)`)
- **Valores monetários e códigos de OS:** JetBrains Mono (`var(--font-mono)`, classe `font-mono`)
- Textos secundários usam `text-zinc-500` ou `text-zinc-600`
- Labels de seção usam padrão: `text-[11px] font-mono text-cyan-500/70 uppercase tracking-widest`

### Efeitos Visuais

- **Glassmorphism:** `bg-[rgba(22,27,38,0.8)] backdrop-blur-sm border border-zinc-800/60`
- **Glow neon:** `shadow-neon-cyan` / `shadow-neon-green` (definidos em `tailwind.config.ts`)
- **Hover em cards:** `hover:border-zinc-700 hover:scale-[1.01]`
- **Hover em linhas de tabela:** `hover:bg-zinc-800/30 hover:border-zinc-700/40`
- **Focus em inputs:** `focus-visible:border-cyan-500/70 focus-visible:ring-1 focus-visible:ring-cyan-500/40`

### Badges de Status

Sempre usar o componente `Badge` com `pulse={true}` para status **Pendente**:
```tsx
<Badge variant="warning" pulse>Pendente</Badge>   // roxo + pulsante
<Badge variant="success">Pago</Badge>              // verde
```

### Animações (Framer Motion)

- Entrada de elementos: `motion.div` com `initial={{ opacity:0, y:8 }}` e `animate={{ opacity:1, y:0 }}`
- Barras de progresso: `motion.div` com `initial={{ width:"0%" }}` e `transition={{ duration:1.2, ease:[0.34,1.56,0.64,1] }}`
- Página inteira: classe `animate-slide-in` (definida em Tailwind config)

### Padrão de Cabeçalho de Página

```tsx
<div>
  <p className="text-[11px] font-mono text-cyan-500/70 uppercase tracking-widest mb-1">// nome-da-secao</p>
  <h1 className="text-2xl font-bold text-zinc-100 leading-none">Título</h1>
  <p className="mt-1 text-sm text-zinc-600">Subtítulo</p>
</div>
```

### Botões

| Variante | Uso |
|----------|-----|
| `default` | Ação primária — fundo cyan sólido |
| `neon` | Ação secundária — borda cyan, fundo transparente |
| `outline` | Ação terciária — borda zinc |
| `ghost` | Ações em tabela / ícones |
| `destructive` | Exclusão — borda vermelha |

---

## Layout e Navegação

- **Desktop (≥768px):** Sidebar fixa (`w-64`). **Mobile (<768px):** BottomNav com até 4 módulos `primary` + botão **"Mais"** (painel com o resto + Sair) — nunca há scroll horizontal.
- `lib/modules.ts` → `MODULES` (fonte única): Início `/`, Lançamentos, Fixos, Planejamento, Contas, Dívidas, Relatórios, Tutorial, Configurações. `isActivePath()` para destacar a rota.
- Início, Lançamentos e Configurações não podem ser ocultados; o resto liga/desliga em Configurações (preferência por dispositivo, `localStorage`).
- `overflow-x: hidden` fica no wrapper do `ConditionalLayout` — nunca em `html`/`body` (quebra `overflow-x: auto` no Android WebView).
- Rotas antigas `/financas` → redirect `/lancamentos`; `/assinaturas` → redirect `/fixos` (favoritos do PWA).

### FinanceRefsProvider (`components/finance/FinanceRefs.tsx`)
Contexto carregado uma vez por sessão: **categorias, contas, cartões** + o **mês selecionado**
(compartilhado entre telas, guardado em `sessionStorage`). No 1º acesso roda `ensureUserSetup()`
(categorias padrão + as já usadas nos lançamentos + "Conta principal"). Use `useFinanceRefs()`.

### Padrões de componentes
| Peça | Onde |
|------|------|
| `MonthNav`, `PageHeader`, `LoadingBlock`, `errorMessage` | `components/finance/MonthNav.tsx` |
| `useMonthData(month)` — garante o mês (`ensureMonth`), carrega lançamentos + totais e devolve saldos (`opening`, `current`, `projectedEnd`). Cache em memória *stale-while-revalidate* (`monthCache.ts`): voltar a uma tela/mês mostra na hora e atualiza em 2º plano; limpo ao trocar de usuário | `components/finance/useMonthData.ts` |
| `EntryForm` — modal único: Despesa / Receita / Parcelada / Empréstimo; "Repetir todo mês"; escopo "só este mês / este e os próximos" ao editar fixo | `components/finance/EntryForm.tsx` |
| `DeleteEntryDialog` — pergunta o alcance (só este mês / encerrar fixo / compra inteira) | `components/finance/DeleteEntryDialog.tsx` |
| `CategoryBadge`, `ICONS`, `IconGlyph` (ícones guardados como chave texto) | `components/finance/CategoryIcon.tsx` |
| `ColorPicker` (paleta `PALETTE`) | `components/finance/ColorPicker.tsx` |
| `OfxImportModal` | `components/finance/OfxImportModal.tsx` |

**Hidratação de formulários:** modais ficam montados fora do `DialogContent`; sempre re-hidratar com
`useEffect(() => { if (!open) return; setForm(...) }, [open, editing?.id])`.

**Gráficos:** Recharts, um eixo Y só (tudo em R$), tooltip em todo gráfico, legenda com ≥2 séries.
Cores em `CHART_COLORS` (`lib/utils.ts`) — validadas (CVD/contraste) contra a superfície escura `#161b26`:
receita `#059669`, despesa `#8b5cf6`, saldo `#0891b2`. Não trocar sem revalidar.

---

## PWA e Capacitor (Android APK)

### PWA
Configurado via `@ducanh2912/next-pwa` em `next.config.ts`:
```ts
const withPWA = withPWAInit({
  dest: "public",
  cacheOnFrontEndNav: true,
  aggressiveFrontEndNavCaching: true,
  reloadOnOnline: true,
  disable: process.env.NODE_ENV === "development",
});
```
- Manifesto: `public/manifest.json` — nome "GG Tech | Controle Financeiro", theme `#06b6d4`, background `#09090b`
- Ícones: `public/icons/icon-192.png` e `public/icons/icon-512.png`
- Meta tags PWA em `app/layout.tsx`: `manifest`, `appleWebApp`, `themeColor`

### Capacitor (`capacitor.config.ts`)
```ts
{
  appId: "com.ggtech.controle",
  appName: "GG Tech",
  webDir: "out",
  server: {
    url: "https://calculo-comiss-o.vercel.app",  // URL Vercel do projeto
    cleartext: false,
  },
  android: { backgroundColor: "#09090b" },
}
```
O APK é um shell WebView que carrega a URL Vercel. Novos deploys atualizam o app sem redistribuir o APK.

Scripts de build (em `package.json`):
```
npm run cap:add    # cria pasta android/
npm run cap:sync   # sincroniza com o código
npm run cap:open   # abre Android Studio
```

---

## Configuração do Ambiente

### 1. Instalar dependências
```bash
npm install
```

### 2. Variáveis de ambiente
Crie um arquivo `.env.local` na raiz:
```
NEXT_PUBLIC_SUPABASE_URL=https://SEU_PROJETO.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=sua_chave_anon_publica_aqui
```

### 3. Banco de dados
Execute as migrações em ordem no SQL Editor do Supabase (ver seção de Auth acima).

### 4. Iniciar desenvolvimento
```bash
npm run dev
```
Acesse: http://localhost:3000

---

## Modelo de Dados

Competência = 1º dia do mês (`yyyy-MM-01`). Valores `numeric(12,2)`. Todas as tabelas com `user_id` + RLS `user_own`.

| Tabela | Papel | Pontos-chave |
|--------|-------|--------------|
| `income_entries` | Receitas do mês | `category` texto livre (1–60), `type` Fixo/Variável, `due_day`, `status` Pendente/Recebido, `account_id`, `template_id`, `loan_id`, `external_id` (OFX) |
| `expense_entries` | Despesas do mês | idem + `payment_method` (Dinheiro/Pix/Débito/Cartão de Crédito), `credit_card_id`, `status` Pendente/Pago/Aguardando, `purchase_id` + `installment_number/total` |
| `categories` | Categorias do usuário | `kind` receita/despesa, `name` (UNIQUE por user+kind), `color` hex, `icon` (chave de `ICONS`), `archived`. Lançamentos guardam o **nome** (texto) — renomear propaga via `updateCategory` |
| `accounts` | Contas (corrente, poupança, carteira...) | `initial_balance`, `is_default` (1 por usuário; lançamento sem conta conta na padrão) |
| `transfers` | Entre contas | não é receita nem despesa |
| `recurring_templates` | **Fixos** | `kind`, valor, `day_of_month`, pagamento/cartão/conta, `start_month`, `end_month` (null = sem fim), `active` |
| `template_skips` | "Pular este mês" | PK (template_id, competencia) — impede o fixo de voltar num mês em que foi apagado |
| `installment_purchases` | Compras parceladas | gera todas as parcelas em `expense_entries` (ON DELETE CASCADE) |
| `goals` / `goal_contributions` | Metas/caixinhas | aporte positivo, resgate negativo; progresso calculado |
| `budget_settings` / `budget_categories` | Orçamento por categoria/mês | herdado automaticamente do último mês com orçamento |
| `credit_cards` | Cartões | fatura calculada em runtime (`computeCardInvoices`) |
| `personal_loans` | Empréstimo parcelado antigo (legado) | parcela = receita com `loan_id`; ao receber, gera a do mês seguinte. Aparece em Dívidas → "Me devem" |
| `debts` / `debt_payments` | Dívidas com pessoas | `direction` a_receber/a_pagar, `person`, `amount`, `due_date`, `settled`. Cada pagamento gera um lançamento **já realizado** (categoria "Empréstimo") ligado por `income_entry_id`/`expense_entry_id`; `origin_*_id` = o dinheiro que saiu/entrou no dia da dívida (opcional). Excluir a dívida apaga esses lançamentos. **Parcelada** (`installments` > 1): gera N lançamentos pendentes com `debt_id` (origin `emprestimo`); pago = Σ pagamentos + Σ parcelas marcadas (`debtStatus`) |
| `user_preferences` | JSONB por conta | reservado para flags futuras |
| `subscriptions` | SaaS (dormente) | ver "SaaS / Stripe" |

**Unicidade dos fixos:** `UNIQUE (template_id, competencia)` em `income_entries` e `expense_entries` — o
gerador usa `upsert(..., { ignoreDuplicates: true })`, então chamadas simultâneas nunca duplicam.

---

## Regras de Negócio

### Motor de recorrência (o coração do app)
- `ensureMonth(competencia)` (`lib/finance-db.ts`): ao abrir **qualquer** mês, lança os fixos ativos que
  valem para ele e ainda não existem (nem foram pulados). Cache por sessão; `invalidateMonths()` após mudar fixos.
  Também herda o orçamento do último mês que tinha um (só do mês atual em diante).
- **Não existe mais "Inicializar Mês"** nem valores padrão hardcoded.
- Editar fixo: `updateTemplate(id, patch, applyFrom)` muda o modelo e os lançamentos **pendentes** a partir
  de `applyFrom`. Meses anteriores e lançamentos pagos **nunca** são reescritos.
- Excluir lançamento fixo: "só deste mês" → apaga + `template_skips`; "deste mês em diante" → `endTemplate`.
- Pausar (`setTemplateActive`) remove pendentes de meses futuros; excluir fixo remove pendentes do mês atual em diante.
- `makeRecurring(l)` transforma um avulso em fixo a partir do mês dele.

### Lançamento unificado
`Lancamento` (`lib/finance.ts`) junta receita/despesa para a planilha: `done`, `day`, `origin`
(`avulso` | `fixo` | `parcela` | `emprestimo`). "Diversos" = `origin === "avulso"`.

### Saldos
- Saldo realizado = Σ `initial_balance` + Σ recebidos − Σ pagos (todas as competências) ± transferências.
- Saldo previsto ao fim do mês M = saldo realizado + pendências (a receber − a pagar) de todos os meses ≤ M.
- `get_monthly_totals()` (SQL) devolve por mês: total/recebido de receitas e total/pago de despesas.
- "Ajustar saldo" (Contas) altera só o `initial_balance` para o saldo bater com o banco.
- O saldo **passa sozinho de um mês para o outro** (`openingBalance`); Lançamentos mostra o "extrato" do mês
  (`BalanceFlow`: começou com → entrou → saiu → agora → sobra para o mês seguinte). Nunca lançar o saldo como receita fixa.

### Projeção (`lib/projection.ts`)
12 meses a partir do atual: pendências lançadas + fixos ainda não lançados + estimativa de diversos
(média dos 3 meses anteriores menos o que já foi lançado de diversos no mês). Avisa o 1º mês com saldo negativo.

### Saúde do mês (`summarizeMonth`)
`green` sobra ≥ 20% da receita · `yellow` sobra < 20% · `red` despesas > receitas.

### Orçamento (envelopes)
Verde ≤70% · amarelo 71–90% · vermelho >90% (pulsa acima de 100%). Soma despesas da categoria no mês.

### Lançamento rápido
Barra no topo de Lançamentos: descrição + valor + Enter → entra **já pago/recebido** com o dia de hoje
(se o mês aberto for o atual). Categoria e forma de pagamento vêm do histórico daquela descrição (`getDescriptionHints`).

### Validação
`lib/schemas.ts` (Zod, `.strict()` contra mass assignment) espelha os CHECKs do banco. `parseMoney()`
aceita "1.234,56", "1234,56", "1234.56". Toda escrita do usuário passa por `parseOrThrow`.

---

## Estrutura de Arquivos

```
├── app/
│   ├── page.tsx                 # Início — saldo hoje/previsto, vencimentos 7 dias, por categoria, 6 meses, faturas
│   ├── lancamentos/page.tsx     # Planilha do mês — lançamento rápido, filtros, edição inline, OFX
│   ├── fixos/page.tsx           # Fixos (recurring_templates) — criar, editar a partir de, pausar, encerrar
│   ├── planejamento/page.tsx    # Abas: Orçamento por categoria · Metas · Projeção 12 meses
│   ├── contas/page.tsx          # Contas + saldos/ajuste/transferências · Cartões/faturas · Compras parceladas
│   ├── dividas/page.tsx         # Me devem / Eu devo / Por pessoa / Quitadas — pagamentos parciais
│   ├── relatorios/page.tsx      # Período, por categoria, mês a mês, top 10, exportar CSV (Excel)
│   ├── configuracoes/page.tsx   # Categorias (criar/renomear/arquivar) + módulos do menu
│   ├── tutorial/page.tsx        # Guia de uso
│   ├── financas/ assinaturas/   # Redirects das rotas antigas
│   ├── checkout/ api/           # SaaS/Stripe (dormente)
│   └── login/page.tsx
├── components/
│   ├── finance/                 # FinanceRefs, MonthNav, useMonthData, EntryForm, DeleteEntryDialog,
│   │                            # CategoryIcon, ColorPicker, OfxImportModal
│   ├── layout/                  # Sidebar, BottomNav ("Mais"), ConditionalLayout, ModulePrefsContext
│   ├── auth/                    # LoginForm, TurnstileWidget
│   └── ui/                      # Shadcn UI
├── lib/
│   ├── finance.ts               # Tipos + cálculos puros (Lancamento, summarizeMonth, saldos, faturas,
│   │                            # envelopes, splitInstallments, goalProgress, DEFAULT_CATEGORIES, PALETTE)
│   ├── finance-db.ts            # Todo acesso ao Supabase do domínio financeiro (ensureMonth, fixos, contas…)
│   ├── projection.ts            # Projeção de 12 meses (puro)
│   ├── schemas.ts               # Zod
│   ├── ofx-parser.ts            # Parser OFX (puro)
│   ├── modules.ts               # MODULES + isActivePath
│   ├── supabase.ts              # Cliente browser + auth
│   ├── subscription*.ts stripe.ts supabase-admin.ts  # SaaS dormente
│   └── utils.ts                 # formatCurrency, formatMonthYear, parseMoney, moneyToInput, CHART_COLORS
├── proxy.ts                     # Sessão validada no servidor em toda rota
├── docs/PLANO-PIVOT-FINANCEIRO.md
└── supabase/migrations/001…015
```

---

## Manutenção

- **Nova tabela:** migração nova numerada + RLS `user_own` + triggers `set_user_id`/`set_updated_at`; validar com PGlite se possível.
- **Nova categoria padrão:** `DEFAULT_CATEGORIES` em `lib/finance.ts` (só afeta contas novas; usuários criam as suas em Configurações).
- **Nova página:** `app/<rota>/page.tsx` + entrada em `MODULES` (Sidebar/BottomNav leem de lá) + header `PageHeader`.
- **Rebuild do APK:** só se mudar `capacitor.config.ts` ou plugins nativos (`npm run cap:sync && npm run cap:open`).

---

# Security & Pre-Launch Hardening Protocol

Ao receber a instrução de auditoria pré-lançamento, execute uma varredura rigorosa no código e implemente as correções necessárias seguindo estas 20 diretrizes:

## 1. Gestão de Credenciais e Repositório
* **1. Esconder API Keys:** Mover chaves sensíveis para `.env`. Garantir que `.env` esteja no `.gitignore` e que exista um `.env.example` sem valores reais.
* **2. Limpar Secrets do Git:** Verificar o histórico de commits e staged files para garantir que nenhuma chave privada, token ou senha foi comitada.
* **3. Public Key DB:** Verificar chaves expostas em clientes frontend; garantir que chaves de banco de dados no frontend possuam permissões estritamente anônimas/públicas e nunca permissões de serviço (`service_role`).
* **4. Ativar RLS (Row Level Security):** Garantir que todas as tabelas no banco de dados possuam RLS ativo com políticas explícitas de leitura, inserção, atualização e exclusão (`SELECT`, `INSERT`, `UPDATE`, `DELETE`).

## 2. Autenticação e Acesso
* **5. Criptografia de Dados:** Implementar criptografia em repouso para campos sensíveis (PII, tokens) e em trânsito.
* **6. Auth Server-Side:** Validar sessões e tokens JWT estritamente no backend/middleware (Edge/Server Components/Express/Fastify), sem confiar no estado local do cliente.
* **7. Restringir Acessos (RBAC):** Implementar e auditar controle de acesso baseado em cargos/papéis para rotas administrativas e recursos privados.
* **8. Bloquear Mass Assignment:** Usar DTOs, esquemas estritos ou pick lists de campos permitidos antes de persistir dados no banco.
* **9. Proteger Cookies:** Configurar cookies de sessão com `HttpOnly`, `Secure`, `SameSite=Lax` (ou `Strict`) e `Domain` restrito.
* **10. Hash nas Senhas:** Garantir uso de algoritmos seguros e lentos (Argon2id ou Bcrypt com custo >= 10/12) para credenciais manuais.

## 3. Defesa de Tráfego e Dados
* **11. Rate Limit:** Aplicar limitadores de requisições (por IP/Token) em rotas críticas (auth, login, APIs públicas).
* **12. Bot Protection:** Validar CAPTCHAs, Honeypots ou WAF checks em formulários públicos e endpoints de cadastro.
* **13. Queries Parametrizadas:** Eliminar concatenação de strings em queries SQL/ORM para prevenção total contra SQL Injection.
* **14. Validação de Inputs:** Aplicar validação estrita e parsing com schemas (ex.: Zod, Yup, Joi) em todas as entradas de requisições.
* **15. Prevenção de Vazamento de Conteúdo:** Garantir que rotas estáticas privadas e buckets de storage não possuam URLs abertas ou listagem de diretórios pública.

## 4. Infraestrutura e Dependências
* **16. Restringir Uploads:** Validar MIME types reais (magic numbers), sanitizar nomes de arquivos, impor limite de tamanho (max payload) e salvar em storage isolado.
* **17. Trim de Respostas de API:** Sanitizar saídas de API para nunca expor senhas com hash, chaves internas, IDs sequenciais desnecessários ou stack traces.
* **18. Add Security Headers:** Configurar headers essenciais via middleware (`Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`).
* **19. Forçar HTTPS:** Redirecionar todo tráfego HTTP para HTTPS e incluir cabeçalho `Strict-Transport-Security` (HSTS).
* **20. Scam de Dependências & Auditoria:** Rodar checagem de vulnerabilidades no gerenciador de pacotes (`npm audit`, `pnpm audit` ou `yarn audit`), remover dependências não utilizadas e fixar versões de pacotes confiáveis.