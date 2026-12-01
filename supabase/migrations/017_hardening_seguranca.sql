-- ============================================================
-- Migração 017 — Hardening de segurança (auditoria de 01/12/2026)
-- ============================================================
-- NÃO muda dados nem o comportamento do app. Só aperta permissões e melhora
-- desempenho do RLS. Cada bloco diz qual achado da auditoria ele corrige.
-- Requer a 016. Roda numa transação: se qualquer comando falhar, nada muda.
--
-- Como rodar: SQL Editor do Supabase → colar tudo → Run.
-- Como conferir depois: rodar as consultas da seção "VERIFICAÇÃO" no fim
-- (estão comentadas) e o Security Advisor / Performance Advisor.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- [M1] subscriptions: usuário só pode LER a própria assinatura
-- ------------------------------------------------------------
-- Antes: política user_own FOR ALL → o usuário logado podia, pelo navegador,
--   UPDATE subscriptions SET status='active', current_period_end='2099-01-01'
-- e se dar assinatura grátis (quando o gate SaaS for religado).
-- Quem escreve nesta tabela é só: o webhook da Stripe e o /api/checkout
-- (service_role, que ignora RLS) e o trigger de cadastro (SECURITY DEFINER).
DROP POLICY IF EXISTS "user_own" ON public.subscriptions;
DROP POLICY IF EXISTS "user_own_read" ON public.subscriptions;
CREATE POLICY "user_own_read" ON public.subscriptions
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- Sem política de INSERT/UPDATE/DELETE = negado. Remover também o privilégio
-- deixa a intenção explícita (defesa em profundidade).
REVOKE INSERT, UPDATE, DELETE ON public.subscriptions FROM authenticated;

-- ------------------------------------------------------------
-- [M2] Role anon (visitante NÃO logado) sem acesso às tabelas
-- ------------------------------------------------------------
-- O app exige login em tudo; o anon nunca lê nem escreve dados. Hoje o RLS já
-- bloqueia o anon (as políticas são TO authenticated), mas os GRANTs ainda
-- davam SELECT/INSERT/UPDATE/DELETE/TRUNCATE. Se um dia alguém desligar o RLS
-- de uma tabela por engano (lição da 009!), o anon leria tudo com a chave
-- pública. Tirando o GRANT, são DUAS trancas em vez de uma.
REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;

-- TRUNCATE, REFERENCES e TRIGGER não passam pelo RLS e o app não usa: fora.
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM authenticated;

-- Tabelas futuras criadas pelo role postgres (SQL Editor) já nascem sem anon.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM authenticated;

-- ------------------------------------------------------------
-- [M3] Funções: SECURITY DEFINER só onde é preciso, e sem EXECUTE público
-- ------------------------------------------------------------
-- set_user_id não precisa de DEFINER: auth.uid() funciona com o próprio
-- usuário (INVOKER). Menos privilégio = menos estrago se algo der errado.
ALTER FUNCTION public.set_user_id() SECURITY INVOKER;
ALTER FUNCTION public.set_user_id() SET search_path = '';

-- search_path fixo (Security Advisor 0011). now() vem de pg_catalog, que é
-- sempre pesquisado, então '' é seguro aqui.
ALTER FUNCTION public.set_updated_at() SET search_path = '';

