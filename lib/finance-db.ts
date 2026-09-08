import { supabase, getMonthlyPaidTotal } from "./supabase";
import { calculateCommission } from "./commission";
import { addMonths, format, parseISO, startOfMonth } from "date-fns";
import type {
  IncomeEntry, ExpenseEntry, BudgetSettings,
  IncomeEntryInsert, ExpenseEntryInsert, PersonalLoan,
  CreditCard, CreditCardInsert, BudgetCategory,
  RecurringService, RecurringServiceInsert,
} from "./finance";
import {
  IncomeEntryInsertSchema, IncomeEntryUpdateSchema,
  ExpenseEntryInsertSchema, ExpenseEntryUpdateSchema,
  CreditCardInsertSchema, CreditCardUpdateSchema,
  RecurringServiceInsertSchema, RecurringServiceUpdateSchema,
  CreateLoanPayloadSchema, BudgetSettingsSchema, BudgetCategorySchema,
  parseOrThrow,
} from "./schemas";

// ── Income ──────────────────────────────────────────────────

export async function getIncomes(competencia: string): Promise<IncomeEntry[]> {
  const { data, error } = await supabase
    .from("income_entries")
    .select("*, personal_loans(*)")
    .eq("competencia", competencia)
    .order("type", { ascending: true });
  if (error) throw error;
  return (data ?? []) as IncomeEntry[];
}

export async function createIncome(entry: IncomeEntryInsert): Promise<IncomeEntry> {
  const validated = parseOrThrow(IncomeEntryInsertSchema, entry);
  const { data, error } = await supabase
    .from("income_entries").insert(validated).select().single();
  if (error) throw error;
  return data;
}

export async function updateIncome(id: string, updates: Partial<IncomeEntryInsert>): Promise<IncomeEntry> {
  const validated = parseOrThrow(IncomeEntryUpdateSchema, updates);
  const { data, error } = await supabase
    .from("income_entries").update(validated).eq("id", id).select().single();
  if (error) throw error;
  return data;
}

export async function deleteIncome(id: string): Promise<void> {
  const { error } = await supabase.from("income_entries").delete().eq("id", id);
  if (error) throw error;
}

// ── Expenses ─────────────────────────────────────────────────

export async function getExpenses(competencia: string): Promise<ExpenseEntry[]> {
  const { data, error } = await supabase
    .from("expense_entries")
    .select("*")
    .eq("competencia", competencia)
    .order("type", { ascending: true })
    .order("due_day", { ascending: true, nullsFirst: false });
  if (error) throw error;
  return data ?? [];
}

export async function createExpense(entry: ExpenseEntryInsert): Promise<ExpenseEntry> {
  const validated = parseOrThrow(ExpenseEntryInsertSchema, entry);
  const { data, error } = await supabase
    .from("expense_entries").insert(validated).select().single();
  if (error) throw error;
  return data;
}

export async function updateExpense(id: string, updates: Partial<ExpenseEntryInsert>): Promise<ExpenseEntry> {
  const validated = parseOrThrow(ExpenseEntryUpdateSchema, updates);
  const { data, error } = await supabase
    .from("expense_entries").update(validated).eq("id", id).select().single();
  if (error) throw error;
  return data;
}

export async function deleteExpense(id: string): Promise<void> {
  const { error } = await supabase.from("expense_entries").delete().eq("id", id);
  if (error) throw error;
}

// ── Budget Settings ──────────────────────────────────────────

export async function getBudgetSettings(competencia: string): Promise<BudgetSettings | null> {
  const { data } = await supabase
    .from("budget_settings").select("*").eq("competencia", competencia).maybeSingle();
  return data;
}

export async function upsertBudgetSettings(
  competencia: string,
  variable_expense_limit: number | null,
  notes?: string
): Promise<void> {
  const validated = parseOrThrow(BudgetSettingsSchema, { variable_expense_limit, notes });
  // unique key passou a ser (user_id, competencia) na migração 007.
  // O trigger set_user_id preenche user_id antes da checagem de conflito.
  const { error } = await supabase.from("budget_settings").upsert(
    { competencia, ...validated },
    { onConflict: "user_id,competencia" }
  );
  if (error) throw error;
}

// ── Budget Categories / Envelopes (Evolução C) ───────────────

