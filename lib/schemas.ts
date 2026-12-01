import { z } from "zod";

/**
 * Validação de runtime para os pontos de escrita alimentados por input do
 * usuário (formulários, importação OFX). Espelha as CHECK constraints do
 * banco — a defesa real já está lá (RLS + constraints); isto só antecipa o
 * erro com uma mensagem legível antes do round-trip ao Postgres.
 * Schemas `.strict()` bloqueiam mass assignment (campos extras são rejeitados).
 */

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (esperado AAAA-MM-DD)");
const dayOfMonth = z.number().int().min(1, "Dia entre 1 e 31").max(31, "Dia entre 1 e 31");
const money = z.number().finite().nonnegative("Valor não pode ser negativo").max(99_999_999, "Valor muito alto");
const moneyPositive = z.number().finite().positive("Valor deve ser maior que zero").max(99_999_999, "Valor muito alto");
const shortText = (max: number) => z.string().trim().min(1, "Campo obrigatório").max(max);
const uuid = z.string().uuid();
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Cor inválida");
const paymentMethod = z.enum(["Dinheiro", "Pix", "Débito", "Cartão de Crédito"]);
const kind = z.enum(["receita", "despesa"]);

function parseOrThrow<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new Error(result.error.issues.map((i) => i.message).join("; "));
  }
  return result.data;
}

// ── Receitas ──────────────────────────────────────────────────

export const IncomeEntryInsertSchema = z.object({
  competencia: dateStr,
  description: shortText(200),
  category: shortText(60),
  type: z.enum(["Fixo", "Variável"]),
  amount: money,
  due_day: dayOfMonth.nullable(),
  due_description: z.string().max(100).nullable().optional(),
  status: z.enum(["Pendente", "Recebido"]),
  account_id: uuid.nullable().optional(),
  template_id: uuid.nullable().optional(),
  loan_id: uuid.nullable().optional(),
  debt_id: uuid.nullable().optional(),
  installment_number: z.number().int().positive().nullable().optional(),
  installment_total: z.number().int().positive().nullable().optional(),
  external_id: z.string().max(200).nullable().optional(),
}).strict();
export const IncomeEntryUpdateSchema = IncomeEntryInsertSchema.partial();

// ── Despesas ──────────────────────────────────────────────────

export const ExpenseEntryInsertSchema = z.object({
  competencia: dateStr,
  description: shortText(200),
  category: shortText(60),
  type: z.enum(["Fixo", "Variável"]),
  amount: money,
  due_day: dayOfMonth.nullable(),
  payment_method: paymentMethod,
  status: z.enum(["Pendente", "Pago", "Aguardando"]),
  credit_card_id: uuid.nullable().optional(),
  account_id: uuid.nullable().optional(),
  template_id: uuid.nullable().optional(),
  purchase_id: uuid.nullable().optional(),
  installment_number: z.number().int().positive().nullable().optional(),
  installment_total: z.number().int().positive().nullable().optional(),
  debt_id: uuid.nullable().optional(),
  external_id: z.string().max(200).nullable().optional(),
}).strict();
export const ExpenseEntryUpdateSchema = ExpenseEntryInsertSchema.partial();

// ── Fixos (modelos recorrentes) ──────────────────────────────

export const RecurringTemplateSchema = z.object({
  kind,
  description: shortText(200),
  category: shortText(60),
  amount: money,
  day_of_month: dayOfMonth.nullable(),
  payment_method: paymentMethod.nullable(),
  credit_card_id: uuid.nullable(),
  account_id: uuid.nullable(),
  start_month: dateStr,
  end_month: dateStr.nullable(),
  active: z.boolean(),
}).strict().refine((t) => !t.end_month || t.end_month >= t.start_month, {
  message: "O mês final não pode ser antes do inicial",
});
export const RecurringTemplateUpdateSchema = z.object({
  kind,
  description: shortText(200),
  category: shortText(60),
  amount: money,
  day_of_month: dayOfMonth.nullable(),
  payment_method: paymentMethod.nullable(),
  credit_card_id: uuid.nullable(),
  account_id: uuid.nullable(),
  start_month: dateStr,
  end_month: dateStr.nullable(),
  active: z.boolean(),
}).strict().partial();

