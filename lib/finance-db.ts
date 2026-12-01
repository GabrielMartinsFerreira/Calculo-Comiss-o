import { addMonths, format, parseISO, startOfMonth } from "date-fns";
import { supabase } from "./supabase";
import {
  DEFAULT_CATEGORIES, expenseToLancamento, incomeToLancamento, splitInstallments,
  type Account, type BudgetCategory, type Category, type CreditCard, type ExpenseEntry, type Goal,
  type GoalContribution, type IncomeEntry, type InstallmentPurchase, type Kind, type Lancamento,
  type MonthlyTotals, type PaymentMethod, type PersonalLoan, type RecurringTemplate, type Transfer,
  type Debt, type DebtInstallment, type DebtPayment,
} from "./finance";
import {
  DebtSchema, DebtUpdateSchema, DebtPaymentSchema,
  AccountSchema, BudgetCategorySchema, CategorySchema, CreateLoanPayloadSchema,
  CreditCardInsertSchema, CreditCardUpdateSchema, ExpenseEntryInsertSchema, ExpenseEntryUpdateSchema,
  GoalContributionSchema, GoalSchema, IncomeEntryInsertSchema, IncomeEntryUpdateSchema,
  InstallmentPurchaseSchema, RecurringTemplateSchema, RecurringTemplateUpdateSchema, TransferSchema,
  parseOrThrow,
} from "./schemas";
import type { z } from "zod";

export type IncomeInsert = z.infer<typeof IncomeEntryInsertSchema>;
export type ExpenseInsert = z.infer<typeof ExpenseEntryInsertSchema>;
export type TemplateInsert = z.infer<typeof RecurringTemplateSchema>;
export type PurchaseInsert = z.infer<typeof InstallmentPurchaseSchema>;
export type CategoryInsert = z.infer<typeof CategorySchema>;
export type AccountInsert = z.infer<typeof AccountSchema>;
export type TransferInsert = z.infer<typeof TransferSchema>;
export type GoalInsert = z.infer<typeof GoalSchema>;
export type ContributionInsert = z.infer<typeof GoalContributionSchema>;
export type CreditCardInsert = z.infer<typeof CreditCardInsertSchema>;

/** Competência (1º dia do mês) deslocada em N meses. */
export function shiftMonth(competencia: string, months: number): string {
  return format(startOfMonth(addMonths(parseISO(competencia), months)), "yyyy-MM-dd");
}

function currentMonth(): string {
  return format(startOfMonth(new Date()), "yyyy-MM-dd");
}

// ════════════════════════════════════════════════════════════
// LANÇAMENTOS (receitas + despesas)
// ════════════════════════════════════════════════════════════

function sortLancamentos(a: Lancamento, b: Lancamento): number {
  const da = a.day ?? 99, db = b.day ?? 99;
  if (da !== db) return da - db;
  if (a.kind !== b.kind) return a.kind === "receita" ? -1 : 1;
  return a.description.localeCompare(b.description, "pt-BR");
}

export async function getMonthLancamentos(competencia: string): Promise<Lancamento[]> {
  const [inc, exp] = await Promise.all([
    supabase.from("income_entries").select("*, personal_loans(*)").eq("competencia", competencia),
    supabase.from("expense_entries").select("*").eq("competencia", competencia),
  ]);
  if (inc.error) throw inc.error;
  if (exp.error) throw exp.error;
  return [
    ...((inc.data ?? []) as IncomeEntry[]).map(incomeToLancamento),
    ...((exp.data ?? []) as ExpenseEntry[]).map(expenseToLancamento),
  ].sort(sortLancamentos);
}

/** Lançamentos de um intervalo de meses (relatórios). */
export async function getLancamentosRange(from: string, to: string): Promise<Lancamento[]> {
  const [inc, exp] = await Promise.all([
    supabase.from("income_entries").select("*").gte("competencia", from).lte("competencia", to),
    supabase.from("expense_entries").select("*").gte("competencia", from).lte("competencia", to),
  ]);
  if (inc.error) throw inc.error;
  if (exp.error) throw exp.error;
  return [
    ...((inc.data ?? []) as IncomeEntry[]).map(incomeToLancamento),
    ...((exp.data ?? []) as ExpenseEntry[]).map(expenseToLancamento),
  ];
}

export async function createIncome(entry: IncomeInsert): Promise<IncomeEntry> {
  const validated = parseOrThrow(IncomeEntryInsertSchema, entry);
  const { data, error } = await supabase.from("income_entries").insert(validated).select().single();
  if (error) throw error;
  return data as IncomeEntry;
}

export async function createExpense(entry: ExpenseInsert): Promise<ExpenseEntry> {
  const validated = parseOrThrow(ExpenseEntryInsertSchema, entry);
  const { data, error } = await supabase.from("expense_entries").insert(validated).select().single();
  if (error) throw error;
  return data as ExpenseEntry;
}

export async function updateIncome(id: string, updates: Partial<IncomeInsert>): Promise<void> {
  const validated = parseOrThrow(IncomeEntryUpdateSchema, updates);
  const { error } = await supabase.from("income_entries").update(validated).eq("id", id);
  if (error) throw error;
}

export async function updateExpense(id: string, updates: Partial<ExpenseInsert>): Promise<void> {
  const validated = parseOrThrow(ExpenseEntryUpdateSchema, updates);
  const { error } = await supabase.from("expense_entries").update(validated).eq("id", id);
  if (error) throw error;
}

/** Campos editáveis em comum (edição inline da planilha). */
export interface LancamentoPatch {
  description?: string;
  amount?: number;
  category?: string;
  day?: number | null;
  payment_method?: PaymentMethod;
  credit_card_id?: string | null;
  account_id?: string | null;
}

export async function updateLancamento(l: Lancamento, patch: LancamentoPatch): Promise<void> {
  const { day, payment_method, credit_card_id, ...common } = patch;
  const base = { ...common, ...(day !== undefined ? { due_day: day } : {}) };
  if (l.kind === "receita") return updateIncome(l.id, base);
  return updateExpense(l.id, {
    ...base,
    ...(payment_method !== undefined ? { payment_method } : {}),
    ...(credit_card_id !== undefined ? { credit_card_id } : {}),
  });
}