/** Garante que existe um budget_settings para o mês e devolve o seu id. */
export async function ensureBudgetSetting(competencia: string): Promise<string> {
  const existing = await supabase
    .from("budget_settings").select("id").eq("competencia", competencia).maybeSingle();
  if (existing.data?.id) return existing.data.id as string;

  const { data, error } = await supabase
    .from("budget_settings")
    .insert({ competencia, variable_expense_limit: null })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as string;
}

export async function getBudgetCategories(competencia: string): Promise<BudgetCategory[]> {
  const setting = await supabase
    .from("budget_settings").select("id").eq("competencia", competencia).maybeSingle();
  if (!setting.data?.id) return [];

  const { data, error } = await supabase
    .from("budget_categories")
    .select("*")
    .eq("budget_setting_id", setting.data.id)
    .order("category_name", { ascending: true });
  if (error) throw error;
  return (data ?? []) as BudgetCategory[];
}

export async function upsertBudgetCategory(
  competencia: string,
  category_name: string,
  allocated_amount: number
): Promise<void> {
  const validated = parseOrThrow(BudgetCategorySchema, { category_name, allocated_amount });
  const budget_setting_id = await ensureBudgetSetting(competencia);
  const { error } = await supabase.from("budget_categories").upsert(
    { budget_setting_id, ...validated },
    { onConflict: "budget_setting_id,category_name" }
  );
  if (error) throw error;
}

export async function deleteBudgetCategory(id: string): Promise<void> {
  const { error } = await supabase.from("budget_categories").delete().eq("id", id);
  if (error) throw error;
}

// ── Credit Cards (Evolução B) ────────────────────────────────

export async function getCreditCards(): Promise<CreditCard[]> {
  const { data, error } = await supabase
    .from("credit_cards")
    .select("*")
    .order("name", { ascending: true });
  if (error) throw error;
  return (data ?? []) as CreditCard[];
}

export async function createCreditCard(card: CreditCardInsert): Promise<CreditCard> {
  const validated = parseOrThrow(CreditCardInsertSchema, card);
  const { data, error } = await supabase
    .from("credit_cards").insert(validated).select().single();
  if (error) throw error;
  return data as CreditCard;
}

export async function updateCreditCard(
  id: string,
  updates: Partial<CreditCardInsert>
): Promise<CreditCard> {
  const validated = parseOrThrow(CreditCardUpdateSchema, updates);
  const { data, error } = await supabase
    .from("credit_cards").update(validated).eq("id", id).select().single();
  if (error) throw error;
  return data as CreditCard;
}

export async function deleteCreditCard(id: string): Promise<void> {
  const { error } = await supabase.from("credit_cards").delete().eq("id", id);
  if (error) throw error;
}

// ── Commission integration ───────────────────────────────────

export async function fetchCommissionForMonth(competencia: string): Promise<number> {
  // Mesmo total usado em Dashboard/Lançamentos/Relatórios (lib/supabase.ts) —
  // OS à vista pagas + parcelas pagas com vencimento neste mês. Garante que
  // a "Comissão do Mês" em Finanças bata com o que as outras páginas mostram.
  const totalPago = await getMonthlyPaidTotal(competencia);
  return calculateCommission(totalPago);
}

export async function syncCommission(competencia: string): Promise<void> {
  const commissionValue = await fetchCommissionForMonth(competencia);
  const { data: entries } = await supabase
    .from("income_entries")
    .select("id")
    .eq("competencia", competencia)
    .eq("is_commission", true);

  if (entries && entries.length > 0) {
    await supabase
      .from("income_entries")
      .update({ amount: commissionValue })
      .eq("competencia", competencia)
      .eq("is_commission", true);
  } else {
    await supabase.from("income_entries").insert({
      competencia,
      description: "Comissão do Mês",
      category: "Comissão",
      type: "Variável",
      amount: commissionValue,
      due_description: "Após Fechamento",
      is_commission: true,
      is_recurring: true,
      status: "Pendente",
    });
  }
}

// ── Personal Loans ───────────────────────────────────────────

export interface CreateLoanPayload {
  debtor_name: string;
  description: string | null;
  installment_amount: number;
  total_installments: number;
  due_day: number | null;
}

