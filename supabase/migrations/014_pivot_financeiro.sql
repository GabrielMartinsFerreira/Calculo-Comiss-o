-- ============================================================
-- Migração 014 — Pivot para app 100% financeiro
-- EXECUTAR NO SUPABASE SQL EDITOR (uma vez, depois do backup)
-- ============================================================
-- 1. Remove o módulo de comissão (service_orders, order_installments,
--    views, is_commission).
-- 2. Categorias livres (tabela `categories`, sem CHECK fixo).
-- 3. Contas bancárias (`accounts`) + transferências (`transfers`).
-- 4. Motor de recorrência (`recurring_templates`) substitui
--    `is_recurring` e `recurring_services` (dados migrados).
-- 5. Compras parceladas (`installment_purchases`).
-- 6. Metas / caixinhas (`goals`, `goal_contributions`).
-- 7. Função de totais mensais (saldo acumulado, relatórios).
--
-- Tudo com RLS `user_own` + trigger set_user_id + set_updated_at.
-- Roda numa transação: se algo falhar, nada é aplicado.
-- ============================================================

BEGIN;

-- ════════════════════════════════════════════════════════════
-- 1. REMOÇÃO DA COMISSÃO
-- ════════════════════════════════════════════════════════════

DROP VIEW  IF EXISTS public.monthly_summary;
DROP VIEW  IF EXISTS public.monthly_finance_summary;  -- não usada (e com join que multiplicava valores)
DROP TABLE IF EXISTS public.order_installments;
DROP TABLE IF EXISTS public.service_orders;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'income_entries' AND column_name = 'is_commission') THEN
    -- "Comissão do Mês" zerada era só um placeholder — sem valor real.
    DELETE FROM public.income_entries WHERE is_commission AND amount = 0;
    -- As comissões que existiram viram receitas comuns (o dinheiro entrou).
    UPDATE public.income_entries SET is_recurring = false WHERE is_commission;
    ALTER TABLE public.income_entries DROP COLUMN is_commission;
  END IF;
END $$;

-- ════════════════════════════════════════════════════════════
-- 2. CATEGORIAS LIVRES
-- ════════════════════════════════════════════════════════════

ALTER TABLE public.income_entries  DROP CONSTRAINT IF EXISTS income_entries_category_check;
ALTER TABLE public.expense_entries DROP CONSTRAINT IF EXISTS expense_entries_category_check;
ALTER TABLE public.income_entries  DROP CONSTRAINT IF EXISTS income_entries_category_len;
ALTER TABLE public.expense_entries DROP CONSTRAINT IF EXISTS expense_entries_category_len;
ALTER TABLE public.income_entries  ADD CONSTRAINT income_entries_category_len  CHECK (char_length(category) BETWEEN 1 AND 60);
ALTER TABLE public.expense_entries ADD CONSTRAINT expense_entries_category_len CHECK (char_length(category) BETWEEN 1 AND 60);

CREATE TABLE IF NOT EXISTS public.categories (
  id          uuid        DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id     uuid        REFERENCES auth.users(id) ON DELETE CASCADE,
  kind        text        NOT NULL CHECK (kind IN ('receita', 'despesa')),
  name        text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  color       text        NOT NULL DEFAULT '#71717a' CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  icon        text        NOT NULL DEFAULT 'tag' CHECK (char_length(icon) BETWEEN 1 AND 40),
  sort_order  integer     NOT NULL DEFAULT 0,
  archived    boolean     NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, kind, name)
);