/** Marca como recebido/pago (ou desfaz). Empréstimo usa a lógica de parcela. */
export async function setLancamentoDone(l: Lancamento, done: boolean): Promise<void> {
  if (l.kind === "receita") {
    if (l.loan_id && done) return receiveInstallment(l.id, l.loan_id, l.competencia);
    return updateIncome(l.id, { status: done ? "Recebido" : "Pendente" });
  }
  return updateExpense(l.id, { status: done ? "Pago" : "Pendente" });
}

export type DeleteScope = "this" | "future" | "purchase";

/**
 * Exclui um lançamento.
 *  - "this": só ele. Se veio de um fixo, registra o "pular este mês" para o
 *    fixo não recriá-lo.
 *  - "future": encerra o fixo a partir deste mês (apaga este e os pendentes seguintes).
 *  - "purchase": apaga a compra parcelada inteira (todas as parcelas).
 */
export async function deleteLancamento(l: Lancamento, scope: DeleteScope = "this"): Promise<void> {
  const table = l.kind === "receita" ? "income_entries" : "expense_entries";

  if (scope === "purchase" && l.purchase_id) {
    const { error } = await supabase.from("installment_purchases").delete().eq("id", l.purchase_id);
    if (error) throw error;
    return;
  }

  if (scope === "future" && l.template_id) {
    await endTemplate(l.template_id, l.competencia);
    const { error } = await supabase.from(table).delete().eq("id", l.id);
    if (error) throw error;
    return;
  }

  const { error } = await supabase.from(table).delete().eq("id", l.id);
  if (error) throw error;
  if (l.template_id) {
    const { error: e2 } = await supabase
      .from("template_skips")
      .upsert({ template_id: l.template_id, competencia: l.competencia }, { onConflict: "template_id,competencia", ignoreDuplicates: true });
    if (e2) throw e2;
  }
}

/** Duplica o lançamento (como avulso) no mesmo mês ou em outro. */
export async function duplicateLancamento(l: Lancamento, competencia = l.competencia): Promise<void> {
  if (l.kind === "receita") {
    await createIncome({
      competencia, description: l.description, category: l.category, type: "Variável",
      amount: l.amount, due_day: l.day, status: "Pendente", account_id: l.account_id,
    });
  } else {
    await createExpense({
      competencia, description: l.description, category: l.category, type: "Variável",
      amount: l.amount, due_day: l.day, status: "Pendente",
      payment_method: l.payment_method ?? "Pix", credit_card_id: l.credit_card_id, account_id: l.account_id,
    });
  }
}

/** Últimas descrições usadas → categoria/forma de pagamento (auto-sugestão do lançamento rápido). */
export interface DescriptionHint {
  kind: Kind;
  description: string;
  category: string;
  payment_method: PaymentMethod | null;
  credit_card_id: string | null;
}

export async function getDescriptionHints(): Promise<DescriptionHint[]> {
  const [inc, exp] = await Promise.all([
    supabase.from("income_entries").select("description, category, created_at").order("created_at", { ascending: false }).limit(300),
    supabase.from("expense_entries").select("description, category, payment_method, credit_card_id, created_at").order("created_at", { ascending: false }).limit(500),
  ]);
  const seen = new Set<string>();
  const out: DescriptionHint[] = [];
  for (const r of (exp.data ?? []) as { description: string; category: string; payment_method: PaymentMethod; credit_card_id: string | null }[]) {
    const k = `d:${r.description.toLowerCase()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ kind: "despesa", description: r.description, category: r.category, payment_method: r.payment_method, credit_card_id: r.credit_card_id });
  }
  for (const r of (inc.data ?? []) as { description: string; category: string }[]) {
    const k = `r:${r.description.toLowerCase()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ kind: "receita", description: r.description, category: r.category, payment_method: null, credit_card_id: null });
  }
  return out;
}

// ════════════════════════════════════════════════════════════
// FIXOS (modelos recorrentes) + GERAÇÃO AUTOMÁTICA DO MÊS
// ════════════════════════════════════════════════════════════

export async function getTemplates(): Promise<RecurringTemplate[]> {
  const { data, error } = await supabase
    .from("recurring_templates").select("*")
    .order("kind", { ascending: false }).order("day_of_month", { ascending: true, nullsFirst: false });
  if (error) throw error;
  return (data ?? []) as RecurringTemplate[];
}

export async function createTemplate(t: TemplateInsert): Promise<RecurringTemplate> {
  const validated = parseOrThrow(RecurringTemplateSchema, t);
  const { data, error } = await supabase.from("recurring_templates").insert(validated).select().single();
  if (error) throw error;
  invalidateMonths();
  return data as RecurringTemplate;
}

/**
 * Edita o fixo. `applyFrom` = a partir de qual mês os lançamentos JÁ gerados
 * (e ainda não pagos/recebidos) acompanham a mudança. Meses anteriores ficam
 * intactos — o histórico nunca é reescrito.
 */
export async function updateTemplate(id: string, patch: Partial<TemplateInsert>, applyFrom: string): Promise<void> {
  const validated = parseOrThrow(RecurringTemplateUpdateSchema, patch);
  const { data, error } = await supabase.from("recurring_templates").update(validated).eq("id", id).select().single();
  if (error) throw error;
  const t = data as RecurringTemplate;
  invalidateMonths();

  const common = { description: t.description, category: t.category, amount: t.amount, due_day: t.day_of_month, account_id: t.account_id };
  const table = t.kind === "receita" ? "income_entries" : "expense_entries";
  const payload = t.kind === "receita"
    ? common
    : { ...common, payment_method: t.payment_method ?? "Pix", credit_card_id: t.credit_card_id };
  const { error: e2 } = await supabase
    .from(table).update(payload)
    .eq("template_id", id).gte("competencia", applyFrom)
    .neq("status", t.kind === "receita" ? "Recebido" : "Pago");
  if (e2) throw e2;
}

/** Remove lançamentos pendentes de um fixo a partir de um mês. */
async function deletePendingFromTemplate(t: Pick<RecurringTemplate, "id" | "kind">, fromComp: string): Promise<void> {
  const table = t.kind === "receita" ? "income_entries" : "expense_entries";
  const { error } = await supabase
    .from(table).delete()
    .eq("template_id", t.id).gte("competencia", fromComp)
    .neq("status", t.kind === "receita" ? "Recebido" : "Pago");
  if (error) throw error;
}