export async function createLoan(payload: CreateLoanPayload, competencia: string): Promise<void> {
  const validated = parseOrThrow(CreateLoanPayloadSchema, payload);
  const { data: loan, error: e1 } = await supabase
    .from("personal_loans")
    .insert({
      debtor_name: validated.debtor_name,
      description: validated.description,
      installment_amount: validated.installment_amount,
      total_installments: validated.total_installments,
      remaining_installments: validated.total_installments,
      due_day: validated.due_day,
      status: "Ativo",
      start_competencia: competencia,
    })
    .select()
    .single<PersonalLoan>();

  if (e1) throw e1;

  const { error: e2 } = await supabase.from("income_entries").insert({
    competencia,
    description: loan.debtor_name,
    category: "Empréstimo",
    type: "Variável",
    amount: loan.installment_amount,
    due_description: loan.due_day ? `Dia ${loan.due_day}` : null,
    is_commission: false,
    is_recurring: false,
    loan_id: loan.id,
    status: "Pendente",
  });

  if (e2) throw e2;
}

// Chamado ao marcar uma parcela de empréstimo como recebida
export async function receiveInstallment(
  entryId: string,
  loanId: string,
  currentCompetencia: string
): Promise<void> {
  // 1. Marcar parcela atual como Recebido
  const { error: e1 } = await supabase
    .from("income_entries")
    .update({ status: "Recebido" })
    .eq("id", entryId);
  if (e1) throw e1;

  // 2. Buscar estado atual do empréstimo
  const { data: loan, error: e2 } = await supabase
    .from("personal_loans")
    .select("*")
    .eq("id", loanId)
    .single<PersonalLoan>();
  if (e2) throw e2;

  const newRemaining = loan.remaining_installments - 1;

  // 3. Atualizar empréstimo
  const { error: e3 } = await supabase
    .from("personal_loans")
    .update({
      remaining_installments: newRemaining,
      status: newRemaining === 0 ? "Quitado" : "Ativo",
    })
    .eq("id", loanId);
  if (e3) throw e3;

  // 4. Gerar próxima parcela se ainda houver restantes
  if (newRemaining > 0) {
    const nextDate = addMonths(parseISO(currentCompetencia), 1);
    const nextComp = format(startOfMonth(nextDate), "yyyy-MM-dd");

    // Evitar duplicata caso a parcela do próximo mês já exista
    const { data: existing } = await supabase
      .from("income_entries")
      .select("id")
      .eq("loan_id", loanId)
      .eq("competencia", nextComp)
      .maybeSingle();

    if (!existing) {
      const { error: e4 } = await supabase.from("income_entries").insert({
        competencia: nextComp,
        description: loan.debtor_name,
        category: "Empréstimo",
        type: "Variável",
        amount: loan.installment_amount,
        due_description: loan.due_day ? `Dia ${loan.due_day}` : null,
        is_commission: false,
        is_recurring: false,
        loan_id: loanId,
        status: "Pendente",
      });
      if (e4) throw e4;
    }
  }
}

// ── Initialize new month from recurring items ────────────────

const DEFAULT_INCOMES = [
  { description: "60% Salário",     category: "Salário",    type: "Fixo",     amount: 1041.18, due_description: "5º Dia Útil",     is_commission: false, is_recurring: true },
  { description: "40% Salário",     category: "Salário",    type: "Fixo",     amount: 800.00,  due_description: "Dia 20 a 23",     is_commission: false, is_recurring: true },
  { description: "Alimentação",     category: "Benefício",  type: "Fixo",     amount: 600.00,  due_description: "Mês Todo",         is_commission: false, is_recurring: true },
  { description: "Transporte",      category: "Transporte", type: "Fixo",     amount: 222.60,  due_description: "Mês Todo",         is_commission: false, is_recurring: true },
  { description: "Comissão do Mês", category: "Comissão",   type: "Variável", amount: 0.00,    due_description: "Após Fechamento",  is_commission: true,  is_recurring: true },
] as const;

const DEFAULT_EXPENSES = [
  { description: "Academia",        category: "Saúde",      type: "Fixo", amount: 139.90, due_day: 3,  is_recurring: true, payment_method: "Dinheiro" },
  { description: "Google One",      category: "Assinatura", type: "Fixo", amount: 9.99,   due_day: 11, is_recurring: true, payment_method: "Dinheiro" },
  { description: "YouTube Music",   category: "Assinatura", type: "Fixo", amount: 27.00,  due_day: 12, is_recurring: true, payment_method: "Dinheiro" },
  { description: "Google Serviços", category: "Assinatura", type: "Fixo", amount: 100.00, due_day: 12, is_recurring: true, payment_method: "Dinheiro" },
  { description: "Crunch",          category: "Assinatura", type: "Fixo", amount: 21.00,  due_day: 26, is_recurring: true, payment_method: "Dinheiro" },
  { description: "Convênio Médico", category: "Saúde",      type: "Fixo", amount: 372.00, due_day: 10, is_recurring: true, payment_method: "Dinheiro" },
] as const;

