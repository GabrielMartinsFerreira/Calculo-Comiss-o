# Plano — Pivot para app 100% financeiro

> Decidido em 30/11/2026. O módulo de comissão (OS, faixas 1,5/2/2,5%, comissão parcelada, metas)
> sai do sistema. O app vira um controle financeiro pessoal: **"uma planilha, só que muito mais fácil"**,
> com gastos fixos, gastos diversos, planejamento e continuidade automática mês a mês.
>
> Regra de execução: **cada fase = 1 commit testado + deploy**. O app nunca fica quebrado entre fases.

---

## Histórico de mudanças (checklist de execução)

> **30/11/2026 — todas as fases implementadas numa entrega única** (aprovada pelo Gabriel, com as
> recomendações das decisões em aberto). Fase 0: tag `v1-comissao-final` + `backups/backup-completo-2026-11-30.json`.
> Fase 2 + 3–9 (banco) estão todas na migração única `014_pivot_financeiro.sql`, validada com PGlite sobre
> cópia dos dados reais. Desvio do plano: receitas antigas marcadas como recorrentes **não** viraram fixos
> (eram salário/comissão do emprego anterior).

| # | Fase | Tipo | Banco? | Status |
|---|------|------|--------|--------|
| 0 | Backup e ponto de restauração | segurança | só leitura | ✅ |
| 1 | Remover comissão do código | remoção | não | ✅ |
| 2 | Remover comissão do banco (migração 014) | remoção | **DROP** (destrutivo) | ✅ |
| 3 | Motor de recorrência — "Fixos" que se repetem sozinhos | núcleo novo | migração 014 | ✅ |
| 4 | Saldo que passa de um mês pro outro + contas | núcleo novo | migração 014 | ✅ |
| 5 | Compras parceladas (cartão/carnê) | feature | migração 014 | ✅ |
| 6 | Categorias personalizáveis | feature | migração 014 | ✅ |
| 7 | Tela de lançamentos estilo planilha (edição rápida) | UX | não | ✅ |
| 8 | Novo Dashboard financeiro (tela inicial) | UX | não | ✅ |
| 9 | Planejamento: orçamento, metas/caixinhas, projeção | feature | migração 014 | ✅ |
| 10 | Relatórios + exportar Excel/CSV | feature | não | ✅ |
| 11 | Faxina final: tutorial, CLAUDE.md, marca, SaaS | limpeza | talvez | ✅ |

---

## Diagnóstico do sistema atual (o que existe hoje)

**Fica (é a base do novo app):** autenticação + RLS `user_own` em tudo, hardening de segurança
(headers, rate limit, Turnstile), Finanças (`income_entries`, `expense_entries`, saúde financeira,
envelopes de orçamento, cartões de crédito e faturas, importação OFX, empréstimos pessoais),
Assinaturas (`recurring_services`), Configurações de módulos, PWA/APK, design Dark Sci-Fi.

**Sai (comissão):**

| Onde | O quê |
|------|-------|
| Páginas | `/lancamentos` (OS), Dashboard atual (`/` = metas de comissão), `/relatorios` (gráficos de comissão) |
| Componentes | `components/lancamentos/*` (OSForm, OSTable, InstallmentsModal), `components/dashboard/*` (KPICards, MetaProgress, RecentOrders), `components/relatorios/*` |
| Lógica | `lib/commission.ts`, `lib/installments.ts`, funções de OS/parcelas/totais em `lib/supabase.ts`, tipos `ServiceOrder*`/`OrderInstallment*` em `lib/types.ts`, schemas de OS em `lib/schemas.ts` |
| Finanças acoplada | `syncCommission`/`fetchCommissionForMonth`, flag `is_commission`, linha "previstos (parcelas pendentes)" no IncomePanel, `FEATURE_AUTO_COMMISSION`, `FEATURE_DEFAULT_PARCELADO` |
| Banco | `service_orders`, `order_installments`, view `monthly_summary`, coluna `income_entries.is_commission` |

**Problemas do módulo financeiro que o pivot precisa resolver:**

1. **Virada de mês é manual e frágil.** O botão "Inicializar Mês" copia itens `is_recurring` de
   *qualquer* mês anterior (sem ordem, limite 50, dedup por descrição). Mudar o valor do aluguel num
   mês não propaga; parar uma recorrência exige apagar mês a mês.
2. **Valores pessoais hardcoded** (`DEFAULT_INCOMES`/`DEFAULT_EXPENSES` com salário, academia etc.).
3. **Não existe saldo acumulado** — cada mês começa do zero; não dá pra ver "quanto eu terei em março".
4. **Dois conceitos de recorrente** concorrendo: `is_recurring` nas entradas **e** `recurring_services`.
5. **Categorias fixas em CHECK constraint** — criar uma categoria nova exige migração.
6. **Compra parcelada** é só a categoria "Parcela": não gera os meses futuros.

---

## Fase 0 — Backup e ponto de restauração

- `git tag v1-comissao-final` + push da tag → o sistema antigo fica recuperável para sempre.
- Exportar `service_orders` + `order_installments` + entradas `is_commission` para
  `backups/comissao-AAAA-MM-DD.json` (fora do git, contém dados pessoais) — e entregar o arquivo ao Gabriel.

## Fase 1 — Remover comissão do código

- Apagar páginas, componentes e libs listados acima; remover rotas do `MODULES`, Sidebar, BottomNav,
  `PROTECTED_PREFIXES` e `proxy.ts`.
- Finanças: tirar `syncCommission`, `is_commission` da UI, flags de comissão das Configurações,
  `DEFAULT_INCOMES/EXPENSES` hardcoded.
