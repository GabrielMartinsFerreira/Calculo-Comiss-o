import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { format, parseISO, startOfMonth } from "date-fns";
import { ptBR } from "date-fns/locale";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value);
}

export function formatDate(dateStr: string): string {
  return format(parseISO(dateStr), "dd/MM/yyyy", { locale: ptBR });
}

export function formatMonthYear(dateStr: string): string {
  return format(parseISO(dateStr), "MMMM 'de' yyyy", { locale: ptBR });
}

export function formatMonthYearShort(dateStr: string): string {
  return format(parseISO(dateStr), "MMM/yy", { locale: ptBR });
}

export function getCompetencia(date: Date | string): string {
  const d = typeof date === "string" ? parseISO(date) : date;
  return format(startOfMonth(d), "yyyy-MM-dd");
}

export function getCurrentCompetencia(): string {
  return format(startOfMonth(new Date()), "yyyy-MM-dd");
}

/** Data de hoje no fuso LOCAL (yyyy-MM-dd). Nunca use toISOString() para isso: é UTC e vira o dia às 21h. */
export function todayISO(): string {
  return format(new Date(), "yyyy-MM-dd");
}

export function capitalizeFirst(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/**
 * Converte texto digitado em valor: aceita "1.234,56", "1234,56", "1234.56",
 * "R$ 85" e "85". Devolve NaN se não houver número.
 */
export function parseMoney(raw: string): number {
  let s = raw.replace(/[^\d,.-]/g, "");
  if (!s) return NaN;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma > -1 && lastComma > lastDot) {
    s = s.replace(/\./g, "").replace(",", "."); // decimal = vírgula
  } else if (lastDot > -1 && lastComma > -1) {
    s = s.replace(/,/g, ""); // decimal = ponto, vírgula = milhar
  } else if (lastDot > -1 && /^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, ""); // "1.500" = mil e quinhentos
  }
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

/** Valor para preencher um input (vírgula decimal, sem símbolo). */
export function moneyToInput(v: number): string {
  return v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Cores dos gráficos — validadas (CVD/contraste) contra a superfície escura #161b26. */
export const CHART_COLORS = {
  receita: "#059669",
  despesa: "#8b5cf6",
  saldo: "#0891b2",
  grid: "#27272a",
  axis: "#71717a",
} as const;
