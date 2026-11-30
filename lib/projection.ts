import { addMonths, format, parseISO, startOfMonth } from "date-fns";
import { templateAppliesTo, type Lancamento, type MonthlyTotals, type RecurringTemplate } from "./finance";

export interface ProjectionMonth {
  competencia: string;
  income: number;        // receitas previstas no mês (lançadas + fixos ainda não lançados)
  expense: number;       // despesas previstas (lançadas + fixos + estimativa de diversos)
  estimatedVariable: number; // parte de `expense` que é estimativa de gastos diversos
  balanceEnd: number;    // saldo previsto ao fim do mês
}

function shift(comp: string, n: number): string {
  return format(startOfMonth(addMonths(parseISO(comp), n)), "yyyy-MM-dd");
}

/**
 * Média mensal de gastos DIVERSOS (avulsos, sem fixo/parcela) nos meses
 * informados — usada para estimar o que ainda vai ser gasto no dia a dia.
 */
export function averageVariableExpense(history: Lancamento[], months: string[]): number {
  if (months.length === 0) return 0;
  const total = history
    .filter((l) => l.kind === "despesa" && l.origin === "avulso" && months.includes(l.competencia))
    .reduce((s, l) => s + l.amount, 0);
  return total / months.length;
}

/**
 * Projeta os próximos `count` meses a partir de `start` (mês atual).
 *
 * saldoFim(M) = saldo realizado hoje
 *             + tudo o que está pendente até M (inclusive atrasados)
 *             + fixos que ainda não viraram lançamento em cada mês até M
 *             − estimativa de gastos diversos que ainda faltam em cada mês até M
 */
export function buildProjection(params: {
  start: string;
  count: number;
  totals: MonthlyTotals[];
  currentBalance: number;
  templates: RecurringTemplate[];
  materialized: Set<string>;          // `${template_id}|${competencia}`
  futureItems: Lancamento[];          // lançamentos já existentes no intervalo projetado
  avgVariable: number;
}): ProjectionMonth[] {
  const { start, count, totals, currentBalance, templates, materialized, futureItems, avgVariable } = params;

  // Pendências de meses anteriores ao início (atrasados) entram já no ponto de partida.
  let balance = currentBalance + totals
    .filter((t) => t.competencia < start)
    .reduce((s, t) => s + (t.income_total - t.income_received) - (t.expense_total - t.expense_paid), 0);

  const out: ProjectionMonth[] = [];
  for (let i = 0; i < count; i++) {
    const comp = shift(start, i);
    const t = totals.find((x) => x.competencia === comp);
    const pendingIn = t ? t.income_total - t.income_received : 0;
    const pendingOut = t ? t.expense_total - t.expense_paid : 0;

    const extra = templates.filter((tp) => templateAppliesTo(tp, comp) && !materialized.has(`${tp.id}|${comp}`));
    const extraIn = extra.filter((tp) => tp.kind === "receita").reduce((s, tp) => s + Number(tp.amount), 0);
    const extraOut = extra.filter((tp) => tp.kind === "despesa").reduce((s, tp) => s + Number(tp.amount), 0);

    const variableSoFar = futureItems
      .filter((l) => l.competencia === comp && l.kind === "despesa" && l.origin === "avulso")
      .reduce((s, l) => s + l.amount, 0);
    const estimatedVariable = Math.max(0, avgVariable - variableSoFar);

    balance += pendingIn + extraIn - pendingOut - extraOut - estimatedVariable;

    out.push({
      competencia: comp,
      income: (t?.income_total ?? 0) + extraIn,
      expense: (t?.expense_total ?? 0) + extraOut + estimatedVariable,
      estimatedVariable,
      balanceEnd: balance,
    });
  }
  return out;
}
