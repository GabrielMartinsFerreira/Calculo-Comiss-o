"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ensureMonth, getMonthLancamentos, getMonthlyTotals } from "@/lib/finance-db";
import { currentBalance, openingBalance, projectedBalanceAt, type Lancamento, type MonthlyTotals } from "@/lib/finance";
import { useFinanceRefs } from "./FinanceRefs";
import { errorMessage } from "./MonthNav";
import { monthCache, totalsCache } from "./monthCache";

/**
 * Carrega o mês: primeiro GARANTE os fixos daquele mês (geração automática),
 * depois busca os lançamentos e os totais mensais (para os saldos acumulados).
 * Respostas atrasadas de um mês anterior são descartadas.
 */
export function useMonthData(month: string) {
  const { ready, accounts } = useFinanceRefs();
  const [items, setItemsState] = useState<Lancamento[]>(() => monthCache.get(month) ?? []);
  const [totals, setTotals] = useState<MonthlyTotals[]>(() => totalsCache.value ?? []);
  const [loading, setLoading] = useState(() => !monthCache.has(month));
  const [error, setError] = useState<string | null>(null);
  const reqId = useRef(0);

  // Atualizações otimistas da tela também vão para o cache.
  const setItems = useCallback((v: Lancamento[] | ((prev: Lancamento[]) => Lancamento[])) => {
    setItemsState((prev) => {
      const next = typeof v === "function" ? v(prev) : v;
      monthCache.set(month, next);
      return next;
    });
  }, [month]);

  const load = useCallback(async (silent = false) => {
    const id = ++reqId.current;
    const cached = monthCache.get(month);
    if (cached) { setItemsState(cached); if (totalsCache.value) setTotals(totalsCache.value); }
    if (!silent && !cached) setLoading(true);
    try {
      await ensureMonth(month);
      const [its, tot] = await Promise.all([getMonthLancamentos(month), getMonthlyTotals()]);
      monthCache.set(month, its);
      totalsCache.value = tot;
      if (id !== reqId.current) return;
      setItemsState(its);
      setTotals(tot);
      setError(null);
    } catch (e) {
      if (id === reqId.current) setError(errorMessage(e));
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, [month]);

  useEffect(() => { if (ready) load(); }, [ready, load]);

  const initial = accounts.reduce((s, a) => s + Number(a.initial_balance), 0);

  return {
    items, setItems, totals, loading, error,
    reload: () => load(true),
    opening: openingBalance(totals, initial, month),
    current: currentBalance(totals, initial),
    projectedEnd: projectedBalanceAt(totals, initial, month),
  };
}