/** Encerra o fixo: ele deixa de existir a partir de `fromComp` (inclusive). */
export async function endTemplate(id: string, fromComp: string): Promise<void> {
  const { data, error } = await supabase.from("recurring_templates").select("id, kind, start_month").eq("id", id).single();
  if (error) throw error;
  const t = data as Pick<RecurringTemplate, "id" | "kind" | "start_month">;
  await deletePendingFromTemplate(t, fromComp);
  if (fromComp <= t.start_month) {
    // Encerrado antes de começar → não sobra nada a repetir.
    const { error: e } = await supabase.from("recurring_templates").delete().eq("id", id);
    if (e) throw e;
  } else {
    const { error: e } = await supabase.from("recurring_templates").update({ end_month: shiftMonth(fromComp, -1) }).eq("id", id);
    if (e) throw e;
  }
  invalidateMonths();
}

/** Pausar/reativar. Pausar remove os pendentes dos meses FUTUROS (o mês atual fica). */
export async function setTemplateActive(t: RecurringTemplate, active: boolean): Promise<void> {
  const { error } = await supabase.from("recurring_templates").update({ active }).eq("id", t.id);
  if (error) throw error;
  if (!active) await deletePendingFromTemplate(t, shiftMonth(currentMonth(), 1));
  invalidateMonths();
}

/** Exclui o fixo. Histórico pago fica (vira avulso); pendentes do mês atual em diante somem. */
export async function deleteTemplate(t: RecurringTemplate): Promise<void> {
  await deletePendingFromTemplate(t, currentMonth());
  const { error } = await supabase.from("recurring_templates").delete().eq("id", t.id);
  if (error) throw error;
  invalidateMonths();
}

/** "Repetir todo mês": transforma um lançamento avulso em fixo a partir do mês dele. */
export async function makeRecurring(l: Lancamento): Promise<void> {
  const t = await createTemplate({
    kind: l.kind, description: l.description, category: l.category, amount: l.amount,
    day_of_month: l.day, payment_method: l.kind === "despesa" ? (l.payment_method ?? "Pix") : null,
    credit_card_id: l.credit_card_id, account_id: l.account_id,
    start_month: l.competencia, end_month: null, active: true,
  });
  if (l.kind === "receita") await updateIncome(l.id, { template_id: t.id, type: "Fixo" });
  else await updateExpense(l.id, { template_id: t.id, type: "Fixo" });
}

// Cache por sessão: cada mês só é "garantido" uma vez até algum fixo mudar.
const ensuredMonths = new Map<string, Promise<number>>();

export function invalidateMonths(): void {
  ensuredMonths.clear();
}

/**
 * Garante que o mês tem todos os seus fixos lançados (idempotente — o
 * UNIQUE (template_id, competencia) impede duplicata mesmo com chamadas
 * simultâneas) e herda o orçamento do último mês que tinha um. É isto que
 * faz o app "continuar sozinho" a cada mês, sem botão de inicializar.
 */
export function ensureMonth(competencia: string): Promise<number> {
  let p = ensuredMonths.get(competencia);
  if (!p) {
    p = doEnsureMonth(competencia).catch((e) => {
      ensuredMonths.delete(competencia);
      throw e;
    });
    ensuredMonths.set(competencia, p);
  }
  return p;
}

async function doEnsureMonth(competencia: string): Promise<number> {
  const [tpl, skips, inc, exp] = await Promise.all([
    supabase.from("recurring_templates").select("*")
      .eq("active", true).lte("start_month", competencia)
      .or(`end_month.is.null,end_month.gte.${competencia}`),
    supabase.from("template_skips").select("template_id").eq("competencia", competencia),
    supabase.from("income_entries").select("template_id").eq("competencia", competencia).not("template_id", "is", null),
    supabase.from("expense_entries").select("template_id").eq("competencia", competencia).not("template_id", "is", null),
  ]);
  if (tpl.error) throw tpl.error;

  const skip = new Set([...(skips.data ?? []), ...(inc.data ?? []), ...(exp.data ?? [])].map((r) => r.template_id as string));
  const missing = ((tpl.data ?? []) as RecurringTemplate[]).filter((t) => !skip.has(t.id));

  const incomes = missing.filter((t) => t.kind === "receita").map((t) => ({
    competencia, description: t.description, category: t.category, type: "Fixo" as const,
    amount: t.amount, due_day: t.day_of_month, status: "Pendente" as const,
    account_id: t.account_id, template_id: t.id,
  }));
  const expenses = missing.filter((t) => t.kind === "despesa").map((t) => ({
    competencia, description: t.description, category: t.category, type: "Fixo" as const,
    amount: t.amount, due_day: t.day_of_month, status: "Pendente" as const,
    payment_method: t.payment_method ?? "Pix", credit_card_id: t.credit_card_id,
    account_id: t.account_id, template_id: t.id,
  }));

  const opts = { onConflict: "template_id,competencia", ignoreDuplicates: true };
  if (incomes.length) {
    const { error } = await supabase.from("income_entries").upsert(incomes, opts);
    if (error) throw error;
  }
  if (expenses.length) {
    const { error } = await supabase.from("expense_entries").upsert(expenses, opts);
    if (error) throw error;
  }

  await inheritBudget(competencia).catch(() => {}); // fail-open: orçamento é secundário
  return incomes.length + expenses.length;
}

// ════════════════════════════════════════════════════════════
// COMPRAS PARCELADAS
// ════════════════════════════════════════════════════════════

export async function getPurchases(): Promise<InstallmentPurchase[]> {
  const { data, error } = await supabase.from("installment_purchases").select("*").order("first_month", { ascending: false });
  if (error) throw error;
  return (data ?? []) as InstallmentPurchase[];
}

