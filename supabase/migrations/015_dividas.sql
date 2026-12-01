-- ============================================================
-- Migração 015 — Dívidas: quem me deve / a quem eu devo
-- ============================================================
-- debts          : uma dívida com uma pessoa (direção a_receber | a_pagar),
--                  com valor total, data e vencimento opcionais.
-- debt_payments  : pagamentos (parciais ou totais). Cada pagamento gera um
--                  lançamento JÁ realizado (receita se me pagaram, despesa se
--                  eu paguei) para o saldo das contas bater.
-- origin_*_id    : o lançamento do "dinheiro que saiu/entrou" no dia da dívida
--                  (opcional — ex.: emprestei R$ 200 hoje).
--
-- Também corrige os fixos criados pela 014 com início em dez/2026: o Supabase
-- roda em UTC e a 014 foi aplicada às 21h+ de 30/11 (já era 01/12 em UTC).
--
-- RLS user_own + set_user_id + set_updated_at. Roda numa transação.
-- ============================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.debts (
  id                 uuid          DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id            uuid          REFERENCES auth.users(id) ON DELETE CASCADE,
  direction          text          NOT NULL CHECK (direction IN ('a_receber', 'a_pagar')),
  person             text          NOT NULL CHECK (char_length(person) BETWEEN 1 AND 80),
  description        text          CHECK (description IS NULL OR char_length(description) <= 200),
  amount             numeric(12,2) NOT NULL CHECK (amount > 0),
  debt_date          date          NOT NULL,
  due_date           date,
  settled            boolean       NOT NULL DEFAULT false,
  origin_income_id   uuid          REFERENCES public.income_entries(id)  ON DELETE SET NULL,
  origin_expense_id  uuid          REFERENCES public.expense_entries(id) ON DELETE SET NULL,
  created_at         timestamptz   NOT NULL DEFAULT now(),
  updated_at         timestamptz   NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.debt_payments (
  id                 uuid          DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id            uuid          REFERENCES auth.users(id) ON DELETE CASCADE,
  debt_id            uuid          NOT NULL REFERENCES public.debts(id) ON DELETE CASCADE,
  amount             numeric(12,2) NOT NULL CHECK (amount > 0),
  paid_on            date          NOT NULL,
  note               text          CHECK (note IS NULL OR char_length(note) <= 200),
  income_entry_id    uuid          REFERENCES public.income_entries(id)  ON DELETE SET NULL,
  expense_entry_id   uuid          REFERENCES public.expense_entries(id) ON DELETE SET NULL,
  created_at         timestamptz   NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_debts_user          ON public.debts (user_id, settled, direction);
CREATE INDEX IF NOT EXISTS idx_debt_payments_debt  ON public.debt_payments (debt_id);

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['debts', 'debt_payments']
  LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER trg_%1$s_user_id BEFORE INSERT ON public.%1$I
                    FOR EACH ROW EXECUTE FUNCTION public.set_user_id()', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "user_own" ON public.%I', t);
    EXECUTE format('CREATE POLICY "user_own" ON public.%I FOR ALL TO authenticated
                    USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())', t);
  END LOOP;
END $$;

CREATE OR REPLACE TRIGGER trg_debts_updated_at BEFORE UPDATE ON public.debts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Categoria de despesa "Empréstimo" (a de receita já existe) para quem já tem categorias.
INSERT INTO public.categories (user_id, kind, name, color, icon, sort_order)
SELECT DISTINCT c.user_id, 'despesa', 'Empréstimo', '#f97316', 'handshake', 90
  FROM public.categories c
 WHERE c.user_id IS NOT NULL
ON CONFLICT (user_id, kind, name) DO NOTHING;

-- Correção do fuso da 014: fixos migrados que ficaram para começar em 12/2026
-- passam a valer desde 11/2026 (só os criados pela migração, no mesmo instante).
UPDATE public.recurring_templates t
   SET start_month = DATE '2026-11-01'
 WHERE t.start_month = DATE '2026-12-01'
   AND t.created_at < TIMESTAMPTZ '2026-12-01 06:00:00+00'
   AND NOT EXISTS (SELECT 1 FROM public.expense_entries e WHERE e.template_id = t.id AND e.competencia = DATE '2026-11-01')
   AND NOT EXISTS (SELECT 1 FROM public.income_entries  i WHERE i.template_id = t.id AND i.competencia = DATE '2026-11-01');

COMMIT;