export async function initializeMonth(
  competencia: string,
  skipCommission = false, // quando true, não copia a "Comissão do Mês" (is_commission)
): Promise<{ incomes: number; expenses: number }> {
  const { data: existingInc } = await supabase
    .from("income_entries").select("description").eq("competencia", competencia);
  const { data: existingExp } = await supabase
    .from("expense_entries").select("description").eq("competencia", competencia);

  const existingIncDescriptions = new Set((existingInc ?? []).map((e: { description: string }) => e.description));
  const existingExpDescriptions = new Set((existingExp ?? []).map((e: { description: string }) => e.description));

  const { data: recurringIncomes } = await supabase
    .from("income_entries").select("*").eq("is_recurring", true).neq("competencia", competencia).limit(50);
  const { data: recurringExpenses } = await supabase
    .from("expense_entries").select("*").eq("is_recurring", true).neq("competencia", competencia).limit(50);

  const seenInc = new Set<string>();
  let newIncomes: object[];

  if (recurringIncomes && recurringIncomes.length > 0) {
    newIncomes = recurringIncomes
      .filter((i: { description: string; is_commission: boolean }) =>
        !(skipCommission && i.is_commission) &&
        !existingIncDescriptions.has(i.description) && !seenInc.has(i.description) && !seenInc.add(i.description))
      .map(({ id: _id, created_at: _ca, updated_at: _ua, competencia: _c, loan_id: _l, user_id: _u, ...rest }: Record<string, unknown>) => ({
        ...rest, competencia, status: "Pendente",
        amount: rest.is_commission ? 0 : rest.amount,
      }));
  } else {
    newIncomes = DEFAULT_INCOMES
      .filter(i => !(skipCommission && i.is_commission) && !existingIncDescriptions.has(i.description))
      .map(i => ({ ...i, competencia, status: "Pendente" }));
  }

  const seenExp = new Set<string>();
  let newExpenses: object[];

  if (recurringExpenses && recurringExpenses.length > 0) {
    newExpenses = recurringExpenses
      .filter((e: { description: string }) =>
        !existingExpDescriptions.has(e.description) && !seenExp.has(e.description) && !seenExp.add(e.description))
      .map(({ id: _id, created_at: _ca, updated_at: _ua, competencia: _c, user_id: _u, ...rest }: Record<string, unknown>) => ({
        ...rest, competencia, status: "Pendente",
      }));
  } else {
    newExpenses = DEFAULT_EXPENSES
      .filter(e => !existingExpDescriptions.has(e.description))
      .map(e => ({ ...e, competencia, status: "Pendente" }));
  }

  if (newIncomes.length > 0) {
    const { error } = await supabase.from("income_entries").insert(newIncomes);
    if (error) throw error;
  }
  if (newExpenses.length > 0) {
    const { error } = await supabase.from("expense_entries").insert(newExpenses);
    if (error) throw error;
  }

  // Gera despesas dos serviços recorrentes (assinaturas) — fail-open
  await syncRecurringServicesToMonth(competencia).catch(() => {});

  return { incomes: newIncomes.length, expenses: newExpenses.length };
}

// ── Recurring Services / Assinaturas (Migração 012) ─────────

export async function getRecurringServices(): Promise<RecurringService[]> {
  const { data, error } = await supabase
    .from("recurring_services")
    .select("*, credit_cards(*)")
    .order("service_name", { ascending: true });
  if (error) throw error;
  return (data ?? []) as RecurringService[];
}

export async function createRecurringService(
  payload: RecurringServiceInsert
): Promise<RecurringService> {
  const validated = parseOrThrow(RecurringServiceInsertSchema, payload);
  const { data, error } = await supabase
    .from("recurring_services")
    .insert(validated)
    .select("*, credit_cards(*)")
    .single();
  if (error) throw error;
  return data as RecurringService;
}

export async function updateRecurringService(
  id: string,
  updates: Partial<RecurringServiceInsert>
): Promise<RecurringService> {
  const validated = parseOrThrow(RecurringServiceUpdateSchema, updates);
  const { data, error } = await supabase
    .from("recurring_services")
    .update(validated)
    .eq("id", id)
    .select("*, credit_cards(*)")
    .single();
  if (error) throw error;
  return data as RecurringService;
}

export async function deleteRecurringService(id: string): Promise<void> {
  const { error } = await supabase.from("recurring_services").delete().eq("id", id);
  if (error) throw error;
}

