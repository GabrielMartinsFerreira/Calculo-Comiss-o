"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { addMonths, format, parseISO, startOfMonth } from "date-fns";
import { ensureUserSetup, getAccounts, getCategories, getCreditCards } from "@/lib/finance-db";
import { getCurrentCompetencia } from "@/lib/utils";
import { clearMonthCache } from "./monthCache";
import { errorMessage } from "./MonthNav";
import type { Account, Category, CreditCard, Kind } from "@/lib/finance";

/**
 * Dados de referência usados em quase toda tela (categorias, contas, cartões)
 * + o MÊS selecionado, compartilhado entre páginas (trocar de tela não volta
 * para o mês atual). Carrega uma vez por sessão e garante o primeiro acesso
 * (categorias padrão + conta principal).
 */
interface FinanceRefsValue {
  ready: boolean;
  error: string | null;
  categories: Category[];
  accounts: Account[];
  cards: CreditCard[];
  defaultAccount: Account | null;
  categoriesOf: (kind: Kind, includeArchived?: boolean) => Category[];
  reload: () => Promise<void>;
  month: string;
  setMonth: (m: string) => void;
  shiftMonth: (delta: number) => void;
}

const Ctx = createContext<FinanceRefsValue | null>(null);
const MONTH_KEY = "selected_month";

export function FinanceRefsProvider({ userId, children }: { userId: string | null; children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [cards, setCards] = useState<CreditCard[]>([]);
  const [month, setMonthState] = useState(getCurrentCompetencia());

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(MONTH_KEY);
      if (saved && /^\d{4}-\d{2}-01$/.test(saved)) setMonthState(saved);
    } catch {}
  }, []);

  const setMonth = useCallback((m: string) => {
    setMonthState(m);
    try { sessionStorage.setItem(MONTH_KEY, m); } catch {}
  }, []);

  const shiftMonth = useCallback((delta: number) => {
    setMonthState((prev) => {
      const next = format(startOfMonth(addMonths(parseISO(prev), delta)), "yyyy-MM-dd");
      try { sessionStorage.setItem(MONTH_KEY, next); } catch {}
      return next;
    });
  }, []);

  const reload = useCallback(async () => {
    const [cats, accs, crds] = await Promise.all([getCategories(), getAccounts(), getCreditCards()]);
    setCategories(cats);
    setAccounts(accs);
    setCards(crds);
  }, []);

  useEffect(() => {
    clearMonthCache();
    if (!userId) return;
    let active = true;
    setReady(false);
    ensureUserSetup()
      .then(() => reload())
      .then(() => { if (active) setError(null); })
      .catch((e: unknown) => {
        if (active) setError(errorMessage(e));
      })
      .finally(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, [userId, reload]);

  const categoriesOf = useCallback(
    (kind: Kind, includeArchived = false) =>
      categories.filter((c) => c.kind === kind && (includeArchived || !c.archived)),
    [categories]
  );

  const defaultAccount = accounts.find((a) => a.is_default) ?? accounts[0] ?? null;

  return (
    <Ctx.Provider value={{ ready, error, categories, accounts, cards, defaultAccount, categoriesOf, reload, month, setMonth, shiftMonth }}>
      {children}
    </Ctx.Provider>
  );
}

export function useFinanceRefs() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useFinanceRefs precisa estar dentro de <FinanceRefsProvider>");
  return ctx;
}
