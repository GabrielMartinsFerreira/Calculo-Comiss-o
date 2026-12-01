-- ============================================================
-- Migração 016 — Dívidas parceladas
-- ============================================================
-- Uma dívida pode ser dividida em N parcelas: cada parcela vira um lançamento
-- PENDENTE no mês dela (receita se "me devem", despesa se "eu devo"), ligado por
-- debt_id. Marcar a parcela como paga/recebida (em Lançamentos ou em Dívidas)
-- já desconta do que falta. Excluir a dívida apaga as parcelas (CASCADE).
-- Requer a 015. Roda numa transação.
-- ============================================================

BEGIN;

ALTER TABLE public.debts
  ADD COLUMN IF NOT EXISTS installments integer NOT NULL DEFAULT 1 CHECK (installments BETWEEN 1 AND 120);

ALTER TABLE public.income_entries
  ADD COLUMN IF NOT EXISTS debt_id            uuid    REFERENCES public.debts(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS installment_number integer CHECK (installment_number >= 1),
  ADD COLUMN IF NOT EXISTS installment_total  integer CHECK (installment_total >= 1);

ALTER TABLE public.expense_entries
  ADD COLUMN IF NOT EXISTS debt_id uuid REFERENCES public.debts(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_income_debt  ON public.income_entries  (debt_id) WHERE debt_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_expense_debt ON public.expense_entries (debt_id) WHERE debt_id IS NOT NULL;

COMMIT;
