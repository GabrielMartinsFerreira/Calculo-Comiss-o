import type { Lancamento, MonthlyTotals } from "@/lib/finance";

/**
 * Cache em memória (por aba) — "stale-while-revalidate": ao voltar para uma tela
 * ou mês já visto, os dados aparecem NA HORA e são atualizados em segundo plano.
 * Limpo quando o usuário muda (login/logout).
 */
export const monthCache = new Map<string, Lancamento[]>();
export const totalsCache: { value: MonthlyTotals[] | null } = { value: null };

export function clearMonthCache(): void {
  monthCache.clear();
  totalsCache.value = null;
}
