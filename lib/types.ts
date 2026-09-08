export type PaymentMethod = "Pix" | "Boleto" | "Cartão";
export type OrderStatus = "Pendente" | "Pago";

/**
 * Método de cálculo da comissão da OS:
 * - "avista": comportamento original, inalterado — comissão sobre o
 *   `order_value` inteiro quando `status = 'Pago'`.
 * - "parcelado": `order_value` é o valor total da venda; `down_payment`
 *   (sinal) é recebido no ato; o restante vira parcelas em
 *   `order_installments`, cada uma contribuindo para o total pago do
 *   MÊS EM QUE É PAGA (não necessariamente o mês da venda).
 */
export type PaymentType = "avista" | "parcelado";

export interface ServiceOrder {
  id: string;
  os_number: string;
  client_name: string;
  order_date: string; // ISO date string
  order_value: number;
  payment_method: PaymentMethod;
  status: OrderStatus;
  payment_type: PaymentType;
  down_payment: number | null; // só relevante quando payment_type = "parcelado"
  competencia: string; // ISO date string (first day of month)
  created_at: string;
  updated_at: string;
}

export type ServiceOrderInsert = Omit<ServiceOrder, "id" | "created_at" | "updated_at">;
export type ServiceOrderUpdate = Partial<ServiceOrderInsert>;

export type InstallmentStatus = "Pendente" | "Pago";

export interface OrderInstallment {
  id: string;
  service_order_id: string;
  installment_number: number; // 0 = sinal (down_payment), 1..N = parcelas
  amount: number;
  due_date: string;
  competencia: string; // primeiro dia do mês de due_date — fixo na criação
  status: InstallmentStatus;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export type OrderInstallmentInsert = Omit<OrderInstallment, "id" | "created_at" | "updated_at">;

/** Uma OS com suas parcelas carregadas — usado na tela de gestão de parcelas. */
export interface ServiceOrderWithInstallments extends ServiceOrder {
  installments: OrderInstallment[];
}

export interface CommissionBracket {
  label: string;
  min: number;
  max: number;
  rate: number;
  color: string;
}

export interface MonthSummary {
  competencia: string;
  total_previsto: number;
  total_pago: number;
  comissao_prevista: number;
  comissao_real: number;
  count_pendente: number;
  count_pago: number;
}

export interface DashboardData {
  current_month: MonthSummary;
  orders: ServiceOrder[];
}

// ── Assinaturas (SaaS Multi-Tenant) ──────────────────────────

export type SubscriptionStatus = "trial" | "active" | "past_due" | "canceled";

export interface Subscription {
  id: string;
  user_id: string;
  status: SubscriptionStatus;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  current_period_end: string | null; // ISO timestamptz
  created_at: string;
  updated_at: string;
}

/**
 * Snapshot mínimo usado pelo middleware (edge) para decidir o gate de acesso.
 * Mantido enxuto de propósito — apenas o necessário para `isSubscriptionActive`.
 */
export interface SubscriptionGate {
  status: SubscriptionStatus;
  current_period_end: string | null;
}
