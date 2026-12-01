"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { AlertCircle, CalendarClock, Check, CreditCard as CardIcon, ArrowRight, Handshake, Plus, Wallet } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MonthNav, PageHeader, LoadingBlock, errorMessage } from "@/components/finance/MonthNav";
import { useFinanceRefs } from "@/components/finance/FinanceRefs";
import { useMonthData } from "@/components/finance/useMonthData";
import { CategoryBadge } from "@/components/finance/CategoryIcon";
import { EntryForm, type EntryMode } from "@/components/finance/EntryForm";
import { computeCardInvoices, debtStatus, spendingByCategory, summarizeMonth, type Lancamento } from "@/lib/finance";
import { getDebts, getOverdueLancamentos, setLancamentoDone, shiftMonth } from "@/lib/finance-db";
import { toast } from "@/lib/use-toast";
import { CHART_COLORS, cn, formatCurrency, formatMonthYearShort, getCurrentCompetencia } from "@/lib/utils";

export default function InicioPage() {
  const { month, categories, cards, ready } = useFinanceRefs();
  const { items, totals, loading, current, projectedEnd, reload } = useMonthData(month);
  const [showAllOverdue, setShowAllOverdue] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<EntryMode>("despesa");

  const summary = useMemo(() => summarizeMonth(items), [items]);
  const byCategory = useMemo(() => spendingByCategory(items).slice(0, 7), [items]);
  const maxCat = byCategory[0]?.total ?? 0;
  const invoices = computeCardInvoices(cards, items, month).filter((i) => i.total > 0);

  const isCurrent = month === getCurrentCompetencia();
  const today = new Date().getDate();
  const pending = items.filter((l) => !l.done);
  const [olderOverdue, setOlderOverdue] = useState<Lancamento[]>([]);
  const [debtSummary, setDebtSummary] = useState<{ receber: number; pagar: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const loadExtras = useCallback(async () => {
    if (!ready) return;
    getOverdueLancamentos(getCurrentCompetencia()).then(setOlderOverdue).catch(() => setOlderOverdue([]));
    getDebts().then(({ debts, payments, installments }) => {
      let receber = 0, pagar = 0;
      for (const d of debts) {
        const r = debtStatus(d, payments, installments).remaining;
        if (d.direction === "a_receber") receber += r; else pagar += r;
      }
      setDebtSummary({ receber, pagar });
    }).catch(() => setDebtSummary(null));
  }, [ready]);
  useEffect(() => { loadExtras(); }, [loadExtras]);

  async function markDone(l: Lancamento) {
    setBusy(l.id);
    try {
      await setLancamentoDone(l, true);
      toast({ title: l.kind === "receita" ? "Marcado como recebido" : "Marcado como pago", variant: "success" });
      reload(); loadExtras();
    } catch (err) { toast({ title: "Erro", description: errorMessage(err), variant: "destructive" }); }
    finally { setBusy(null); }
  }

  const overdue = isCurrent
    ? [...olderOverdue, ...pending.filter((l) => l.day != null && l.day < today)]
    : [];
  const upcoming = isCurrent
    ? pending.filter((l) => l.day != null && l.day >= today && l.day <= today + 7)
    : pending.slice(0, 8);

  const chart = useMemo(() => {
    const months = Array.from({ length: 6 }, (_, i) => shiftMonth(month, i - 5));
    return months.map((m) => {
      const t = totals.find((x) => x.competencia === m);
      return { mes: formatMonthYearShort(m), Receitas: t?.income_total ?? 0, Despesas: t?.expense_total ?? 0 };
    });
  }, [totals, month]);

  const emptyMonth = items.length === 0;
  const healthText = emptyMonth ? "Nenhum lançamento neste mês ainda"
    : { green: "Mês saudável", yellow: "Sobra apertada", red: "Gastando mais do que ganha" }[summary.health];
  const healthCls = emptyMonth ? "text-zinc-500 border-zinc-700 bg-zinc-800/30"
    : { green: "text-emerald-400 border-emerald-500/30 bg-emerald-500/5", yellow: "text-amber-400 border-amber-500/30 bg-amber-500/5", red: "text-red-400 border-red-500/30 bg-red-500/5" }[summary.health];

  function open(mode: EntryMode) { setFormMode(mode); setFormOpen(true); }

  return (
    <div className="space-y-6 animate-slide-in">
      <PageHeader section="início" title="Visão geral" subtitle="Seu dinheiro, mês a mês">
        <MonthNav />
      </PageHeader>

      {loading ? <LoadingBlock label="Carregando…" /> : (
        <>
          {/* Saldos */}
          <div className="grid gap-4 lg:grid-cols-3">
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
              className="relative overflow-hidden rounded-2xl border border-cyan-500/20 bg-[rgba(22,27,38,0.8)] p-5 lg:col-span-2">
              <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-cyan-500/10 blur-3xl" />
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-widest text-cyan-500/70"><Wallet className="h-3.5 w-3.5" />Saldo hoje</p>
                  <p className={cn("mt-1 font-mono text-4xl font-bold", current >= 0 ? "text-zinc-50" : "text-red-400")}>{formatCurrency(current)}</p>
                  <p className="mt-1 text-xs text-zinc-500">Previsto no fim do mês: <span className={cn("font-mono", projectedEnd >= 0 ? "text-cyan-300" : "text-red-400")}>{formatCurrency(projectedEnd)}</span></p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="neon" className="gap-1" onClick={() => open("receita")}><Plus className="h-3.5 w-3.5" />Receita</Button>
                  <Button size="sm" className="gap-1" onClick={() => open("despesa")}><Plus className="h-3.5 w-3.5" />Despesa</Button>
                </div>
              </div>
              <span className={cn("mt-4 inline-flex rounded-md border px-2 py-0.5 text-[11px]", healthCls)}>
                {healthText}{summary.incomeTotal > 0 && ` · sobra ${summary.savingsRate.toFixed(0)}% da receita`}
              </span>
            </motion.div>

            <Card>
              <CardContent className="grid gap-3 p-5">
                <Row label="Receitas do mês" value={summary.incomeTotal} sub={`${formatCurrency(summary.incomeReceived)} recebido`} cls="text-emerald-400" />
                <Row label="Despesas do mês" value={summary.expenseTotal} sub={`${formatCurrency(summary.expensePaid)} pago`} cls="text-purple-300" />
                <div className="border-t border-zinc-800 pt-3">
                  <Row label="Sobra" value={summary.monthResult} sub={`fixos ${formatCurrency(summary.fixedExpense)} · diversos ${formatCurrency(summary.variableExpense)}`} cls={summary.monthResult >= 0 ? "text-cyan-300" : "text-red-400"} />
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            {/* Vencimentos */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-sm"><CalendarClock className="h-4 w-4 text-cyan-400" />{isCurrent ? "Próximos 7 dias" : "Pendentes do mês"}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5">
                {overdue.length > 0 && (
                  <div className="mb-2 rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2">
                    <p className="flex items-center gap-1.5 text-xs font-medium text-red-400"><AlertCircle className="h-3.5 w-3.5" />{overdue.length} atrasado{overdue.length > 1 && "s"} — já {overdue.length > 1 ? "foram resolvidos" : "foi resolvido"}? Toque no ✓</p>
                    {(showAllOverdue ? overdue : overdue.slice(0, 5)).map((l) => (
                      <div key={l.id} className="mt-1 flex items-center gap-2 text-xs text-zinc-400">
                        <span className="min-w-0 flex-1 truncate">
                          {l.competencia !== month ? formatMonthYearShort(l.competencia) : `dia ${l.day}`} · {l.description}
                        </span>
                        <span className={cn("font-mono", l.kind === "receita" ? "text-emerald-400/80" : "text-zinc-300")}>{l.kind === "receita" ? "+" : "−"}{formatCurrency(l.amount)}</span>
                        <DoneButton l={l} busy={busy === l.id} onClick={() => markDone(l)} />
                      </div>
                    ))}
                    {overdue.length > 5 && (
                      <button className="mt-1.5 text-[11px] text-red-300/80 hover:text-red-300" onClick={() => setShowAllOverdue((v) => !v)}>
                        {showAllOverdue ? "mostrar menos" : `ver todos (${overdue.length})`}
                      </button>
                    )}
                  </div>
                )}
                {upcoming.length === 0 && overdue.length === 0 && <p className="py-6 text-center text-sm text-zinc-600">Nada pendente por aqui. 👌</p>}
                {upcoming.map((l) => (
                  <div key={l.id} className="flex items-center gap-2.5 rounded-lg border border-zinc-800/50 bg-zinc-900/30 px-3 py-2">
                    <CategoryBadge categories={categories} kind={l.kind} name={l.category} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-zinc-200">{l.description}</span>
                      <span className="text-[11px] text-zinc-600">{l.day ? (isCurrent && l.day === today ? "hoje" : `dia ${l.day}`) : "sem dia"}</span>
                    </span>
                    <span className={cn("font-mono text-sm", l.kind === "receita" ? "text-emerald-400" : "text-purple-300")}>{l.kind === "receita" ? "+" : "−"}{formatCurrency(l.amount)}</span>
                    <DoneButton l={l} busy={busy === l.id} onClick={() => markDone(l)} />
                  </div>
                ))}
                <Link href="/lancamentos" className="flex items-center justify-end gap-1 pt-1 text-xs text-zinc-500 hover:text-cyan-400">Ver todos os lançamentos <ArrowRight className="h-3 w-3" /></Link>
              </CardContent>
            </Card>

            {/* Por categoria */}
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-sm">Para onde foi o dinheiro</CardTitle></CardHeader>
              <CardContent className="space-y-2.5">
                {byCategory.length === 0 && <p className="py-6 text-center text-sm text-zinc-600">Sem despesas neste mês.</p>}
                {byCategory.map((c) => {
                  const color = categories.find((x) => x.kind === "despesa" && x.name === c.category)?.color ?? "#71717a";
                  const pct = summary.expenseTotal > 0 ? (c.total / summary.expenseTotal) * 100 : 0;
                  return (
                    <div key={c.category} className="flex items-center gap-2.5" title={`${c.category}: ${formatCurrency(c.total)} (${pct.toFixed(0)}%)`}>
                      <CategoryBadge categories={categories} kind="despesa" name={c.category} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="flex justify-between text-xs">
                          <span className="truncate text-zinc-300">{c.category}</span>
                          <span className="font-mono text-zinc-400">{formatCurrency(c.total)} <span className="text-zinc-600">· {pct.toFixed(0)}%</span></span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-800">
                          <motion.div className="h-full rounded-full" style={{ backgroundColor: color }}
                            initial={{ width: "0%" }} animate={{ width: `${maxCat > 0 ? (c.total / maxCat) * 100 : 0}%` }} transition={{ duration: 1.2, ease: [0.34, 1.56, 0.64, 1] }} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-5 lg:grid-cols-3">
            {/* Evolução */}
            <Card className="lg:col-span-2">
              <CardHeader className="pb-2"><CardTitle className="text-sm">Últimos 6 meses</CardTitle></CardHeader>
              <CardContent>
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2}>
                      <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="mes" tick={{ fill: CHART_COLORS.axis, fontSize: 11 }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: CHART_COLORS.axis, fontSize: 11 }} axisLine={false} tickLine={false} width={48}
                        tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v))} />
                      <Tooltip cursor={{ fill: "rgba(255,255,255,0.04)" }}
                        contentStyle={{ background: "#18181b", border: "1px solid #3f3f46", borderRadius: 8, fontSize: 12 }}
                        labelStyle={{ color: "#e4e4e7" }} itemStyle={{ color: "#d4d4d8" }}
                        formatter={(v: number, n: string) => [formatCurrency(v), n]} />
                      <Legend wrapperStyle={{ fontSize: 11, color: "#a1a1aa" }} />
                      <Bar dataKey="Receitas" fill={CHART_COLORS.receita} radius={[4, 4, 0, 0]} maxBarSize={22} />
                      <Bar dataKey="Despesas" fill={CHART_COLORS.despesa} radius={[4, 4, 0, 0]} maxBarSize={22} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>

            {/* Faturas */}
            <Card>
              <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-sm"><CardIcon className="h-4 w-4 text-pink-400" />Faturas do mês</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {invoices.length === 0 && <p className="py-6 text-center text-sm text-zinc-600">Sem gastos no cartão neste mês.</p>}
                {invoices.map((inv) => (
                  <div key={inv.card.id} className="rounded-lg border border-zinc-800/50 bg-zinc-900/30 px-3 py-2.5">
                    <div className="flex justify-between text-sm"><span className="text-zinc-200">{inv.card.name}</span><span className="font-mono text-pink-200">{formatCurrency(inv.total)}</span></div>
                    <p className="text-[11px] text-zinc-600">{inv.status === "Paga" ? "paga ✓" : `${formatCurrency(inv.pending)} em aberto`}{inv.card.limit_amount > 0 && ` · ${inv.limitUsedPercent.toFixed(0)}% do limite`}</p>
                  </div>
                ))}
                <Link href="/contas" className="flex items-center justify-end gap-1 pt-1 text-xs text-zinc-500 hover:text-cyan-400">Contas e cartões <ArrowRight className="h-3 w-3" /></Link>
              </CardContent>
            </Card>
          </div>

          {debtSummary && (debtSummary.receber > 0 || debtSummary.pagar > 0) && (
            <Link href="/dividas" className="block">
              <Card className="transition-colors hover:border-zinc-700">
                <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-2 p-4">
                  <span className="flex items-center gap-2 text-sm text-zinc-300"><Handshake className="h-4 w-4 text-orange-400" />Dívidas com pessoas</span>
                  <span className="text-xs text-zinc-500">Me devem <span className="font-mono text-emerald-400">{formatCurrency(debtSummary.receber)}</span></span>
                  <span className="text-xs text-zinc-500">Eu devo <span className="font-mono text-orange-400">{formatCurrency(debtSummary.pagar)}</span></span>
                  <ArrowRight className="ml-auto h-4 w-4 text-zinc-600" />
                </CardContent>
              </Card>
            </Link>
          )}
        </>
      )}

      <EntryForm open={formOpen} onOpenChange={setFormOpen} competencia={month} initialMode={formMode} onSaved={reload} />
    </div>
  );
}

function DoneButton({ l, busy, onClick }: { l: Lancamento; busy: boolean; onClick: () => void }) {
  const label = l.kind === "receita" ? "Marcar como recebido" : "Marcar como pago";
  return (
    <button type="button" onClick={onClick} disabled={busy} aria-label={label} title={label}
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-zinc-700 text-zinc-500 transition-colors hover:border-emerald-500/60 hover:bg-emerald-500/10 hover:text-emerald-400 disabled:opacity-40">
      <Check className="h-3.5 w-3.5" />
    </button>
  );
}

function Row({ label, value, sub, cls }: { label: string; value: number; sub: string; cls: string }) {
  return (
    <div>
      <p className="text-[10px] font-mono uppercase tracking-widest text-zinc-600">{label}</p>
      <p className={cn("font-mono text-xl font-bold", cls)}>{formatCurrency(value)}</p>
      <p className="truncate text-[11px] text-zinc-600">{sub}</p>
    </div>
  );
}
