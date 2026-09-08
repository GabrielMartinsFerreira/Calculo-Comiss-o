-- ============================================================
-- Migração 013 — Comissão Parcelada (2º método de cálculo)
-- ============================================================
-- Convive com o método atual (à vista) sem alterá-lo. Cada OS ganha
-- `payment_type`: 'avista' (padrão — comportamento 100% inalterado) ou
-- 'parcelado' (novo).
--
-- Modelo do parcelado: `order_value` continua sendo o valor TOTAL da
-- venda. `down_payment` (sinal) é recebido no ato e vira automaticamente
-- a "parcela 0" (já paga). O restante vira parcelas 1..N em
-- `order_installments`, cada uma com seu próprio vencimento, mês de
-- competência e status — controladas individualmente, não a OS inteira.
--
-- A regra de faixa de comissão (1,5% / 2% / 2,5%) NÃO muda — continua
-- baseada no total pago do mês (lib/commission.ts, calculateCommission).
-- A única mudança é o que compõe esse total: agora inclui as parcelas
-- (de qualquer OS, de qualquer mês de venda) que vencem/são pagas no
-- mês em questão, além das OS à vista pagas nesse mês.
-- ============================================================

-- ── 1. service_orders: tipo de pagamento + sinal ──────────────
ALTER TABLE public.service_orders
  ADD COLUMN IF NOT EXISTS payment_type text NOT NULL DEFAULT 'avista'
    CHECK (payment_type IN ('avista', 'parcelado')),
  ADD COLUMN IF NOT EXISTS down_payment numeric(12,2) CHECK (down_payment IS NULL OR down_payment >= 0);

-- ── 2. Parcelas ────────────────────────────────────────────────
-- installment_number = 0 é o sinal (sempre criado já 'Pago'); 1..N são
-- as parcelas restantes, criadas 'Pendente'.
CREATE TABLE IF NOT EXISTS public.order_installments (
  id                 uuid          DEFAULT gen_random_uuid() PRIMARY KEY,
  service_order_id   uuid          NOT NULL REFERENCES public.service_orders(id) ON DELETE CASCADE,
  user_id            uuid          REFERENCES auth.users(id) ON DELETE CASCADE,
  installment_number integer       NOT NULL CHECK (installment_number >= 0),
  amount             numeric(12,2) NOT NULL CHECK (amount > 0),
  due_date           date          NOT NULL,
  competencia        date          NOT NULL, -- primeiro dia do mês de due_date; fixo na criação (mesmo padrão de service_orders.competencia)
  status             text          NOT NULL DEFAULT 'Pendente' CHECK (status IN ('Pendente', 'Pago')),
  paid_at            timestamptz,
  created_at         timestamptz   NOT NULL DEFAULT now(),
  updated_at         timestamptz   NOT NULL DEFAULT now(),
  UNIQUE (service_order_id, installment_number)
);

CREATE INDEX IF NOT EXISTS idx_order_installments_order
  ON public.order_installments (service_order_id);

-- Índice principal: soma de parcelas pagas por mês (o cálculo de comissão
-- filtra por user_id + competencia + status a cada sync).
CREATE INDEX IF NOT EXISTS idx_order_installments_user_competencia
  ON public.order_installments (user_id, competencia);

CREATE OR REPLACE TRIGGER trg_order_installments_updated_at
  BEFORE UPDATE ON public.order_installments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE TRIGGER trg_order_installments_user_id
  BEFORE INSERT ON public.order_installments
  FOR EACH ROW EXECUTE FUNCTION public.set_user_id();

ALTER TABLE public.order_installments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "user_own" ON public.order_installments;
CREATE POLICY "user_own" ON public.order_installments
  FOR ALL TO authenticated
  USING  (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- ============================================================
-- FIM DA MIGRAÇÃO 013
-- ============================================================