/** Cria a compra e já lança TODAS as parcelas nos meses seguintes ("TV 3/10"). */
export async function createPurchase(p: PurchaseInsert, customAmounts?: number[]): Promise<void> {
  const v = parseOrThrow(InstallmentPurchaseSchema, p);
  const amounts = customAmounts && customAmounts.length === v.installments_count
    ? customAmounts
    : splitInstallments(v.total_amount, v.installments_count);

  const { data, error } = await supabase.from("installment_purchases").insert(v).select().single();
  if (error) throw error;

  const rows = amounts.map((amount, idx) => ({
    competencia: shiftMonth(v.first_month, idx),
    description: v.description,
    category: v.category,
    type: "Fixo" as const,
    amount,
    due_day: v.day_of_month,
    payment_method: v.payment_method,
    status: "Pendente" as const,
    credit_card_id: v.credit_card_id,
    account_id: v.account_id,
    purchase_id: data.id as string,
    installment_number: idx + 1,
    installment_total: v.installments_count,
  })).map((r) => parseOrThrow(ExpenseEntryInsertSchema, r));

  const { error: e2 } = await supabase.from("expense_entries").insert(rows);
  if (e2) {
    await supabase.from("installment_purchases").delete().eq("id", data.id); // não deixa compra órfã
    throw e2;
  }
}

export async function deletePurchase(id: string): Promise<void> {
  const { error } = await supabase.from("installment_purchases").delete().eq("id", id);
  if (error) throw error;
}

/** Parcelas (pagas e pendentes) de todas as compras — para "quanto ainda falta". */
export async function getPurchaseInstallments(): Promise<{ purchase_id: string; amount: number; status: string; competencia: string }[]> {
  const { data, error } = await supabase
    .from("expense_entries").select("purchase_id, amount, status, competencia")
    .not("purchase_id", "is", null);
  if (error) throw error;
  return (data ?? []) as { purchase_id: string; amount: number; status: string; competencia: string }[];
}

// ════════════════════════════════════════════════════════════
// CATEGORIAS
// ════════════════════════════════════════════════════════════

export async function getCategories(): Promise<Category[]> {
  const { data, error } = await supabase.from("categories").select("*")
    .order("sort_order", { ascending: true }).order("name", { ascending: true });
  if (error) throw error;
  return (data ?? []) as Category[];
}

export async function createCategory(c: CategoryInsert): Promise<Category> {
  const v = parseOrThrow(CategorySchema, c);
  const { data, error } = await supabase.from("categories").insert(v).select().single();
  if (error) {
    if (error.code === "23505") throw new Error("Já existe uma categoria com esse nome");
    throw error;
  }
  return data as Category;
}

/** Atualiza a categoria. Renomear propaga o novo nome para todos os lançamentos, fixos, parcelados e orçamentos. */
export async function updateCategory(cat: Category, patch: Partial<CategoryInsert>): Promise<void> {
  const v = parseOrThrow(CategorySchema.partial(), patch);
  const { error } = await supabase.from("categories").update(v).eq("id", cat.id);
  if (error) {
    if (error.code === "23505") throw new Error("Já existe uma categoria com esse nome");
    throw error;
  }
  if (v.name && v.name !== cat.name) {
    const from = cat.name, to = v.name;
    const entryTable = cat.kind === "receita" ? "income_entries" : "expense_entries";
    const jobs = [
      supabase.from(entryTable).update({ category: to }).eq("category", from),
      supabase.from("recurring_templates").update({ category: to }).eq("kind", cat.kind).eq("category", from),
    ];
    if (cat.kind === "despesa") {
      jobs.push(supabase.from("installment_purchases").update({ category: to }).eq("category", from));
      jobs.push(supabase.from("budget_categories").update({ category_name: to }).eq("category_name", from));
    }
    const results = await Promise.all(jobs);
    const failed = results.find((r) => r.error);
    if (failed?.error) throw failed.error;
  }
}

export async function deleteCategory(id: string): Promise<void> {
  const { error } = await supabase.from("categories").delete().eq("id", id);
  if (error) throw error;
}

// ════════════════════════════════════════════════════════════
// CONTAS, SALDOS E TRANSFERÊNCIAS
// ════════════════════════════════════════════════════════════

export async function getAccounts(): Promise<Account[]> {
  const { data, error } = await supabase.from("accounts").select("*")
    .order("is_default", { ascending: false }).order("sort_order").order("name");
  if (error) throw error;
  return ((data ?? []) as Account[]).map((a) => ({ ...a, initial_balance: Number(a.initial_balance) }));
}

export async function createAccount(a: AccountInsert): Promise<Account> {
  const v = parseOrThrow(AccountSchema, a);
  const { data, error } = await supabase.from("accounts").insert(v).select().single();
  if (error) throw error;
  return data as Account;
}

export async function updateAccount(id: string, patch: Partial<AccountInsert>): Promise<void> {
  const v = parseOrThrow(AccountSchema.partial(), patch);
  const { error } = await supabase.from("accounts").update(v).eq("id", id);
  if (error) throw error;
}

export async function setDefaultAccount(id: string): Promise<void> {
  const { error: e1 } = await supabase.from("accounts").update({ is_default: false }).eq("is_default", true);
  if (e1) throw e1;
  const { error: e2 } = await supabase.from("accounts").update({ is_default: true }).eq("id", id);
  if (e2) throw e2;
}

export async function deleteAccount(id: string): Promise<void> {
  const { error } = await supabase.from("accounts").delete().eq("id", id);
  if (error) throw error;
}

/** Saldo realizado de cada conta = saldo inicial + recebidos − pagos ± transferências. */
export async function getAccountBalances(accounts: Account[]): Promise<Record<string, number>> {
  const { data, error } = await supabase.rpc("get_account_movements");
  if (error) throw error;
  const def = accounts.find((a) => a.is_default) ?? accounts[0];
  const out: Record<string, number> = {};
  for (const a of accounts) out[a.id] = Number(a.initial_balance);
  for (const row of (data ?? []) as { account_id: string | null; net: number }[]) {
    const id = row.account_id && out[row.account_id] !== undefined ? row.account_id : def?.id;
    if (id) out[id] = (out[id] ?? 0) + Number(row.net);
  }
  return out;
}

/** "Quanto tem hoje nesta conta?" → ajusta o saldo inicial para o saldo bater. */
export async function adjustAccountBalance(account: Account, currentComputed: number, desired: number): Promise<void> {
  const initial = Math.round((account.initial_balance + (desired - currentComputed)) * 100) / 100;
  await updateAccount(account.id, { initial_balance: initial });
}

export async function getTransfers(competencia?: string): Promise<Transfer[]> {
  let q = supabase.from("transfers").select("*").order("transfer_date", { ascending: false });
  if (competencia) q = q.eq("competencia", competencia);
  const { data, error } = await q.limit(200);
  if (error) throw error;
  return (data ?? []) as Transfer[];
}

