// Tipos do SaaS (Stripe) — mantidos dormentes: o gate de assinatura está desligado
// (app de uso pessoal), mas o código de cobrança continua pronto para reativar.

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