-- ════════════════════════════════════════════════════════════
-- 3. CONTAS + TRANSFERÊNCIAS
-- ════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.accounts (
  id               uuid          DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id          uuid          REFERENCES auth.users(id) ON DELETE CASCADE,
  name             text          NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  kind             text          NOT NULL DEFAULT 'corrente'
                                 CHECK (kind IN ('corrente', 'poupanca', 'carteira', 'investimento', 'outro')),
  initial_balance  numeric(14,2) NOT NULL DEFAULT 0,
  color            text          NOT NULL DEFAULT '#06b6d4' CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  is_default       boolean       NOT NULL DEFAULT false,
  archived         boolean       NOT NULL DEFAULT false,
  sort_order       integer       NOT NULL DEFAULT 0,
  created_at       timestamptz   NOT NULL DEFAULT now(),
  updated_at       timestamptz   NOT NULL DEFAULT now()
);
-- No máximo UMA conta padrão por utilizador (lançamentos sem conta caem nela).
CREATE UNIQUE INDEX IF NOT EXISTS ux_accounts_default ON public.accounts (user_id) WHERE is_default;

ALTER TABLE public.income_entries  ADD COLUMN IF NOT EXISTS account_id uuid REFERENCES public.accounts(id) ON DELETE SET NULL;
ALTER TABLE public.expense_entries ADD COLUMN IF NOT EXISTS account_id uuid REFERENCES public.accounts(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.transfers (
  id               uuid          DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id          uuid          REFERENCES auth.users(id) ON DELETE CASCADE,
  from_account_id  uuid          NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  to_account_id    uuid          NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  amount           numeric(14,2) NOT NULL CHECK (amount > 0),
  transfer_date    date          NOT NULL,
  competencia      date          NOT NULL,
  description      text          CHECK (description IS NULL OR char_length(description) <= 200),
  created_at       timestamptz   NOT NULL DEFAULT now(),
  updated_at       timestamptz   NOT NULL DEFAULT now(),
  CHECK (from_account_id <> to_account_id)
);

-- ════════════════════════════════════════════════════════════
-- 4. MOTOR DE RECORRÊNCIA (lançamentos fixos)
-- ════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.recurring_templates (
  id               uuid          DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id          uuid          REFERENCES auth.users(id) ON DELETE CASCADE,
  kind             text          NOT NULL CHECK (kind IN ('receita', 'despesa')),
  description      text          NOT NULL CHECK (char_length(description) BETWEEN 1 AND 200),
  category         text          NOT NULL CHECK (char_length(category) BETWEEN 1 AND 60),
  amount           numeric(12,2) NOT NULL CHECK (amount >= 0),
  day_of_month     integer       CHECK (day_of_month BETWEEN 1 AND 31),
  payment_method   text          CHECK (payment_method IS NULL OR payment_method IN ('Dinheiro', 'Pix', 'Débito', 'Cartão de Crédito')),
  credit_card_id   uuid          REFERENCES public.credit_cards(id) ON DELETE SET NULL,
  account_id       uuid          REFERENCES public.accounts(id) ON DELETE SET NULL,
  start_month      date          NOT NULL,
  end_month        date,
  active           boolean       NOT NULL DEFAULT true,
  created_at       timestamptz   NOT NULL DEFAULT now(),
  updated_at       timestamptz   NOT NULL DEFAULT now(),
  CHECK (end_month IS NULL OR end_month >= start_month)
);

-- "Pular este mês": impede que o fixo volte a ser gerado num mês em que foi apagado.
CREATE TABLE IF NOT EXISTS public.template_skips (
  template_id  uuid        NOT NULL REFERENCES public.recurring_templates(id) ON DELETE CASCADE,
  competencia  date        NOT NULL,
  user_id      uuid        REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (template_id, competencia)
);

ALTER TABLE public.income_entries  ADD COLUMN IF NOT EXISTS template_id uuid REFERENCES public.recurring_templates(id) ON DELETE SET NULL;
ALTER TABLE public.expense_entries ADD COLUMN IF NOT EXISTS template_id uuid REFERENCES public.recurring_templates(id) ON DELETE SET NULL;

-- Um fixo gera no máximo 1 lançamento por mês (NULLs não conflitam).
ALTER TABLE public.income_entries  DROP CONSTRAINT IF EXISTS income_entries_template_month_key;
ALTER TABLE public.expense_entries DROP CONSTRAINT IF EXISTS expense_entries_template_month_key;
ALTER TABLE public.income_entries  ADD CONSTRAINT income_entries_template_month_key  UNIQUE (template_id, competencia);
ALTER TABLE public.expense_entries ADD CONSTRAINT expense_entries_template_month_key UNIQUE (template_id, competencia);

-- Receitas passam a ter dia numérico (como as despesas) — usado em "a receber nos próximos dias".
ALTER TABLE public.income_entries ADD COLUMN IF NOT EXISTS due_day integer CHECK (due_day BETWEEN 1 AND 31);
UPDATE public.income_entries
   SET due_day = NULLIF(substring(due_description FROM '(\d{1,2})'), '')::int
 WHERE due_day IS NULL
   AND due_description ~ '\d'
   AND substring(due_description FROM '(\d{1,2})')::int BETWEEN 1 AND 31;

-- ── Migração dos recorrentes antigos ─────────────────────────
-- Os fixos começam no mês corrente: meses passados ficam exatamente como estão.
DO $$
DECLARE
  v_start date := date_trunc('month', now())::date;
BEGIN
  -- 4a. Assinaturas (recurring_services) → fixos de despesa (mesmo id, para religar o histórico)
  IF to_regclass('public.recurring_services') IS NOT NULL THEN
    INSERT INTO public.recurring_templates
      (id, user_id, kind, description, category, amount, day_of_month, payment_method,
       credit_card_id, start_month, active)
    SELECT rs.id, rs.user_id, 'despesa', rs.service_name, rs.category, rs.amount, rs.billing_day,
           COALESCE((SELECT x.payment_method FROM public.expense_entries x
                      WHERE x.recurring_service_id = rs.id ORDER BY x.competencia DESC LIMIT 1),
                    CASE WHEN rs.credit_card_id IS NOT NULL THEN 'Cartão de Crédito' ELSE 'Pix' END),
           rs.credit_card_id, v_start, rs.status = 'Ativo'
      FROM public.recurring_services rs
    ON CONFLICT (id) DO NOTHING;

    -- Lançamentos que vieram de uma assinatura passam a apontar para o fixo.
    UPDATE public.expense_entries e
       SET template_id = e.recurring_service_id, type = 'Fixo'
     WHERE e.recurring_service_id IS NOT NULL
       AND e.template_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.expense_entries x
                        WHERE x.template_id = e.recurring_service_id AND x.competencia = e.competencia);
  END IF;

  -- 4b. Despesas marcadas "recorrente" → fixos. Usa só o mês MAIS RECENTE em que
  --     cada utilizador tinha recorrentes (valores mais atuais) e não duplica um
  --     fixo que já exista com a mesma descrição.
  --     Receitas recorrentes NÃO viram fixo: eram salário/comissão do emprego
  --     anterior — as receitas novas são cadastradas do zero em Fixos.
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'expense_entries' AND column_name = 'is_recurring') THEN
    INSERT INTO public.recurring_templates
      (user_id, kind, description, category, amount, day_of_month, payment_method, credit_card_id, start_month)
    SELECT DISTINCT ON (e.user_id, lower(e.description))
           e.user_id, 'despesa', e.description, e.category, e.amount, e.due_day,
           e.payment_method, e.credit_card_id, v_start
      FROM public.expense_entries e
      JOIN (SELECT user_id, max(competencia) AS comp FROM public.expense_entries
             WHERE is_recurring GROUP BY user_id) latest
        ON latest.user_id = e.user_id AND latest.comp = e.competencia
     WHERE e.is_recurring AND e.user_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.recurring_templates t
                        WHERE t.user_id = e.user_id AND t.kind = 'despesa'
                          AND lower(t.description) = lower(e.description))
     ORDER BY e.user_id, lower(e.description), e.created_at DESC;
  END IF;