export async function createTransfer(t: TransferInsert): Promise<void> {
  const v = parseOrThrow(TransferSchema, t);
  const { error } = await supabase.from("transfers").insert(v);
  if (error) throw error;
}

export async function deleteTransfer(id: string): Promise<void> {
  const { error } = await supabase.from("transfers").delete().eq("id", id);
  if (error) throw error;
}

// ════════════════════════════════════════════════════════════
// TOTAIS MENSAIS (saldo acumulado, dashboard, relatórios)
// ════════════════════════════════════════════════════════════

export async function getMonthlyTotals(from?: string, to?: string): Promise<MonthlyTotals[]> {
  const { data, error } = await supabase.rpc("get_monthly_totals", { p_from: from ?? null, p_to: to ?? null });
  if (error) throw error;
  return ((data ?? []) as MonthlyTotals[]).map((r) => ({
    competencia: r.competencia,
    income_total: Number(r.income_total), income_received: Number(r.income_received),
    expense_total: Number(r.expense_total), expense_paid: Number(r.expense_paid),
  }));
}

/** Pares (fixo, mês) já lançados num intervalo — a projeção soma só os fixos que ainda não viraram lançamento. */
export async function getMaterializedTemplateMonths(from: string, to: string): Promise<Set<string>> {
  const [inc, exp, skips] = await Promise.all([
    supabase.from("income_entries").select("template_id, competencia").not("template_id", "is", null).gte("competencia", from).lte("competencia", to),
    supabase.from("expense_entries").select("template_id, competencia").not("template_id", "is", null).gte("competencia", from).lte("competencia", to),
    supabase.from("template_skips").select("template_id, competencia").gte("competencia", from).lte("competencia", to),
  ]);
  return new Set([...(inc.data ?? []), ...(exp.data ?? []), ...(skips.data ?? [])].map((r) => `${r.template_id}|${r.competencia}`));
}

// ════════════════════════════════════════════════════════════
// CARTÕES DE CRÉDITO
// ════════════════════════════════════════════════════════════

export async function getCreditCards(): Promise<CreditCard[]> {
  const { data, error } = await supabase.from("credit_cards").select("*").order("name", { ascending: true });
  if (error) throw error;
  return (data ?? []) as CreditCard[];
}

export async function createCreditCard(card: CreditCardInsert): Promise<CreditCard> {
  const v = parseOrThrow(CreditCardInsertSchema, card);
  const { data, error } = await supabase.from("credit_cards").insert(v).select().single();
  if (error) throw error;
  return data as CreditCard;
}

export async function updateCreditCard(id: string, updates: Partial<CreditCardInsert>): Promise<void> {
  const v = parseOrThrow(CreditCardUpdateSchema, updates);
  const { error } = await supabase.from("credit_cards").update(v).eq("id", id);
  if (error) throw error;
}

export async function deleteCreditCard(id: string): Promise<void> {
  const { error } = await supabase.from("credit_cards").delete().eq("id", id);
  if (error) throw error;
}

/** Paga a fatura do mês: marca todas as compras pendentes do cartão como pagas. */
export async function payCardInvoice(cardId: string, competencia: string): Promise<void> {
  const { error } = await supabase.from("expense_entries").update({ status: "Pago" })
    .eq("credit_card_id", cardId).eq("competencia", competencia).neq("status", "Pago");
  if (error) throw error;
}

// ════════════════════════════════════════════════════════════
// ORÇAMENTO POR CATEGORIA (envelopes)
// ════════════════════════════════════════════════════════════

