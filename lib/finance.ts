// ============================================================
// Domínio financeiro — tipos e cálculos PUROS (sem Supabase).
// ============================================================

export type Kind = "receita" | "despesa";

export type IncomeStatus = "Pendente" | "Recebido";
export type ExpenseStatus = "Pendente" | "Pago" | "Aguardando";
export type EntryType = "Fixo" | "Variável";
export type PaymentMethod = "Dinheiro" | "Pix" | "Débito" | "Cartão de Crédito";
export type LoanStatus = "Ativo" | "Quitado";
export type AccountKind = "corrente" | "poupanca" | "carteira" | "investimento" | "outro";

export const PAYMENT_METHODS: PaymentMethod[] = ["Pix", "Débito", "Cartão de Crédito", "Dinheiro"];

export const ACCOUNT_KINDS: { value: AccountKind; label: string }[] = [
  { value: "corrente",     label: "Conta corrente" },
  { value: "poupanca",     label: "Poupança" },
  { value: "carteira",     label: "Carteira / dinheiro" },
  { value: "investimento", label: "Investimento" },
  { value: "outro",        label: "Outro" },
];

// ── Linhas do banco ──────────────────────────────────────────

export interface PersonalLoan {
  id: string;
  debtor_name: string;
  description: string | null;
  installment_amount: number;
  total_installments: number;
  remaining_installments: number;
  due_day: number | null;
  status: LoanStatus;
  start_competencia: string;
  created_at: string;
  updated_at: string;
}

export interface IncomeEntry {
  id: string;
  competencia: string;
  description: string;
  category: string;
  type: EntryType;
  amount: number;
  due_day: number | null;
  due_description: string | null;
  status: IncomeStatus;
  account_id: string | null;
  template_id: string | null;
  loan_id: string | null;
  debt_id?: string | null;
  installment_number?: number | null;
  installment_total?: number | null;
  external_id: string | null;
  personal_loans?: PersonalLoan | null;
  created_at: string;
  updated_at: string;
}

