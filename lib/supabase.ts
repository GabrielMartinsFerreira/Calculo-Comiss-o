import { createBrowserClient } from "@supabase/ssr";
import type { ServiceOrder, ServiceOrderInsert, ServiceOrderUpdate, OrderInstallment } from "./types";
import { ServiceOrderInsertSchema, ServiceOrderUpdateSchema, OrderInstallmentInsertSchema, parseOrThrow } from "./schemas";
import { buildInstallmentSchedule } from "./installments";

// Trim defende contra espaços/quebras de linha coladas por engano no painel do Vercel
const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
const supabaseAnonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();

export const supabase = createBrowserClient(supabaseUrl, supabaseAnonKey);

// ── Auth ─────────────────────────────────────────────────────

export async function signIn(
  email: string,
  password: string,
  rememberMe: boolean,
  captchaToken?: string
): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({
    email,
    password,
    options: captchaToken ? { captchaToken } : undefined,
  });
  if (error) throw error;

  // "Lembrar-me": localStorage persiste entre sessões do browser
  // Sem "Lembrar-me": sessionStorage apaga quando o tab fecha
  if (rememberMe) {
    localStorage.setItem("remember_me", "true");
    sessionStorage.removeItem("session_only");
  } else {
    localStorage.removeItem("remember_me");
    sessionStorage.setItem("session_only", "active");
  }
}

export async function signUp(
  email: string,
  password: string,
  fullName: string,
  rememberMe: boolean,
  captchaToken?: string
): Promise<{ needsConfirmation: boolean }> {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName }, ...(captchaToken ? { captchaToken } : {}) }, // full_name vai para user_metadata
  });
  if (error) throw error;

  // Se a confirmação de e-mail estiver desativada no Supabase, já vem sessão.
  // Nesse caso, gravar as flags de "Lembrar-me" para o ConditionalLayout não deslogar.
  if (data.session) {
    if (rememberMe) {
      localStorage.setItem("remember_me", "true");
      sessionStorage.removeItem("session_only");
    } else {
      localStorage.removeItem("remember_me");
      sessionStorage.setItem("session_only", "active");
    }
  }

  return { needsConfirmation: !data.session };
}

export async function signOut(): Promise<void> {
  localStorage.removeItem("remember_me");
  sessionStorage.removeItem("session_only");
  await supabase.auth.signOut();
}

export async function getUser() {
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}

// ── Service Orders ───────────────────────────────────────────