-- Funções de trigger não devem ser chamáveis via /rest/v1/rpc/*. O Postgres só
-- confere EXECUTE ao CRIAR o trigger, não quando ele dispara — então revogar
-- não quebra nenhum INSERT/UPDATE.
REVOKE EXECUTE ON FUNCTION public.set_user_id()                  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_updated_at()               FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user_subscription() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable()              FROM PUBLIC, anon, authenticated;

-- Funções de leitura (SECURITY INVOKER, respeitam o RLS): só para logados.
REVOKE EXECUTE ON FUNCTION public.get_monthly_totals(date, date) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_account_movements()        FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.get_monthly_totals(date, date) TO authenticated;
GRANT  EXECUTE ON FUNCTION public.get_account_movements()        TO authenticated;

-- ------------------------------------------------------------
-- [P1] RLS: auth.uid() avaliado 1x por consulta, não 1x por linha
-- ------------------------------------------------------------
-- Performance Advisor 0003 (auth_rls_initplan). Envolver em (SELECT ...) faz
-- o Postgres calcular o uid uma vez só (InitPlan). Mesma regra de segurança.
-- ALTER POLICY troca a expressão sem apagar a política (sem janela aberta).
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'accounts','budget_categories','budget_settings','categories','credit_cards',
    'debt_payments','debts','expense_entries','goal_contributions','goals',
    'income_entries','installment_purchases','personal_loans','recurring_templates',
    'template_skips','transfers','user_preferences'
  ] LOOP
    EXECUTE format(
      'ALTER POLICY "user_own" ON public.%I TO authenticated
         USING (user_id = (SELECT auth.uid()))
         WITH CHECK (user_id = (SELECT auth.uid()))', t);
  END LOOP;
END $$;

-- ------------------------------------------------------------
-- [P2] Índices nas chaves estrangeiras sem índice (Performance Advisor 0001)
-- ------------------------------------------------------------
-- user_id é o filtro de TODA política RLS; as demais aceleram o ON DELETE
-- (ex.: excluir uma conta precisa achar as transferências dela).
CREATE INDEX IF NOT EXISTS idx_debt_payments_user      ON public.debt_payments (user_id);
CREATE INDEX IF NOT EXISTS idx_debt_payments_income    ON public.debt_payments (income_entry_id)  WHERE income_entry_id  IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_debt_payments_expense   ON public.debt_payments (expense_entry_id) WHERE expense_entry_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_debts_origin_income     ON public.debts (origin_income_id)  WHERE origin_income_id  IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_debts_origin_expense    ON public.debts (origin_expense_id) WHERE origin_expense_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_goal_contrib_user       ON public.goal_contributions (user_id);
CREATE INDEX IF NOT EXISTS idx_purchases_account       ON public.installment_purchases (account_id)     WHERE account_id     IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_purchases_card          ON public.installment_purchases (credit_card_id) WHERE credit_card_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_loans_user              ON public.personal_loans (user_id);
CREATE INDEX IF NOT EXISTS idx_templates_account       ON public.recurring_templates (account_id)     WHERE account_id     IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_templates_card          ON public.recurring_templates (credit_card_id) WHERE credit_card_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_template_skips_user     ON public.template_skips (user_id);
CREATE INDEX IF NOT EXISTS idx_transfers_from          ON public.transfers (from_account_id);
CREATE INDEX IF NOT EXISTS idx_transfers_to            ON public.transfers (to_account_id);

COMMIT;

-- ============================================================
-- VERIFICAÇÃO (rodar depois, uma por vez)
-- ============================================================
-- 1) RLS ligado em todas e políticas novas:
--   SELECT tablename, policyname, cmd, qual, with_check
--     FROM pg_policies WHERE schemaname = 'public' ORDER BY 1;
--   → subscriptions deve ter só "user_own_read" (SELECT); as outras
--     "(user_id = ( SELECT auth.uid() AS uid))".
--
-- 2) anon sem acesso a nenhuma tabela (deve voltar 0 linhas):
--   SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
--    WHERE n.nspname = 'public' AND c.relkind = 'r'
--      AND has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE');
--
-- 3) Nenhuma função SECURITY DEFINER executável por anon/authenticated (0 linhas):
--   SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'public' AND p.prosecdef
--      AND (has_function_privilege('anon', p.oid, 'EXECUTE')
--        OR has_function_privilege('authenticated', p.oid, 'EXECUTE'));
--
-- 4) No app: criar um lançamento, editar, excluir; abrir Início (usa as RPCs).
-- ============================================================