// ── Compras parceladas ───────────────────────────────────────

export const InstallmentPurchaseSchema = z.object({
  description: shortText(200),
  category: shortText(60),
  total_amount: moneyPositive,
  installments_count: z.number().int().min(1).max(120, "Máximo de 120 parcelas"),
  first_month: dateStr,
  day_of_month: dayOfMonth.nullable(),
  payment_method: paymentMethod,
  credit_card_id: uuid.nullable(),
  account_id: uuid.nullable(),
}).strict();

// ── Categorias ───────────────────────────────────────────────

export const CategorySchema = z.object({
  kind,
  name: shortText(60),
  color,
  icon: shortText(40),
  sort_order: z.number().int().optional(),
  archived: z.boolean().optional(),
}).strict();

// ── Contas e transferências ──────────────────────────────────

export const AccountSchema = z.object({
  name: shortText(60),
  kind: z.enum(["corrente", "poupanca", "carteira", "investimento", "outro"]),
  initial_balance: z.number().finite(),
  color,
  is_default: z.boolean().optional(),
  archived: z.boolean().optional(),
  sort_order: z.number().int().optional(),
}).strict();

export const TransferSchema = z.object({
  from_account_id: uuid,
  to_account_id: uuid,
  amount: moneyPositive,
  transfer_date: dateStr,
  competencia: dateStr,
  description: z.string().trim().max(200).nullable(),
}).strict().refine((t) => t.from_account_id !== t.to_account_id, { message: "Escolha contas diferentes" });

// ── Cartões de Crédito ───────────────────────────────────────

export const CreditCardInsertSchema = z.object({
  name: shortText(100),
  limit_amount: money,
  closing_day: dayOfMonth.nullable(),
  due_day: dayOfMonth.nullable(),
}).strict();
export const CreditCardUpdateSchema = CreditCardInsertSchema.partial();

// ── Metas ─────────────────────────────────────────────────────

export const GoalSchema = z.object({
  name: shortText(80),
  target_amount: moneyPositive,
  target_date: dateStr.nullable(),
  color,
  icon: shortText(40),
  archived: z.boolean().optional(),
}).strict();

export const GoalContributionSchema = z.object({
  goal_id: uuid,
  amount: z.number().finite().refine((v) => v !== 0, "Valor não pode ser zero"),
  contribution_date: dateStr,
  note: z.string().trim().max(200).nullable(),
}).strict();

// ── Empréstimos Pessoais ──────────────────────────────────────

export const CreateLoanPayloadSchema = z.object({
  debtor_name: shortText(200),
  description: z.string().max(300).nullable(),
  installment_amount: moneyPositive,
  total_installments: z.number().int().positive().max(600),
  due_day: dayOfMonth.nullable(),
}).strict();

// ── Dívidas ───────────────────────────────────────────────────

export const DebtSchema = z.object({
  direction: z.enum(["a_receber", "a_pagar"]),
  person: shortText(80),
  description: z.string().trim().max(200).nullable(),
  amount: moneyPositive,
  debt_date: dateStr,
  due_date: dateStr.nullable(),
  settled: z.boolean().optional(),
  installments: z.number().int().min(1).max(120, "Máximo de 120 parcelas").optional(),
}).strict();
export const DebtUpdateSchema = DebtSchema.partial();

export const DebtPaymentSchema = z.object({
  debt_id: uuid,
  amount: moneyPositive,
  paid_on: dateStr,
  note: z.string().trim().max(200).nullable(),
}).strict();

// ── Orçamento ─────────────────────────────────────────────────

export const BudgetCategorySchema = z.object({
  category_name: shortText(60),
  allocated_amount: money,
}).strict();

export { parseOrThrow };