export async function getOrders(competencia?: string): Promise<ServiceOrder[]> {
  let query = supabase
    .from("service_orders")
    .select("*")
    .order("order_date", { ascending: false });

  if (competencia) {
    query = query.eq("competencia", competencia);
  }

  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

/**
 * Cria a OS. Quando `payment_type = "parcelado"`, gera automaticamente o
 * cronograma de parcelas em `order_installments` (parcela 0 = sinal, já
 * paga; 1..N = restante). `installmentCount` é ignorado para OS à vista.
 * `customAmounts`, quando informado, sobrescreve a divisão igual — cada
 * projeto pode ter sido negociado de um jeito diferente.
 */
export async function createOrder(
  order: ServiceOrderInsert,
  installmentCount = 0,
  customAmounts?: number[]
): Promise<ServiceOrder> {
  const validated = parseOrThrow(ServiceOrderInsertSchema, order);
  const { data, error } = await supabase
    .from("service_orders")
    .insert(validated)
    .select()
    .single();
  if (error) throw error;

  if (validated.payment_type === "parcelado") {
    const schedule = buildInstallmentSchedule(
      data.id, validated.order_value, validated.down_payment ?? 0, installmentCount, validated.order_date, customAmounts
    ).map((i) => parseOrThrow(OrderInstallmentInsertSchema, i));
    const { error: instErr } = await supabase.from("order_installments").insert(schedule);
    if (instErr) throw instErr;
    await syncOrderStatus(data.id);
    return { ...data, status: schedule.length > 0 && schedule.every((i) => i.status === "Pago") ? "Pago" : "Pendente" };
  }
  return data;
}

/**
 * Edita a OS. Para OS parceladas, o formulário só permite alterar
 * metadados (número, cliente, data, método) — a estrutura financeira
 * (valor, sinal, nº de parcelas) é travada após a criação, pois já pode
 * haver parcelas pagas. Use `payInstallment`/`unpayInstallment` para o resto.
 */
export async function updateOrder(id: string, updates: ServiceOrderUpdate): Promise<ServiceOrder> {
  const validated = parseOrThrow(ServiceOrderUpdateSchema, updates);
  const { data, error } = await supabase
    .from("service_orders")
    .update(validated)
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteOrder(id: string): Promise<void> {
  const { error } = await supabase.from("service_orders").delete().eq("id", id);
  if (error) throw error;
}

/** Confirma pagamento de OS à vista. Para parceladas, use payInstallment por parcela. */
export async function confirmPayment(id: string): Promise<ServiceOrder> {
  return updateOrder(id, { status: "Pago" });
}

// ── Parcelas (comissão parcelada) ─────────────────────────────

export async function getOrderInstallments(serviceOrderId: string): Promise<OrderInstallment[]> {
  const { data, error } = await supabase
    .from("order_installments")
    .select("*")
    .eq("service_order_id", serviceOrderId)
    .order("installment_number", { ascending: true });
  if (error) throw error;
  return (data ?? []) as OrderInstallment[];
}

/** Recalcula service_orders.status a partir das parcelas: 'Pago' só quando TODAS estiverem pagas. */
async function syncOrderStatus(serviceOrderId: string): Promise<void> {
  const { data, error } = await supabase
    .from("order_installments")
    .select("status")
    .eq("service_order_id", serviceOrderId);
  if (error) throw error;
  const installments = data ?? [];
  const allPaid = installments.length > 0 && installments.every((i) => i.status === "Pago");
  const { error: updErr } = await supabase
    .from("service_orders")
    .update({ status: allPaid ? "Pago" : "Pendente" })
    .eq("id", serviceOrderId);
  if (updErr) throw updErr;
}

export async function payInstallment(id: string, serviceOrderId: string): Promise<OrderInstallment> {
  const { data, error } = await supabase
    .from("order_installments")
    .update({ status: "Pago", paid_at: new Date().toISOString() })
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  await syncOrderStatus(serviceOrderId);
  return data as OrderInstallment;
}

export async function unpayInstallment(id: string, serviceOrderId: string): Promise<OrderInstallment> {
  const { data, error } = await supabase
    .from("order_installments")
    .update({ status: "Pendente", paid_at: null })
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  await syncOrderStatus(serviceOrderId);
  return data as OrderInstallment;
}

// ── Totais mensais ─────────────────────────────────────────────
// "Total pago"/"total previsto" do mês somam OS à vista (pela competência
// da própria venda) + parcelas de QUALQUER OS parcelada cuja competência
// (mês de vencimento) seja a informada — é isso que alimenta a faixa de
// comissão (lib/commission.ts) de forma consistente em todo o app
// (Dashboard, Lançamentos, Relatórios e a sincronização em Finanças).

/**
 * Soma das parcelas AINDA PENDENTES com vencimento neste mês (de qualquer
 * OS parcelada). Usado só para mostrar a comissão PREVISTA em Finanças —
 * "quanto eu ganharia se essas parcelas chegassem a ser pagas este mês" —
 * sem alterar a "Comissão do Mês" real, que continua baseada só no que
 * já foi efetivamente pago (mesma regra do método à vista).
 */
export async function getMonthlyPendingInstallmentsTotal(competencia: string): Promise<number> {
  const { data, error } = await supabase
    .from("order_installments")
    .select("amount")
    .eq("competencia", competencia)
    .eq("status", "Pendente");
  if (error) throw error;
  return (data ?? []).reduce((s, p) => s + p.amount, 0);
}

export async function getMonthlyPaidTotal(competencia: string): Promise<number> {
  const [avista, installments] = await Promise.all([
    supabase.from("service_orders").select("order_value")
      .eq("competencia", competencia).eq("status", "Pago").eq("payment_type", "avista"),
    supabase.from("order_installments").select("amount")
      .eq("competencia", competencia).eq("status", "Pago"),
  ]);
  if (avista.error) throw avista.error;
  if (installments.error) throw installments.error;
  return (avista.data ?? []).reduce((s, o) => s + o.order_value, 0)
       + (installments.data ?? []).reduce((s, p) => s + p.amount, 0);
}

async function getMonthlyExpectedTotal(competencia: string): Promise<number> {
  const [avista, installments] = await Promise.all([
    supabase.from("service_orders").select("order_value")
      .eq("competencia", competencia).eq("payment_type", "avista"),
    supabase.from("order_installments").select("amount")
      .eq("competencia", competencia),
  ]);
  if (avista.error) throw avista.error;
  if (installments.error) throw installments.error;
  return (avista.data ?? []).reduce((s, o) => s + o.order_value, 0)
       + (installments.data ?? []).reduce((s, p) => s + p.amount, 0);
}

export async function getMonthlyStats(competencia: string) {
  const [total_previsto, total_pago, ordersRes] = await Promise.all([
    getMonthlyExpectedTotal(competencia),
    getMonthlyPaidTotal(competencia),
    supabase.from("service_orders").select("status").eq("competencia", competencia),
  ]);
  if (ordersRes.error) throw ordersRes.error;
  const rows = ordersRes.data ?? [];
  const count_pendente = rows.filter((o) => o.status === "Pendente").length;
  const count_pago = rows.filter((o) => o.status === "Pago").length;

  return { total_previsto, total_pago, count_pendente, count_pago };
}

/**
 * Meses com atividade financeira relevante: OS vendidas OU parcelas com
 * vencimento no mês. Um mês pode ter só parcela (de OS vendida em outro
 * mês) e mesmo assim precisa aparecer aqui — é nele que a comissão dessa
 * parcela é contabilizada.
 */
export async function getCompetencias(): Promise<string[]> {
  const [orders, installments] = await Promise.all([
    supabase.from("service_orders").select("competencia"),
    supabase.from("order_installments").select("competencia"),
  ]);
  if (orders.error) throw orders.error;
  if (installments.error) throw installments.error;
  const seen = new Set<string>();
  [...(orders.data ?? []), ...(installments.data ?? [])].forEach((d) => seen.add(d.competencia));
  return [...seen].sort((a, b) => b.localeCompare(a));
}
