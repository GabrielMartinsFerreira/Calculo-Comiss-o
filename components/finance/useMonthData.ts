"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ensureMonth, getMonthLancamentos, getMonthlyTotals } from "@/lib/finance-db";
import { currentBalance, openingBalance, projectedBalanceAt, type Lancamento, type MonthlyTotals } from "@/lib/finance";
import { useFinanceRefs } from "./FinanceRefs";
import { errorMessage } from "./MonthNav";

/**
 * Carrega o mês: primeiro GARANTE os fixos daquele mês (geração automática),
 * depois busca os lançamentos e os totais mensais (para os saldos acumulados).
 * Respostas atrasadas de um mês anterior são descartadas.
 */
export function useMonthData(month: string) {
  const { ready, accounts } = useFinanceRefs();
  const [items, setItems] = useState<Lancamento[]>([]);
  const [totals, setTotals] = useState<MonthlyTotals[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reqId = useRef(0);

  const load = useCallback(async (silent = false) => {
    const id = ++reqId.current;
    if (!silent) setLoading(true);
    try {
      await ensureMonth(month);
      const [its, tot] = await Promise.all([getMonthLancamentos(month), getMonthlyTotals()]);
      if (id !== reqId.current) return;
      setItems(its);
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