END $$;

ALTER TABLE public.expense_entries DROP COLUMN IF EXISTS recurring_service_id;
ALTER TABLE public.expense_entries DROP COLUMN IF EXISTS is_recurring;
ALTER TABLE public.income_entries  DROP COLUMN IF EXISTS is_recurring;
DROP TABLE IF EXISTS public.recurring_services;

-- ════════════════════════════════════════════════════════════
-- 5. COMPRAS PARCELADAS
-- ════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.installment_purchases (
  id                  uuid          DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id             uuid          REFERENCES auth.users(id) ON DELETE CASCADE,
  description         text          NOT NULL CHECK (char_length(description) BETWEEN 1 AND 200),
  category            text          NOT NULL CHECK (char_length(category) BETWEEN 1 AND 60),
  total_amount        numeric(12,2) NOT NULL CHECK (total_amount > 0),
  installments_count  integer       NOT NULL CHECK (installments_count BETWEEN 1 AND 120),
  first_month         date          NOT NULL,
  day_of_month        integer       CHECK (day_of_month BETWEEN 1 AND 31),
  payment_method      text          NOT NULL DEFAULT 'Cartão de Crédito'
                                    CHECK (payment_method IN ('Dinheiro', 'Pix', 'Débito', 'Cartão de Crédito')),
  credit_card_id      uuid          REFERENCES public.credit_cards(id) ON DELETE SET NULL,
  account_id          uuid          REFERENCES public.accounts(id) ON DELETE SET NULL,
  created_at          timestamptz   NOT NULL DEFAULT now(),
  updated_at          timestamptz   NOT NULL DEFAULT now()
);