/**
 * Gera despesas em `expense_entries` para o mês a partir dos serviços
 * ativos em `recurring_services`. Dedup por `recurring_service_id +
 * competencia` — idempotente, pode ser chamado várias vezes com segurança.
 */
export async function syncRecurringServicesToMonth(competencia: string): Promise<number> {
  const services = await getRecurringServices();
  const active = services.filter((s) => s.status === "Ativo");
  if (active.length === 0) return 0;

  // IDs de serviços já lançados neste mês
  const { data: existing } = await supabase
    .from("expense_entries")
    .select("recurring_service_id")
    .eq("competencia", competencia)
    .not("recurring_service_id", "is", null);

  const existingIds = new Set(
    (existing ?? [])
      .map((r: { recurring_service_id: string | null }) => r.recurring_service_id)
      .filter((x): x is string => !!x)
  );

  const toInsert = active
    .filter((s) => !existingIds.has(s.id))
    .map((s) => ({
      competencia,
      description: s.service_name,
      category: s.category,
      type: "Fixo" as const,
      amount: s.amount,
      due_day: s.billing_day,
      is_recurring: false, // gerido por recurring_services, não pelo flag genérico
      payment_method: "Cartão de Crédito" as const,
      credit_card_id: s.credit_card_id,
      recurring_service_id: s.id,
      status: "Pendente" as const,
    }));

  if (toInsert.length === 0) return 0;
  const { error } = await supabase.from("expense_entries").insert(toInsert);
  if (error) throw error;
  return toInsert.length;
}

/**
 * Meses com atividade financeira: income/expense entries + meses com OS
 * vendida ou parcela vencendo (mesmo sem nenhum lançamento manual ainda).
 * Sem isso, um mês só ganhava a "Comissão do Mês" DEPOIS que alguém abria
 * Finanças nele pelo menos uma vez — parcelas futuras de uma OS parcelada
 * ficavam invisíveis até o mês virar "atual".
 */
export async function getFinanceCompetencias(): Promise<string[]> {
  const [{ data: inc }, { data: exp }, orders, installments] = await Promise.all([
    supabase.from("income_entries").select("competencia"),
    supabase.from("expense_entries").select("competencia"),
    supabase.from("service_orders").select("competencia"),
    supabase.from("order_installments").select("competencia"),
  ]);
  const seen = new Set<string>();
  [...(inc ?? []), ...(exp ?? []), ...(orders.data ?? []), ...(installments.data ?? [])]
    .forEach(r => seen.add(r.competencia));
  return [...seen].sort((a, b) => b.localeCompare(a));
}

// ── Bulk insert (conciliação OFX) ────────────────────────────
// Deduplica por external_id (FITID): consulta os já existentes do utilizador
// (RLS restringe à própria conta) e insere apenas os novos. O índice único
// parcial em (user_id, external_id) é a rede de segurança final.

async function existingExternalIds(table: "expense_entries" | "income_entries", ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const { data } = await supabase.from(table).select("external_id").in("external_id", ids);
  return new Set(
    (data ?? [])
      .map((r: { external_id: string | null }) => r.external_id)
      .filter((x): x is string => !!x)
  );
}

export async function bulkInsertExpenses(rows: ExpenseEntryInsert[]): Promise<number> {
  if (rows.length === 0) return 0;
  const validated = rows.map((r) => parseOrThrow(ExpenseEntryInsertSchema, r));
  const ids = validated.map(r => r.external_id).filter((x): x is string => !!x);
  const existing = await existingExternalIds("expense_entries", ids);
  const toInsert = validated.filter(r => !r.external_id || !existing.has(r.external_id));
  if (toInsert.length === 0) return 0;
  const { error } = await supabase.from("expense_entries").insert(toInsert);
  if (error) throw error;
  return toInsert.length;
}

export async function bulkInsertIncomes(rows: IncomeEntryInsert[]): Promise<number> {
  if (rows.length === 0) return 0;
  const validated = rows.map((r) => parseOrThrow(IncomeEntryInsertSchema, r));
  const ids = validated.map(r => r.external_id).filter((x): x is string => !!x);
  const existing = await existingExternalIds("income_entries", ids);
  const toInsert = validated.filter(r => !r.external_id || !existing.has(r.external_id));
  if (toInsert.length === 0) return 0;
  const { error } = await supabase.from("income_entries").insert(toInsert);
  if (error) throw error;
  return toInsert.length;
}