async function getBudgetSettingId(competencia: string): Promise<string | null> {
  const { data } = await supabase.from("budget_settings").select("id").eq("competencia", competencia).maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

async function ensureBudgetSetting(competencia: string): Promise<string> {
  const existing = await getBudgetSettingId(competencia);
  if (existing) return existing;
  const { data, error } = await supabase.from("budget_settings")
    .insert({ competencia, variable_expense_limit: null }).select("id").single();
  if (error) throw error;
  return data.id as string;
}

export async function getBudget(competencia: string): Promise<BudgetCategory[]> {
  const id = await getBudgetSettingId(competencia);
  if (!id) return [];
  const { data, error } = await supabase.from("budget_categories").select("*")
    .eq("budget_setting_id", id).order("category_name", { ascending: true });
  if (error) throw error;
  return (data ?? []) as BudgetCategory[];
}

export async function upsertBudgetCategory(competencia: string, category_name: string, allocated_amount: number): Promise<void> {
  const v = parseOrThrow(BudgetCategorySchema, { category_name, allocated_amount });
  const budget_setting_id = await ensureBudgetSetting(competencia);
  const { error } = await supabase.from("budget_categories")
    .upsert({ budget_setting_id, ...v }, { onConflict: "budget_setting_id,category_name" });
  if (error) throw error;
}

export async function deleteBudgetCategory(id: string): Promise<void> {
  const { error } = await supabase.from("budget_categories").delete().eq("id", id);
  if (error) throw error;
}

/** Mês sem orçamento herda o do último mês anterior que tinha um (o orçamento "continua"). */
async function inheritBudget(competencia: string): Promise<void> {
  if (competencia < currentMonth()) return; // não reescreve o passado
  const { data: settings } = await supabase.from("budget_settings").select("id, competencia")
    .lte("competencia", competencia).order("competencia", { ascending: false }).limit(24);
  const list = (settings ?? []) as { id: string; competencia: string }[];
  const own = list.find((s) => s.competencia === competencia);
  if (own) {
    const { count } = await supabase.from("budget_categories").select("id", { count: "exact", head: true }).eq("budget_setting_id", own.id);
    if ((count ?? 0) > 0) return;
  }
  for (const s of list.filter((x) => x.competencia < competencia)) {
    const { data: cats } = await supabase.from("budget_categories").select("category_name, allocated_amount").eq("budget_setting_id", s.id);
    if (cats && cats.length > 0) {
      const id = own?.id ?? (await ensureBudgetSetting(competencia));
      await supabase.from("budget_categories").upsert(
        cats.map((c) => ({ budget_setting_id: id, category_name: c.category_name, allocated_amount: c.allocated_amount })),
        { onConflict: "budget_setting_id,category_name", ignoreDuplicates: true }
      );
      return;
    }
  }
}

// ════════════════════════════════════════════════════════════
// METAS / CAIXINHAS
// ════════════════════════════════════════════════════════════

export async function getGoals(): Promise<{ goals: Goal[]; contributions: GoalContribution[] }> {
  const [g, c] = await Promise.all([
    supabase.from("goals").select("*").order("created_at", { ascending: true }),
    supabase.from("goal_contributions").select("*").order("contribution_date", { ascending: false }),
  ]);
  if (g.error) throw g.error;
  if (c.error) throw c.error;
  return { goals: (g.data ?? []) as Goal[], contributions: (c.data ?? []) as GoalContribution[] };
}

export async function createGoal(goal: GoalInsert): Promise<void> {
  const v = parseOrThrow(GoalSchema, goal);
  const { error } = await supabase.from("goals").insert(v);
  if (error) throw error;
}

export async function updateGoal(id: string, patch: Partial<GoalInsert>): Promise<void> {
  const v = parseOrThrow(GoalSchema.partial(), patch);
  const { error } = await supabase.from("goals").update(v).eq("id", id);
  if (error) throw error;
}

export async function deleteGoal(id: string): Promise<void> {
  const { error } = await supabase.from("goals").delete().eq("id", id);
  if (error) throw error;
}

export async function addContribution(c: ContributionInsert): Promise<void> {
  const v = parseOrThrow(GoalContributionSchema, c);
  const { error } = await supabase.from("goal_contributions").insert(v);
  if (error) throw error;
}

export async function deleteContribution(id: string): Promise<void> {
  const { error } = await supabase.from("goal_contributions").delete().eq("id", id);
  if (error) throw error;
}

// ════════════════════════════════════════════════════════════
// PRIMEIRO ACESSO (categorias + conta padrão)
// ════════════════════════════════════════════════════════════

let setupPromise: Promise<void> | null = null;

/**
 * Garante que a conta tem categorias e uma conta padrão. Roda uma vez por
 * sessão; também incorpora categorias que já estavam em uso nos lançamentos.
 */
export function ensureUserSetup(): Promise<void> {
  if (!setupPromise) {
    setupPromise = doUserSetup().catch((e) => { setupPromise = null; throw e; });
  }
  return setupPromise;
}

async function doUserSetup(): Promise<void> {
  const [cats, accs] = await Promise.all([
    supabase.from("categories").select("id", { count: "exact", head: true }),
    supabase.from("accounts").select("id", { count: "exact", head: true }),
  ]);
  if (cats.error) throw cats.error;

  if ((cats.count ?? 0) === 0) {
    const [inc, exp] = await Promise.all([
      supabase.from("income_entries").select("category"),
      supabase.from("expense_entries").select("category"),
    ]);
    const rows = DEFAULT_CATEGORIES.map((c, i) => ({ ...c, sort_order: i }));
    const known = new Set(rows.map((r) => `${r.kind}|${r.name}`));
    const extra = [
      ...((inc.data ?? []) as { category: string }[]).map((r) => ({ kind: "receita" as const, name: r.category })),
      ...((exp.data ?? []) as { category: string }[]).map((r) => ({ kind: "despesa" as const, name: r.category })),
    ];
    for (const e of extra) {
      const k = `${e.kind}|${e.name}`;
      if (known.has(k)) continue;
      known.add(k);
      rows.push({ kind: e.kind, name: e.name, color: "#71717a", icon: "tag", sort_order: rows.length });
    }
    const { error } = await supabase.from("categories").upsert(rows, { onConflict: "user_id,kind,name", ignoreDuplicates: true });
    if (error) throw error;
  }

  if (!accs.error && (accs.count ?? 0) === 0) {
    await supabase.from("accounts").insert({ name: "Conta principal", kind: "corrente", initial_balance: 0, color: "#06b6d4", is_default: true });
  }
}

// ════════════════════════════════════════════════════════════
// EMPRÉSTIMOS PESSOAIS (dinheiro emprestado a alguém, recebido em parcelas)
// ════════════════════════════════════════════════════════════

export interface CreateLoanPayload {
  debtor_name: string;
  description: string | null;
  installment_amount: number;
  total_installments: number;
  due_day: number | null;
}

export async function createLoan(payload: CreateLoanPayload, competencia: string): Promise<void> {
  const v = parseOrThrow(CreateLoanPayloadSchema, payload);
  const { data: loan, error: e1 } = await supabase.from("personal_loans").insert({
    debtor_name: v.debtor_name, description: v.description,
    installment_amount: v.installment_amount, total_installments: v.total_installments,
    remaining_installments: v.total_installments, due_day: v.due_day,
    status: "Ativo", start_competencia: competencia,
  }).select().single<PersonalLoan>();
  if (e1) throw e1;

  const { error: e2 } = await supabase.from("income_entries").insert({
    competencia, description: loan.debtor_name, category: "Empréstimo", type: "Variável",
    amount: loan.installment_amount, due_day: loan.due_day, status: "Pendente", loan_id: loan.id,
  });
  if (e2) throw e2;
}

/** Marca a parcela como recebida, desconta do empréstimo e gera a do mês seguinte. */
export async function receiveInstallment(entryId: string, loanId: string, currentCompetencia: string): Promise<void> {
  const { error: e1 } = await supabase.from("income_entries").update({ status: "Recebido" }).eq("id", entryId);
  if (e1) throw e1;

  const { data: loan, error: e2 } = await supabase.from("personal_loans").select("*").eq("id", loanId).single<PersonalLoan>();
  if (e2) throw e2;

  const newRemaining = Math.max(0, loan.remaining_installments - 1);
  const { error: e3 } = await supabase.from("personal_loans")
    .update({ remaining_installments: newRemaining, status: newRemaining === 0 ? "Quitado" : "Ativo" })
    .eq("id", loanId);
  if (e3) throw e3;

  if (newRemaining > 0) {
    const nextComp = shiftMonth(currentCompetencia, 1);
    const { data: existing } = await supabase.from("income_entries").select("id")
      .eq("loan_id", loanId).eq("competencia", nextComp).maybeSingle();
    if (!existing) {
      const { error: e4 } = await supabase.from("income_entries").insert({
        competencia: nextComp, description: loan.debtor_name, category: "Empréstimo", type: "Variável",
        amount: loan.installment_amount, due_day: loan.due_day, status: "Pendente", loan_id: loanId,
      });
      if (e4) throw e4;
    }
  }
}

// ════════════════════════════════════════════════════════════
// DÍVIDAS (quem me deve / a quem eu devo)
// Cada pagamento vira um lançamento JÁ realizado, para o saldo bater.
// ════════════════════════════════════════════════════════════

export type DebtInsert = z.infer<typeof DebtSchema>;

function monthOf(dateIso: string): string {
  return `${dateIso.slice(0, 7)}-01`;
}

async function createRealizedEntry(opts: {
  kind: Kind; dateIso: string; description: string; amount: number; accountId: string | null;
}): Promise<string> {
  const base = {
    competencia: monthOf(opts.dateIso), description: opts.description.slice(0, 200), category: "Empréstimo",
    type: "Variável" as const, amount: opts.amount, due_day: Number(opts.dateIso.slice(8, 10)),
    account_id: opts.accountId,
  };
  if (opts.kind === "receita") return (await createIncome({ ...base, status: "Recebido" })).id;
  return (await createExpense({ ...base, status: "Pago", payment_method: "Pix" })).id;
}

export async function getDebts(): Promise<{ debts: Debt[]; payments: DebtPayment[]; installments: DebtInstallment[] }> {
  const cols = "id, debt_id, competencia, amount, status, installment_number, installment_total, due_day";
  const [d, p, inc, exp] = await Promise.all([
    supabase.from("debts").select("*").order("settled").order("debt_date", { ascending: false }),
    supabase.from("debt_payments").select("*").order("paid_on", { ascending: false }),
    supabase.from("income_entries").select(cols).not("debt_id", "is", null),
    supabase.from("expense_entries").select(cols).not("debt_id", "is", null),
  ]);
  if (d.error) throw d.error;
  if (p.error) throw p.error;
  // Sem a migração 016 (coluna debt_id) as parcelas simplesmente não existem ainda.
  type Row = { id: string; debt_id: string; competencia: string; amount: number; status: string; installment_number: number | null; installment_total: number | null; due_day: number | null };
  const map = (rows: Row[] | null, kind: Kind): DebtInstallment[] => (rows ?? []).map((r) => ({
    id: r.id, kind, debt_id: r.debt_id, competencia: r.competencia, amount: Number(r.amount),
    done: r.status === (kind === "receita" ? "Recebido" : "Pago"),
    installment_number: r.installment_number, installment_total: r.installment_total, due_day: r.due_day,
  }));
  const installments = [
    ...(inc.error ? [] : map(inc.data as Row[] | null, "receita")),
    ...(exp.error ? [] : map(exp.data as Row[] | null, "despesa")),
  ];
  return { debts: (d.data ?? []) as Debt[], payments: (p.data ?? []) as DebtPayment[], installments };
}

/** Marca uma parcela de dívida como paga/recebida (ou desfaz). */
export async function setDebtParcelDone(parcel: DebtInstallment, done: boolean): Promise<void> {
  if (parcel.kind === "receita") return updateIncome(parcel.id, { status: done ? "Recebido" : "Pendente" });
  return updateExpense(parcel.id, { status: done ? "Pago" : "Pendente" });
}

export interface DebtSchedule {
  /** Mês da 1ª parcela (yyyy-MM-01). */
  firstMonth: string;
  /** Dia de vencimento das parcelas. */
  day: number | null;
}

/**
 * Cria a dívida. `moveMoney` = o dinheiro mexeu na conta agora
 * (emprestei → sai como despesa; peguei emprestado → entra como receita).
 */
export async function createDebt(input: DebtInsert, moveMoney: boolean, accountId: string | null, schedule?: DebtSchedule): Promise<void> {
  const v = parseOrThrow(DebtSchema, input);
  const n = v.installments ?? 1;
  const { data, error } = await supabase.from("debts").insert(n > 1 ? v : { ...v, installments: undefined }).select().single<Debt>();
  if (error) throw error;
  if (n > 1 && schedule) {
    try {
      await createDebtParcels(data, n, schedule, accountId);
    } catch (e) {
      await supabase.from("debts").delete().eq("id", data.id);
      throw e;
    }
  }
  if (!moveMoney) return;
  try {
    const receber = v.direction === "a_receber";
    const id = await createRealizedEntry({
      kind: receber ? "despesa" : "receita", dateIso: v.debt_date, amount: v.amount, accountId,
      description: receber ? `Emprestei a ${v.person}` : `Empréstimo de ${v.person}`,
    });
    const { error: e2 } = await supabase.from("debts")
      .update(receber ? { origin_expense_id: id } : { origin_income_id: id }).eq("id", data.id);
    if (e2) throw e2;
  } catch (e) {
    await supabase.from("debts").delete().eq("id", data.id);
    throw e;
  }
}

/** Empréstimos parcelados antigos (personal_loans) ainda ativos. */
export async function getActiveLoans(): Promise<PersonalLoan[]> {
  const { data, error } = await supabase.from("personal_loans").select("*").eq("status", "Ativo").order("created_at");
  if (error) throw error;
  return (data ?? []) as PersonalLoan[];
}

/** Gera as N parcelas pendentes (receita se me devem, despesa se eu devo), uma por mês. */
async function createDebtParcels(debt: Debt, n: number, schedule: DebtSchedule, accountId: string | null): Promise<void> {
  const amounts = splitInstallments(Number(debt.amount), n);
  const label = debt.description ? `${debt.person} · ${debt.description}` : debt.person;
  const receber = debt.direction === "a_receber";
  const rows = amounts.map((amount, i) => ({
    competencia: shiftMonth(schedule.firstMonth, i),
    description: label.slice(0, 200), category: "Empréstimo", type: "Variável" as const,
    amount, due_day: schedule.day, account_id: accountId,
    debt_id: debt.id, installment_number: i + 1, installment_total: n,
  }));
  if (receber) {
    const validated = rows.map((r) => parseOrThrow(IncomeEntryInsertSchema, { ...r, status: "Pendente" }));
    const { error } = await supabase.from("income_entries").insert(validated);
    if (error) throw error;
  } else {
    const validated = rows.map((r) => parseOrThrow(ExpenseEntryInsertSchema, { ...r, status: "Pendente", payment_method: "Pix" }));
    const { error } = await supabase.from("expense_entries").insert(validated);
    if (error) throw error;
  }
}

export async function updateDebt(id: string, patch: Partial<DebtInsert>): Promise<void> {
  const v = parseOrThrow(DebtUpdateSchema, patch);
  const { error } = await supabase.from("debts").update(v).eq("id", id);
  if (error) throw error;
}

/** Apaga a dívida, os pagamentos e os lançamentos gerados por ela. */
export async function deleteDebt(debt: Debt, payments: DebtPayment[]): Promise<void> {
  const mine = payments.filter((p) => p.debt_id === debt.id);
  const incomeIds = [debt.origin_income_id, ...mine.map((p) => p.income_entry_id)].filter(Boolean) as string[];
  const expenseIds = [debt.origin_expense_id, ...mine.map((p) => p.expense_entry_id)].filter(Boolean) as string[];
  const { error } = await supabase.from("debts").delete().eq("id", debt.id);
  if (error) throw error;
  if (incomeIds.length) await supabase.from("income_entries").delete().in("id", incomeIds);
  if (expenseIds.length) await supabase.from("expense_entries").delete().in("id", expenseIds);
}

/** Registra um pagamento (parcial ou total). Quita sozinho quando chega no total. */
export async function addDebtPayment(debt: Debt, paidSoFar: number, input: z.infer<typeof DebtPaymentSchema>, accountId: string | null): Promise<void> {
  const v = parseOrThrow(DebtPaymentSchema, input);
  const receber = debt.direction === "a_receber";
  const entryId = await createRealizedEntry({
    kind: receber ? "receita" : "despesa", dateIso: v.paid_on, amount: v.amount, accountId,
    description: receber ? `${debt.person} pagou${debt.description ? ` · ${debt.description}` : ""}` : `Paguei ${debt.person}${debt.description ? ` · ${debt.description}` : ""}`,
  });
  const { error } = await supabase.from("debt_payments").insert({
    ...v, ...(receber ? { income_entry_id: entryId } : { expense_entry_id: entryId }),
  });
  if (error) {
    await supabase.from(receber ? "income_entries" : "expense_entries").delete().eq("id", entryId);
    throw error;
  }
  if (paidSoFar + v.amount >= Number(debt.amount) - 0.005) {
    await supabase.from("debts").update({ settled: true }).eq("id", debt.id);
  }
}

export async function deleteDebtPayment(p: DebtPayment): Promise<void> {
  const { error } = await supabase.from("debt_payments").delete().eq("id", p.id);
  if (error) throw error;
  if (p.income_entry_id) await supabase.from("income_entries").delete().eq("id", p.income_entry_id);
  if (p.expense_entry_id) await supabase.from("expense_entries").delete().eq("id", p.expense_entry_id);
  await supabase.from("debts").update({ settled: false }).eq("id", p.debt_id);
}

// ════════════════════════════════════════════════════════════
// PENDÊNCIAS ATRASADAS (meses anteriores ao atual)
// ════════════════════════════════════════════════════════════

export async function getOverdueLancamentos(beforeMonth: string): Promise<Lancamento[]> {
  const [inc, exp] = await Promise.all([
    supabase.from("income_entries").select("*").lt("competencia", beforeMonth).eq("status", "Pendente")
      .order("competencia", { ascending: false }).limit(50),
    supabase.from("expense_entries").select("*").lt("competencia", beforeMonth).neq("status", "Pago")
      .order("competencia", { ascending: false }).limit(50),
  ]);
  if (inc.error) throw inc.error;
  if (exp.error) throw exp.error;
  return [
    ...((inc.data ?? []) as IncomeEntry[]).map(incomeToLancamento),
    ...((exp.data ?? []) as ExpenseEntry[]).map(expenseToLancamento),
  ].sort((a, b) => a.competencia.localeCompare(b.competencia) || sortLancamentos(a, b));
}

// ════════════════════════════════════════════════════════════
// IMPORTAÇÃO OFX (dedup por external_id / FITID)
// ════════════════════════════════════════════════════════════

const OFX_CHUNK = 100; // mantém a URL do filtro .in() curta e os inserts leves

async function existingExternalIds(table: "expense_entries" | "income_entries", ids: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (let i = 0; i < ids.length; i += OFX_CHUNK) {
    const { data, error } = await supabase.from(table).select("external_id").in("external_id", ids.slice(i, i + OFX_CHUNK));
    if (error) throw error;
    for (const r of (data ?? []) as { external_id: string | null }[]) if (r.external_id) found.add(r.external_id);
  }
  return found;
}

/** Remove o que já existe no banco e repetições dentro do próprio arquivo. */
async function newRowsOnly<T extends { external_id?: string | null }>(table: "expense_entries" | "income_entries", rows: T[]): Promise<T[]> {
  const existing = await existingExternalIds(table, [...new Set(rows.map((r) => r.external_id).filter((x): x is string => !!x))]);
  const seen = new Set<string>();
  return rows.filter((r) => {
    if (!r.external_id) return true;
    if (existing.has(r.external_id) || seen.has(r.external_id)) return false;
    seen.add(r.external_id);
    return true;
  });
}

async function insertChunked(table: "expense_entries" | "income_entries", rows: object[]): Promise<void> {
  for (let i = 0; i < rows.length; i += OFX_CHUNK) {
    const { error } = await supabase.from(table).insert(rows.slice(i, i + OFX_CHUNK));
    if (error) throw error;
  }
}

export async function bulkInsertExpenses(rows: ExpenseInsert[]): Promise<number> {
  if (rows.length === 0) return 0;
  const validated = rows.map((r) => parseOrThrow(ExpenseEntryInsertSchema, r));
  const toInsert = await newRowsOnly("expense_entries", validated);
  await insertChunked("expense_entries", toInsert);
  return toInsert.length;
}

export async function bulkInsertIncomes(rows: IncomeInsert[]): Promise<number> {
  if (rows.length === 0) return 0;
  const validated = rows.map((r) => parseOrThrow(IncomeEntryInsertSchema, r));
  const toInsert = await newRowsOnly("income_entries", validated);
  await insertChunked("income_entries", toInsert);
  return toInsert.length;
}