ALTER TABLE public.expense_entries ADD COLUMN IF NOT EXISTS purchase_id uuid REFERENCES public.installment_purchases(id) ON DELETE CASCADE;
ALTER TABLE public.expense_entries ADD COLUMN IF NOT EXISTS installment_number integer CHECK (installment_number >= 1);
ALTER TABLE public.expense_entries ADD COLUMN IF NOT EXISTS installment_total  integer CHECK (installment_total >= 1);

-- ════════════════════════════════════════════════════════════
-- 6. METAS / CAIXINHAS
-- ════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.goals (
  id             uuid          DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id        uuid          REFERENCES auth.users(id) ON DELETE CASCADE,
  name           text          NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  target_amount  numeric(14,2) NOT NULL CHECK (target_amount > 0),
  target_date    date,
  color          text          NOT NULL DEFAULT '#10b981' CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  icon           text          NOT NULL DEFAULT 'piggy-bank' CHECK (char_length(icon) BETWEEN 1 AND 40),
  archived       boolean       NOT NULL DEFAULT false,
  created_at     timestamptz   NOT NULL DEFAULT now(),
  updated_at     timestamptz   NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.goal_contributions (
  id                 uuid          DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id            uuid          REFERENCES auth.users(id) ON DELETE CASCADE,
  goal_id            uuid          NOT NULL REFERENCES public.goals(id) ON DELETE CASCADE,
  amount             numeric(14,2) NOT NULL CHECK (amount <> 0),  -- negativo = resgate
  contribution_date  date          NOT NULL,
  note               text          CHECK (note IS NULL OR char_length(note) <= 200),
  created_at         timestamptz   NOT NULL DEFAULT now()
);

-- ════════════════════════════════════════════════════════════
-- 7. TRIGGERS + RLS (padrão do projeto) PARA AS TABELAS NOVAS
-- ════════════════════════════════════════════════════════════

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['categories','accounts','transfers','recurring_templates','template_skips',
                           'installment_purchases','goals','goal_contributions']
  LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER trg_%1$s_user_id BEFORE INSERT ON public.%1$I
                    FOR EACH ROW EXECUTE FUNCTION public.set_user_id()', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "user_own" ON public.%I', t);
    EXECUTE format('CREATE POLICY "user_own" ON public.%I FOR ALL TO authenticated
                    USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())', t);
  END LOOP;

  FOREACH t IN ARRAY ARRAY['categories','accounts','transfers','recurring_templates',
                           'installment_purchases','goals']
  LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER trg_%1$s_updated_at BEFORE UPDATE ON public.%1$I
                    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', t);
  END LOOP;
