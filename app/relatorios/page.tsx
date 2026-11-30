"use client";
import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader, LoadingBlock, errorMessage } from "@/components/finance/MonthNav";
import { useFinanceRefs } from "@/components/finance/FinanceRefs";
import { CategoryBadge } from "@/components/finance/CategoryIcon";
import { getLancamentosRange, shiftMonth } from "@/lib/finance-db";
import { spendingByCategory, type Lancamento } from "@/lib/finance";
import { CHART_COLORS, cn, formatCurrency, formatMonthYear, formatMonthYearShort, getCurrentCompetencia } from "@/lib/utils";
import { toast } from "@/lib/use-toast";

type Period = "6m" | "12m" | "ano" | "ano-passado";

function range(p: Period): { from: string; to: string; label: string } {
  const cur = getCurrentCompetencia();
  const year = Number(cur.slice(0, 4));
  switch (p) {
    case "6m": return { from: shiftMonth(cur, -5), to: cur, label: "últimos 6 meses" };
    case "12m": return { from: shiftMonth(cur, -11), to: cur, label: "últimos 12 meses" };
    case "ano": return { from: `${year}-01-01`, to: `${year}-12-01`, label: String(year) };
    case "ano-passado": return { from: `${year - 1}-01-01`, to: `${year - 1}-12-01`, label: String(year - 1) };
  }
}

function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; m <= to; m = shiftMonth(m, 1)) out.push(m);
  return out;
}