- `/` (home) passa a apontar para Finanças até o Dashboard novo existir (fase 8).
- Entradas de comissão antigas **continuam** como receitas normais (o dinheiro existiu), só sem o raio ⚡.
- Validação: `tsc` + `build` + navegar em todas as páginas restantes sem erro.

## Fase 2 — Migração 014: limpar o banco ⚠️ destrutivo

```sql
DROP VIEW  IF EXISTS public.monthly_summary;
DROP TABLE IF EXISTS public.order_installments;
DROP TABLE IF EXISTS public.service_orders;
UPDATE public.income_entries SET is_recurring = false WHERE is_commission;
ALTER TABLE public.income_entries DROP COLUMN IF EXISTS is_commission;
```
Só roda **depois** da Fase 0 confirmada e com o "pode apagar" explícito do Gabriel.

## Fase 3 — Motor de recorrência ("Fixos") — o coração do app

Nova tabela `recurring_templates` (substitui `is_recurring` **e** `recurring_services`):

| Campo | Exemplo |
|-------|---------|
| `kind` | `receita` / `despesa` |
| `description`, `category_id`, `amount` | "Aluguel", Moradia, 1.500 |
| `day_of_month` | 10 |
| `payment_method`, `credit_card_id`, `account_id` | Pix / Nubank |
| `start_month`, `end_month` (nullable) | 2026-12 → ∞ |
| `active` | pausar sem apagar |

- **Mês gerado sozinho:** ao abrir qualquer mês, o app materializa os lançamentos dos modelos ativos
  naquele mês (idempotente — `UNIQUE (template_id, competencia)`). Sem botão "Inicializar Mês".
- **Editar um fixo pergunta:** *"só este mês"* (altera o lançamento) ou *"este e os próximos"*
  (altera o modelo a partir daqui; meses passados ficam intactos = histórico preservado).
- **Encerrar:** define `end_month` — some dos meses seguintes, histórico continua.
- Migração de dados: cada `is_recurring` (pegando o valor **mais recente**) e cada `recurring_service`
  vira um modelo. A página Assinaturas vira um filtro "Fixos no cartão" da mesma tela.

## Fase 4 — Saldo contínuo + contas

- Tabela `accounts` (Nubank, Inter, Carteira…) com saldo inicial.
- **Saldo inicial do mês = saldo final do mês anterior**, calculado (nada copiado à mão).
- KPIs: *saldo hoje*, *saldo previsto no fim do mês*, *saldo previsto nos próximos meses*.
- Transferência entre contas (não conta como gasto nem receita).

## Fase 5 — Compras parceladas

- Tabela `installment_purchases`: descrição, valor total, nº de parcelas, cartão/conta, 1º mês,
  valores editáveis por parcela (reaproveita a lógica já testada de `lib/installments.ts`).
- Gera automaticamente uma despesa em cada mês futuro ("TV 3/10") → os compromissos futuros
  aparecem na projeção e na fatura do cartão certa.

## Fase 6 — Categorias personalizáveis

- Tabela `categories` (nome, tipo receita/despesa, cor, ícone, ordem, arquivada) com seed das atuais
  + sugestões (Moradia, Mercado, Educação, Pets, Investimentos…).
- Troca os CHECK constraints de categoria por FK. Renomear/mesclar categorias em Configurações.

## Fase 7 — Lançamentos estilo planilha

- Uma tela única **Lançamentos do mês** com abas/filtros: *Fixos · Diversos · Cartão · Receitas*.
- Edição **inline** (clica no valor, digita, Enter), marcar pago com 1 toque, duplicar, busca.
- **Lançamento rápido** (botão flutuante no mobile): valor → categoria → pronto, data de hoje.
- Navegação ‹ mês › com setas (em vez do select), mobile-first.

## Fase 8 — Dashboard financeiro (nova home)

- Saldo atual e previsto, receitas × despesas do mês, % do orçamento usado.
- **A pagar nos próximos 7 dias**, faturas abertas dos cartões.
- Gráfico de gastos por categoria (donut) e evolução 12 meses (barras receita × despesa + linha de saldo).

## Fase 9 — Planejamento

- **Orçamento por categoria** (os envelopes atuais, agora com repetição automática mês a mês).
- **Metas / caixinhas**: "Reserva de emergência R$ 10.000 até 12/2027" → aportes, % atingido,
  quanto guardar por mês para chegar lá.
- **Projeção 6–12 meses**: fixos + parcelas futuras + média dos diversos → mostra o mês em que
  o saldo fica apertado antes de acontecer.

## Fase 10 — Relatórios

- Por categoria, mês × mês, maiores gastos, comparativo com média.
- Exportar CSV/Excel do mês ou do ano.

## Fase 11 — Faxina final

- Reescrever `/tutorial` e o `CLAUDE.md` para o app novo; remover migrações/textos de comissão da doc.
- Decidir o destino do SaaS (Stripe, trial, gate de assinatura) — ver decisões abaixo.
- `npm audit`, remover dependências que ficaram sem uso.

---

## Decisões em aberto (recomendação entre parênteses)

1. **SaaS/Stripe:** o app continua vendável para outras pessoas ou é só seu?
   (*Recomendo desligar o gate de assinatura e manter o código Stripe dormente — reativar é fácil.*)
2. **Histórico de comissão:** apagar de vez após o backup? (*Sim — fica no JSON + tag git.*)
3. **Contas bancárias (Fase 4):** quer saldo por conta, ou só um saldo geral? (*Por conta — é o que
   permite conferir com o app do banco.*)
4. **Empréstimos pessoais:** manter como está? (*Sim, encaixando na projeção.*)
5. **Ordem:** fases 3 e 4 entregam o maior ganho ("continua sozinho a cada mês"); dá para pular 5–6
   se quiser ver o resultado mais cedo.