END $$;

-- Índices para os filtros mais comuns (sempre combinados com user_id pelo RLS)
CREATE INDEX IF NOT EXISTS idx_categories_user         ON public.categories (user_id, kind);
CREATE INDEX IF NOT EXISTS idx_accounts_user           ON public.accounts (user_id);
CREATE INDEX IF NOT EXISTS idx_transfers_user          ON public.transfers (user_id, competencia);
CREATE INDEX IF NOT EXISTS idx_templates_user          ON public.recurring_templates (user_id, kind);
CREATE INDEX IF NOT EXISTS idx_purchases_user          ON public.installment_purchases (user_id);
CREATE INDEX IF NOT EXISTS idx_goals_user              ON public.goals (user_id);
CREATE INDEX IF NOT EXISTS idx_goal_contrib_goal       ON public.goal_contributions (goal_id);
CREATE INDEX IF NOT EXISTS idx_expense_purchase        ON public.expense_entries (purchase_id) WHERE purchase_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_income_account          ON public.income_entries (account_id);
CREATE INDEX IF NOT EXISTS idx_expense_account         ON public.expense_entries (account_id);

-- ════════════════════════════════════════════════════════════
-- 8. TOTAIS MENSAIS (saldo acumulado, dashboard, relatórios)
-- ════════════════════════════════════════════════════════════
-- SECURITY INVOKER: roda com o RLS de quem chama → cada um só soma o que é seu.

CREATE OR REPLACE FUNCTION public.get_monthly_totals(p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS TABLE (
  competencia      date,
  income_total     numeric,
  income_received  numeric,
  expense_total    numeric,
  expense_paid     numeric
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH i AS (
    SELECT competencia,
           sum(amount)                                    AS total,
           sum(amount) FILTER (WHERE status = 'Recebido') AS done
      FROM public.income_entries
     WHERE (p_from IS NULL OR competencia >= p_from) AND (p_to IS NULL OR competencia <= p_to)
     GROUP BY competencia
  ), e AS (
    SELECT competencia,
           sum(amount)                                AS total,
           sum(amount) FILTER (WHERE status = 'Pago') AS done
      FROM public.expense_entries
     WHERE (p_from IS NULL OR competencia >= p_from) AND (p_to IS NULL OR competencia <= p_to)
     GROUP BY competencia
  )
  SELECT COALESCE(i.competencia, e.competencia),
         COALESCE(i.total, 0), COALESCE(i.done, 0),
         COALESCE(e.total, 0), COALESCE(e.done, 0)
    FROM i FULL OUTER JOIN e ON i.competencia = e.competencia
   ORDER BY 1;
$$;

-- Movimento realizado por conta (receitas recebidas − despesas pagas ± transferências).
-- account_id NULL = lançamentos sem conta (contam na conta padrão).
CREATE OR REPLACE FUNCTION public.get_account_movements()
RETURNS TABLE (account_id uuid, net numeric)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT account_id, sum(v) FROM (
    SELECT account_id,  amount AS v FROM public.income_entries  WHERE status = 'Recebido'
    UNION ALL
    SELECT account_id, -amount      FROM public.expense_entries WHERE status = 'Pago'
    UNION ALL
    SELECT to_account_id,    amount FROM public.transfers
    UNION ALL
    SELECT from_account_id, -amount FROM public.transfers
  ) m
  GROUP BY account_id;
$$;

GRANT EXECUTE ON FUNCTION public.get_monthly_totals(date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_account_movements()        TO authenticated;

COMMIT;

-- ============================================================
-- FIM DA MIGRAÇÃO 014
-- Conferência rápida (opcional):
--   SELECT relname, relrowsecurity FROM pg_class
--    WHERE relname IN ('categories','accounts','transfers','recurring_templates','template_skips',
--                      'installment_purchases','goals','goal_contributions');
-- ============================================================