export default function RelatoriosPage() {
  const { ready, categories, cards } = useFinanceRefs();
  const [period, setPeriod] = useState<Period>("6m");
  const [items, setItems] = useState<Lancamento[]>([]);
  const [loading, setLoading] = useState(true);
  const r = range(period);

  useEffect(() => {
    if (!ready) return;
    setLoading(true);
    getLancamentosRange(r.from, r.to)
      .then(setItems)
      .catch((err) => toast({ title: "Erro ao carregar", description: errorMessage(err), variant: "destructive" }))
      .finally(() => setLoading(false));
  }, [ready, r.from, r.to]);

  const months = monthsBetween(r.from, r.to);
  const withData = months.filter((m) => items.some((l) => l.competencia === m));
  const incomes = items.filter((l) => l.kind === "receita");
  const expenses = items.filter((l) => l.kind === "despesa");
  const totalIn = incomes.reduce((s, l) => s + l.amount, 0);
  const totalOut = expenses.reduce((s, l) => s + l.amount, 0);
  const avgOut = withData.length ? totalOut / withData.length : 0;
  const cats = useMemo(() => spendingByCategory(items), [items]);
  const top = useMemo(() => [...expenses].sort((a, b) => b.amount - a.amount).slice(0, 10), [expenses]);

  const monthly = months.map((m) => {
    const inc = incomes.filter((l) => l.competencia === m).reduce((s, l) => s + l.amount, 0);
    const out = expenses.filter((l) => l.competencia === m).reduce((s, l) => s + l.amount, 0);
    return { m, mes: formatMonthYearShort(m), Receitas: inc, Despesas: out, sobra: inc - out, taxa: inc > 0 ? ((inc - out) / inc) * 100 : null };
  });

  function exportCsv() {
    const cardName = (id: string | null) => cards.find((c) => c.id === id)?.name ?? "";
    const num = (v: number) => v.toFixed(2).replace(".", ",");
    const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const header = ["Mês", "Dia", "Tipo", "Descrição", "Categoria", "Valor", "Situação", "Pagamento", "Cartão", "Origem"];
    const rows = [...items].sort((a, b) => a.competencia.localeCompare(b.competencia) || (a.day ?? 99) - (b.day ?? 99)).map((l) => [
      l.competencia.slice(0, 7), l.day ?? "", l.kind === "receita" ? "Receita" : "Despesa", esc(l.description), esc(l.category),
      num(l.kind === "receita" ? l.amount : -l.amount), l.done ? (l.kind === "receita" ? "Recebido" : "Pago") : "Pendente",
      l.payment_method ?? "", esc(cardName(l.credit_card_id)), { avulso: "Diverso", fixo: "Fixo", parcela: "Parcela", emprestimo: "Empréstimo" }[l.origin],
    ].join(";"));
    const blob = new Blob(["﻿" + [header.join(";"), ...rows].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `lancamentos-${r.from.slice(0, 7)}-a-${r.to.slice(0, 7)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6 animate-slide-in">
      <PageHeader section="relatórios" title="Relatórios" subtitle={<span className="capitalize">{r.label}</span>}>
        <select value={period} onChange={(e) => setPeriod(e.target.value as Period)}
          className="h-9 rounded-lg border border-zinc-700 bg-zinc-900/80 px-3 text-sm text-zinc-300">
          <option value="6m">Últimos 6 meses</option>
          <option value="12m">Últimos 12 meses</option>
          <option value="ano">Este ano</option>
          <option value="ano-passado">Ano passado</option>
        </select>
        <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={exportCsv} disabled={items.length === 0}>
          <Download className="h-3.5 w-3.5" />Excel (CSV)
        </Button>
      </PageHeader>

      {loading ? <LoadingBlock label="Montando relatório..." /> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Receitas" value={totalIn} cls="text-emerald-400" />
            <Stat label="Despesas" value={totalOut} cls="text-purple-300" />
            <Stat label="Sobrou" value={totalIn - totalOut} cls={totalIn - totalOut >= 0 ? "text-cyan-300" : "text-red-400"} />
            <Stat label="Gasto médio/mês" value={avgOut} cls="text-zinc-200" />
          </div>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Receitas × despesas por mês</CardTitle></CardHeader>
            <CardContent>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthly} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2}>
                    <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="mes" tick={{ fill: CHART_COLORS.axis, fontSize: 11 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: CHART_COLORS.axis, fontSize: 11 }} axisLine={false} tickLine={false} width={48}
                      tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v))} />
                    <Tooltip cursor={{ fill: "rgba(255,255,255,0.04)" }}
                      contentStyle={{ background: "#18181b", border: "1px solid #3f3f46", borderRadius: 8, fontSize: 12 }}
                      labelStyle={{ color: "#e4e4e7" }} itemStyle={{ color: "#d4d4d8" }}
                      formatter={(v: number, n: string) => [formatCurrency(v), n]} />
                    <Legend wrapperStyle={{ fontSize: 11, color: "#a1a1aa" }} />
                    <Bar dataKey="Receitas" fill={CHART_COLORS.receita} radius={[4, 4, 0, 0]} maxBarSize={20} />
                    <Bar dataKey="Despesas" fill={CHART_COLORS.despesa} radius={[4, 4, 0, 0]} maxBarSize={20} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-sm">Gastos por categoria</CardTitle></CardHeader>
              <CardContent className="space-y-2.5">
                {cats.length === 0 && <p className="py-6 text-center text-sm text-zinc-600">Sem despesas no período.</p>}
                {cats.map((c) => {
                  const color = categories.find((x) => x.kind === "despesa" && x.name === c.category)?.color ?? "#71717a";
                  const pct = totalOut > 0 ? (c.total / totalOut) * 100 : 0;
                  return (
                    <div key={c.category} className="flex items-center gap-2.5">
                      <CategoryBadge categories={categories} kind="despesa" name={c.category} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="flex justify-between gap-2 text-xs">
                          <span className="truncate text-zinc-300">{c.category}</span>
                          <span className="shrink-0 font-mono text-zinc-400">{formatCurrency(c.total)} <span className="text-zinc-600">· {formatCurrency(withData.length ? c.total / withData.length : 0)}/mês · {pct.toFixed(0)}%</span></span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-800">
                          <div className="h-full rounded-full" style={{ width: `${cats[0] ? (c.total / cats[0].total) * 100 : 0}%`, backgroundColor: color }} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-sm">10 maiores despesas</CardTitle></CardHeader>
              <CardContent className="space-y-1.5">
                {top.map((l) => (
                  <div key={l.id} className="flex items-center gap-2.5 text-sm">
                    <CategoryBadge categories={categories} kind="despesa" name={l.category} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-zinc-200">{l.description}</span>
                      <span className="text-[11px] capitalize text-zinc-600">{formatMonthYear(l.competencia)}</span>
                    </span>
                    <span className="font-mono text-purple-300">{formatCurrency(l.amount)}</span>
                  </div>
                ))}
                {top.length === 0 && <p className="py-6 text-center text-sm text-zinc-600">Sem despesas no período.</p>}
              </CardContent>
            </Card>
          </div>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-zinc-800 text-left text-[10px] font-mono uppercase tracking-widest text-zinc-600">
                    <th className="px-4 py-2.5">Mês</th><th className="py-2.5 text-right">Receitas</th><th className="py-2.5 text-right">Despesas</th>
                    <th className="py-2.5 text-right">Sobra</th><th className="px-4 py-2.5 text-right">% guardado</th>
                  </tr>
                </thead>
                <tbody>
                  {monthly.map((m) => (
                    <tr key={m.m} className="border-b border-zinc-800/50">
                      <td className="px-4 py-2 capitalize text-zinc-300">{formatMonthYear(m.m)}</td>
                      <td className="py-2 text-right font-mono text-emerald-400">{formatCurrency(m.Receitas)}</td>
                      <td className="py-2 text-right font-mono text-purple-300">{formatCurrency(m.Despesas)}</td>
                      <td className={cn("py-2 text-right font-mono", m.sobra >= 0 ? "text-zinc-300" : "text-red-400")}>{formatCurrency(m.sobra)}</td>
                      <td className="px-4 py-2 text-right font-mono text-zinc-400">{m.taxa === null ? "—" : `${m.taxa.toFixed(0)}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, cls }: { label: string; value: number; cls: string }) {
  return (
    <div className="rounded-xl border border-zinc-800/60 bg-[rgba(22,27,38,0.8)] px-4 py-3">
      <p className="text-[10px] font-mono uppercase tracking-widest text-zinc-600">{label}</p>
      <p className={cn("mt-1 font-mono text-lg font-bold", cls)}>{formatCurrency(value)}</p>
    </div>
  );
}