export interface ExpenseEntry {
  id: string;
  competencia: string;
  description: string;
  category: string;
  type: EntryType;
  amount: number;
  due_day: number | null;
  payment_method: PaymentMethod;
  status: ExpenseStatus;
  credit_card_id: string | null;
  account_id: string | null;
  template_id: string | null;
  purchase_id: string | null;
  installment_number: number | null;
  installment_total: number | null;
  debt_id?: string | null;
  external_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface Category {
  id: string;
  kind: Kind;
  name: string;
  color: string;
  icon: string;
  sort_order: number;
  archived: boolean;
}

export interface Account {
  id: string;
  name: string;
  kind: AccountKind;
  initial_balance: number;
  color: string;
  is_default: boolean;
  archived: boolean;
  sort_order: number;
}

export interface Transfer {
  id: string;
  from_account_id: string;
  to_account_id: string;
  amount: number;
  transfer_date: string;
  competencia: string;
  description: string | null;
}

export interface CreditCard {
  id: string;
  name: string;
  limit_amount: number;
  closing_day: number | null;
  due_day: number | null;
  created_at: string;
  updated_at: string;
}

export interface RecurringTemplate {
  id: string;
  kind: Kind;
  description: string;
  category: string;
  amount: number;
  day_of_month: number | null;
  payment_method: PaymentMethod | null;
  credit_card_id: string | null;
  account_id: string | null;
  start_month: string;
  end_month: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface InstallmentPurchase {
  id: string;
  description: string;
  category: string;
  total_amount: number;
  installments_count: number;
  first_month: string;
  day_of_month: number | null;
  payment_method: PaymentMethod;
  credit_card_id: string | null;
  account_id: string | null;
  created_at: string;
}

export interface Goal {
  id: string;
  name: string;
  target_amount: number;
  target_date: string | null;
  color: string;
  icon: string;
  archived: boolean;
  created_at: string;
}

export interface GoalContribution {
  id: string;
  goal_id: string;
  amount: number;
  contribution_date: string;
  note: string | null;
  created_at: string;
}

export interface BudgetCategory {
  id: string;
  budget_setting_id: string;
  category_name: string;
  allocated_amount: number;
}

export interface MonthlyTotals {
  competencia: string;
  income_total: number;
  income_received: number;
  expense_total: number;
  expense_paid: number;
}

// ── Lançamento unificado (receita OU despesa) — usado pela planilha ──

export type EntryOrigin = "avulso" | "fixo" | "parcela" | "emprestimo";

export interface Lancamento {
  id: string;
  kind: Kind;
  competencia: string;
  description: string;
  category: string;
  amount: number;
  day: number | null;
  done: boolean;              // Recebido / Pago
  status: IncomeStatus | ExpenseStatus;
  payment_method: PaymentMethod | null;
  credit_card_id: string | null;
  account_id: string | null;
  template_id: string | null;
  purchase_id: string | null;
  installment_number: number | null;
  installment_total: number | null;
  loan_id: string | null;
  loan?: PersonalLoan | null;
  debt_id: string | null;
  origin: EntryOrigin;
}

export function incomeToLancamento(i: IncomeEntry): Lancamento {
  return {
    id: i.id, kind: "receita", competencia: i.competencia, description: i.description,
    category: i.category, amount: Number(i.amount), day: i.due_day,
    done: i.status === "Recebido", status: i.status,
    payment_method: null, credit_card_id: null, account_id: i.account_id,
    template_id: i.template_id, purchase_id: null,
    installment_number: i.installment_number ?? null, installment_total: i.installment_total ?? null,
    loan_id: i.loan_id, loan: i.personal_loans ?? null, debt_id: i.debt_id ?? null,
    origin: i.loan_id || i.debt_id ? "emprestimo" : i.template_id ? "fixo" : "avulso",
  };
}

export function expenseToLancamento(e: ExpenseEntry): Lancamento {
  return {
    id: e.id, kind: "despesa", competencia: e.competencia, description: e.description,
    category: e.category, amount: Number(e.amount), day: e.due_day,
    done: e.status === "Pago", status: e.status,
    payment_method: e.payment_method, credit_card_id: e.credit_card_id, account_id: e.account_id,
    template_id: e.template_id, purchase_id: e.purchase_id,
    installment_number: e.installment_number, installment_total: e.installment_total,
    loan_id: null, debt_id: e.debt_id ?? null,
    origin: e.debt_id ? "emprestimo" : e.purchase_id ? "parcela" : e.template_id ? "fixo" : "avulso",
  };
}

// ── Resumo do mês ────────────────────────────────────────────

export interface MonthSummary {
  incomeTotal: number;
  incomeReceived: number;
  expenseTotal: number;
  expensePaid: number;
  fixedExpense: number;     // despesas de fixos + parcelas (compromissos)
  variableExpense: number;  // gastos diversos
  cardExpense: number;
  /** Receitas − despesas do mês (previsto). */
  monthResult: number;
  /** % da receita que sobra; base do semáforo de saúde. */
  savingsRate: number;
  health: "green" | "yellow" | "red";
}

export function summarizeMonth(items: Lancamento[]): MonthSummary {
  const inc = items.filter((l) => l.kind === "receita");
  const exp = items.filter((l) => l.kind === "despesa");
  const sum = (xs: Lancamento[]) => xs.reduce((s, l) => s + l.amount, 0);

  const incomeTotal = sum(inc);
  const expenseTotal = sum(exp);
  const monthResult = incomeTotal - expenseTotal;
  const savingsRate = incomeTotal > 0 ? (monthResult / incomeTotal) * 100 : 0;

  return {
    incomeTotal,
    incomeReceived: sum(inc.filter((l) => l.done)),
    expenseTotal,
    expensePaid: sum(exp.filter((l) => l.done)),
    fixedExpense: sum(exp.filter((l) => l.origin === "fixo" || l.origin === "parcela")),
    variableExpense: sum(exp.filter((l) => l.origin === "avulso")),
    cardExpense: sum(exp.filter((l) => l.payment_method === "Cartão de Crédito")),
    monthResult,
    savingsRate,
    health: monthResult < 0 ? "red" : savingsRate < 20 ? "yellow" : "green",
  };
}

/** Gasto por categoria (só despesas), ordenado do maior para o menor. */
export function spendingByCategory(items: Lancamento[]): { category: string; total: number }[] {
  const map = new Map<string, number>();
  for (const l of items) {
    if (l.kind !== "despesa") continue;
    map.set(l.category, (map.get(l.category) ?? 0) + l.amount);
  }
  return [...map.entries()].map(([category, total]) => ({ category, total })).sort((a, b) => b.total - a.total);
}

// ── Saldo acumulado ──────────────────────────────────────────

/**
 * Saldo realizado no INÍCIO de `competencia`: saldos iniciais das contas +
 * tudo o que foi recebido − pago nos meses anteriores. Transferências entre
 * contas se anulam no consolidado.
 */
export function openingBalance(totals: MonthlyTotals[], initialBalances: number, competencia: string): number {
  return totals
    .filter((t) => t.competencia < competencia)
    .reduce((s, t) => s + t.income_received - t.expense_paid, initialBalances);
}

/** Saldo realizado hoje (todos os meses). */
export function currentBalance(totals: MonthlyTotals[], initialBalances: number): number {
  return totals.reduce((s, t) => s + t.income_received - t.expense_paid, initialBalances);
}

/**
 * Saldo previsto ao FIM de `competencia`: saldo de hoje + tudo o que ainda
 * está pendente (a receber − a pagar) até esse mês, inclusive atrasados.
 */
export function projectedBalanceAt(totals: MonthlyTotals[], initialBalances: number, competencia: string): number {
  const pending = totals
    .filter((t) => t.competencia <= competencia)
    .reduce((s, t) => s + (t.income_total - t.income_received) - (t.expense_total - t.expense_paid), 0);
  return currentBalance(totals, initialBalances) + pending;
}

// ── Faturas de cartão ────────────────────────────────────────

export type CardInvoiceStatus = "Vazia" | "Aberta" | "Paga";

export interface CardInvoice {
  card: CreditCard;
  competencia: string;
  total: number;
  paid: number;
  pending: number;
  entryCount: number;
  status: CardInvoiceStatus;
  limitUsedPercent: number;
  closingDate: string | null;
  dueDate: string | null;
}

/** Converte (competencia + dia) em data ISO, respeitando o último dia do mês. */
export function isoForDay(competencia: string, day: number | null, monthOffset = 0): string | null {
  if (!day) return null;
  const [y, m] = competencia.split("-").map(Number);
  if (!y || !m) return null;
  const base = new Date(Date.UTC(y, m - 1 + monthOffset, 1));
  const year = base.getUTCFullYear();
  const month = base.getUTCMonth();
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const d = Math.min(day, lastDay);
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function computeCardInvoices(cards: CreditCard[], items: Lancamento[], competencia: string): CardInvoice[] {
  return cards.map((card) => {
    const its = items.filter((l) => l.kind === "despesa" && l.credit_card_id === card.id && l.competencia === competencia);
    const total = its.reduce((s, l) => s + l.amount, 0);
    const paid = its.filter((l) => l.done).reduce((s, l) => s + l.amount, 0);
    const pending = total - paid;
    const status: CardInvoiceStatus = total === 0 ? "Vazia" : pending <= 0.005 ? "Paga" : "Aberta";
    const limitUsedPercent = card.limit_amount > 0 ? (total / card.limit_amount) * 100 : 0;
    const closingDate = isoForDay(competencia, card.closing_day, 0);
    const dueOffset = card.due_day != null && card.closing_day != null && card.due_day <= card.closing_day ? 1 : 0;
    const dueDate = isoForDay(competencia, card.due_day, dueOffset);
    return { card, competencia, total, paid, pending, entryCount: its.length, status, limitUsedPercent, closingDate, dueDate };
  });
}

// ── Orçamento por categoria (envelopes) ──────────────────────

export type EnvelopeStatus = "safe" | "warning" | "danger";

export interface BudgetEnvelope {
  category: string;
  allocated: number;
  spent: number;
  remaining: number;
  percent: number;
  status: EnvelopeStatus;
  isPulsing: boolean;
}

/** verde ≤70% · amarelo 71–90% · vermelho >90% (pulsa acima de 100%). */
export function envelopeStatus(percent: number): EnvelopeStatus {
  if (percent <= 70) return "safe";
  if (percent <= 90) return "warning";
  return "danger";
}

export function computeBudgetEnvelopes(budget: BudgetCategory[], items: Lancamento[]): BudgetEnvelope[] {
  return budget
    .map((b) => {
      const allocated = Number(b.allocated_amount);
      const spent = items
        .filter((l) => l.kind === "despesa" && l.category === b.category_name)
        .reduce((s, l) => s + l.amount, 0);
      const percent = allocated > 0 ? (spent / allocated) * 100 : spent > 0 ? 100 : 0;
      return {
        category: b.category_name, allocated, spent, remaining: allocated - spent, percent,
        status: envelopeStatus(percent), isPulsing: percent > 100,
      };
    })
    .sort((a, b) => b.percent - a.percent);
}

// ── Recorrência ──────────────────────────────────────────────

/** O fixo vale para esta competência? */
export function templateAppliesTo(t: RecurringTemplate, competencia: string): boolean {
  return t.active && t.start_month <= competencia && (t.end_month == null || t.end_month >= competencia);
}

/** Valor mensal somado dos fixos ativos numa competência, por tipo. */
export function templatesTotal(templates: RecurringTemplate[], competencia: string, kind: Kind): number {
  return templates
    .filter((t) => t.kind === kind && templateAppliesTo(t, competencia))
    .reduce((s, t) => s + Number(t.amount), 0);
}

// ── Compras parceladas ───────────────────────────────────────

/** Divide o total em N parcelas (centavos exatos; a última absorve o arredondamento). */
export function splitInstallments(total: number, count: number): number[] {
  if (count <= 0 || total <= 0) return [];
  const base = Math.floor((total / count) * 100) / 100;
  const out: number[] = [];
  let allocated = 0;
  for (let i = 1; i <= count; i++) {
    const amount = i === count ? Math.round((total - allocated) * 100) / 100 : base;
    allocated = Math.round((allocated + amount) * 100) / 100;
    out.push(amount);
  }
  return out;
}

// ── Metas ────────────────────────────────────────────────────

export interface GoalProgress {
  saved: number;
  percent: number;
  remaining: number;
  /** Quanto guardar por mês para chegar no prazo (null sem prazo ou já atingida). */
  monthlyNeeded: number | null;
  monthsLeft: number | null;
}

export function goalProgress(goal: Goal, contributions: GoalContribution[], today = new Date()): GoalProgress {
  const saved = contributions.filter((c) => c.goal_id === goal.id).reduce((s, c) => s + Number(c.amount), 0);
  const target = Number(goal.target_amount);
  const remaining = Math.max(0, target - saved);
  const percent = target > 0 ? Math.min(100, (saved / target) * 100) : 0;
  let monthsLeft: number | null = null;
  let monthlyNeeded: number | null = null;
  if (goal.target_date) {
    const [y, m] = goal.target_date.split("-").map(Number);
    monthsLeft = Math.max(1, (y - today.getFullYear()) * 12 + (m - 1 - today.getMonth()) + 1);
    monthlyNeeded = remaining > 0 ? remaining / monthsLeft : null;
  }
  return { saved, percent, remaining, monthlyNeeded, monthsLeft };
}

// ── Dívidas (quem me deve / a quem eu devo) ──────────────────

export type DebtDirection = "a_receber" | "a_pagar";

export interface Debt {
  id: string;
  user_id: string | null;
  direction: DebtDirection;
  person: string;
  description: string | null;
  amount: number;
  debt_date: string;
  due_date: string | null;
  settled: boolean;
  installments: number;
  origin_income_id: string | null;
  origin_expense_id: string | null;
  created_at: string;
}

export interface DebtPayment {
  id: string;
  debt_id: string;
  amount: number;
  paid_on: string;
  note: string | null;
  income_entry_id: string | null;
  expense_entry_id: string | null;
}

/** Parcela de dívida (lançamento com debt_id). */
export interface DebtInstallment {
  id: string;
  kind: Kind;
  debt_id: string;
  competencia: string;
  amount: number;
  done: boolean;
  installment_number: number | null;
  installment_total: number | null;
  due_day: number | null;
}

export interface DebtStatus {
  paid: number;
  remaining: number;
  percent: number;
  overdue: boolean;
  /** Parcelas (se a dívida for parcelada). */
  parcels: DebtInstallment[];
  paidParcels: number;
  nextParcel: DebtInstallment | null;
}

export function debtStatus(debt: Debt, payments: DebtPayment[], installments: DebtInstallment[] = [], today = new Date()): DebtStatus {
  const parcels = installments.filter((p) => p.debt_id === debt.id)
    .sort((a, b) => a.competencia.localeCompare(b.competencia) || (a.installment_number ?? 0) - (b.installment_number ?? 0));
  const paidParcels = parcels.filter((p) => p.done);
  const paid = payments.filter((p) => p.debt_id === debt.id).reduce((s, p) => s + Number(p.amount), 0)
    + paidParcels.reduce((s, p) => s + Number(p.amount), 0);
  const nextParcel = parcels.find((p) => !p.done) ?? null;
  const total = Number(debt.amount);
  const remaining = debt.settled ? 0 : Math.max(0, Math.round((total - paid) * 100) / 100);
  const percent = total > 0 ? Math.min(100, (paid / total) * 100) : 0;
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const thisMonth = todayStr.slice(0, 7) + "-01";
  const parcelLate = !!nextParcel && (nextParcel.competencia < thisMonth
    || (nextParcel.competencia === thisMonth && nextParcel.due_day != null && nextParcel.due_day < today.getDate()));
  const overdue = remaining > 0 && ((!!debt.due_date && debt.due_date < todayStr) || parcelLate);
  return { paid, remaining, percent: debt.settled ? 100 : percent, overdue, parcels, paidParcels: paidParcels.length, nextParcel };
}

/** Saldo por pessoa: quanto ela me deve (positivo) ou eu devo a ela (negativo). */
export function debtsByPerson(debts: Debt[], payments: DebtPayment[], installments: DebtInstallment[] = []): { person: string; aReceber: number; aPagar: number; net: number; open: number }[] {
  const map = new Map<string, { person: string; aReceber: number; aPagar: number; net: number; open: number }>();
  for (const d of debts) {
    const key = d.person.trim().toLowerCase();
    const row = map.get(key) ?? { person: d.person.trim(), aReceber: 0, aPagar: 0, net: 0, open: 0 };
    const { remaining } = debtStatus(d, payments, installments);
    if (d.direction === "a_receber") row.aReceber += remaining; else row.aPagar += remaining;
    if (remaining > 0) row.open += 1;
    row.net = row.aReceber - row.aPagar;
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
}

// ── Categorias padrão (seed de novas contas) ─────────────────

export const DEFAULT_CATEGORIES: { kind: Kind; name: string; color: string; icon: string }[] = [
  { kind: "despesa", name: "Moradia",      color: "#f97316", icon: "home" },
  { kind: "despesa", name: "Mercado",      color: "#10b981", icon: "shopping-cart" },
  { kind: "despesa", name: "Alimentação",  color: "#f59e0b", icon: "utensils" },
  { kind: "despesa", name: "Transporte",   color: "#3b82f6", icon: "car" },
  { kind: "despesa", name: "Saúde",        color: "#ef4444", icon: "heart-pulse" },
  { kind: "despesa", name: "Contas",       color: "#eab308", icon: "receipt" },
  { kind: "despesa", name: "Assinatura",   color: "#8b5cf6", icon: "repeat" },
  { kind: "despesa", name: "Cartão",       color: "#ec4899", icon: "credit-card" },
  { kind: "despesa", name: "Lazer",        color: "#06b6d4", icon: "gamepad" },
  { kind: "despesa", name: "Educação",     color: "#6366f1", icon: "graduation-cap" },
  { kind: "despesa", name: "Compras",      color: "#d946ef", icon: "shopping-bag" },
  { kind: "despesa", name: "Parcela",      color: "#a855f7", icon: "layers" },
  { kind: "despesa", name: "Empréstimo",   color: "#f97316", icon: "handshake" },
  { kind: "despesa", name: "Outro",        color: "#71717a", icon: "tag" },
  { kind: "receita", name: "Salário",      color: "#10b981", icon: "briefcase" },
  { kind: "receita", name: "Freelance",    color: "#8b5cf6", icon: "laptop" },
  { kind: "receita", name: "Benefício",    color: "#06b6d4", icon: "gift" },
  { kind: "receita", name: "Transporte",   color: "#3b82f6", icon: "car" },
  { kind: "receita", name: "Investimentos",color: "#f59e0b", icon: "trending-up" },
  { kind: "receita", name: "Empréstimo",   color: "#f97316", icon: "handshake" },
  { kind: "receita", name: "Outro",        color: "#71717a", icon: "tag" },
];

export const PALETTE = [
  "#06b6d4", "#10b981", "#8b5cf6", "#f97316", "#f59e0b", "#ef4444",
  "#3b82f6", "#ec4899", "#6366f1", "#14b8a6", "#eab308", "#71717a",
];
