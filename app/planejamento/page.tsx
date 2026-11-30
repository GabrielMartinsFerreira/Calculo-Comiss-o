"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Plus, Trash2, Pencil, Target, PiggyBank, TrendingUp, Minus, AlertTriangle } from "lucide-react";
import {
  Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MonthNav, PageHeader, LoadingBlock, errorMessage } from "@/components/finance/MonthNav";
import { useFinanceRefs } from "@/components/finance/FinanceRefs";
import { useMonthData } from "@/components/finance/useMonthData";
import { CategoryBadge, ICON_KEYS, IconGlyph } from "@/components/finance/CategoryIcon";
import { ColorPicker } from "@/components/finance/ColorPicker";
import {
  addContribution, createGoal, deleteBudgetCategory, deleteContribution, deleteGoal, getBudget, getGoals,
  getLancamentosRange, getMaterializedTemplateMonths, getMonthlyTotals, getTemplates, shiftMonth,
  updateGoal, upsertBudgetCategory,
} from "@/lib/finance-db";
import {
  PALETTE, computeBudgetEnvelopes, currentBalance, goalProgress, spendingByCategory,
  type BudgetCategory, type Goal, type GoalContribution,
} from "@/lib/finance";
import { averageVariableExpense, buildProjection, type ProjectionMonth } from "@/lib/projection";
import { CHART_COLORS, cn, formatCurrency, formatDate, formatMonthYear, formatMonthYearShort, getCurrentCompetencia, moneyToInput, parseMoney } from "@/lib/utils";
import { toast } from "@/lib/use-toast";

type Tab = "orcamento" | "metas" | "projecao";

export default function PlanejamentoPage() {
  const [tab, setTab] = useState<Tab>("orcamento");
  const tabs: { key: Tab; label: string; icon: typeof Target }[] = [
    { key: "orcamento", label: "Orçamento", icon: Target },
    { key: "metas", label: "Metas", icon: PiggyBank },
    { key: "projecao", label: "Projeção", icon: TrendingUp },
  ];
  return (
    <div className="space-y-6 animate-slide-in">
      <PageHeader section="planejamento" title="Planejamento" subtitle="Quanto pode gastar, para onde está indo e como vão ficar os próximos meses">
        {tab === "orcamento" && <MonthNav />}
      </PageHeader>
      <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/50 p-1 sm:w-fit">
        {tabs.map(({ key, label, icon: Icon }) => (
          <button key={key} onClick={() => setTab(key)}
            className={cn("flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium transition-colors",
              tab === key ? "bg-cyan-500/15 text-cyan-300" : "text-zinc-500 hover:text-zinc-300")}>
            <Icon className="h-3.5 w-3.5" />{label}
          </button>
        ))}
      </div>
      {tab === "orcamento" && <BudgetTab />}
      {tab === "metas" && <GoalsTab />}
      {tab === "projecao" && <ProjectionTab />}
    </div>
  );
}

// ════════════════════════════════════════════════════════════
// ORÇAMENTO POR CATEGORIA
// ════════════════════════════════════════════════════════════

function BudgetTab() {
  const { month, categories, categoriesOf } = useFinanceRefs();
  const { items, loading } = useMonthData(month);
  const [budget, setBudget] = useState<BudgetCategory[]>([]);
  const [adding, setAdding] = useState({ category: "", amount: "" });

  const loadBudget = useCallback(async () => {
    try { setBudget(await getBudget(month)); } catch { setBudget([]); }
  }, [month]);
  // useMonthData já garantiu o mês (inclusive herdar o orçamento do mês anterior).
  useEffect(() => { if (!loading) loadBudget(); }, [loading, loadBudget]);

  const envelopes = computeBudgetEnvelopes(budget, items);
  const totalAllocated = envelopes.reduce((s, e) => s + e.allocated, 0);
  const totalSpent = envelopes.reduce((s, e) => s + e.spent, 0);
  const unbudgeted = spendingByCategory(items).filter((s) => !budget.some((b) => b.category_name === s.category));
  const available = categoriesOf("despesa").filter((c) => !budget.some((b) => b.category_name === c.name));

  async function save(category: string, raw: string) {
    const v = parseMoney(raw);
    if (!(v >= 0)) return toast({ title: "Valor inválido", variant: "destructive" });
    try { await upsertBudgetCategory(month, category, v); loadBudget(); }
    catch (err) { toast({ title: "Erro", description: errorMessage(err), variant: "destructive" }); }
  }

  if (loading) return <LoadingBlock />;

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Limites de <span className="capitalize">{formatMonthYear(month)}</span></CardTitle>
          <p className="text-xs text-zinc-500">
            Gasto <span className="font-mono text-zinc-300">{formatCurrency(totalSpent)}</span> de <span className="font-mono text-zinc-300">{formatCurrency(totalAllocated)}</span> orçados.
            {" "}O orçamento continua sozinho nos meses seguintes.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          {envelopes.length === 0 && <p className="py-6 text-center text-sm text-zinc-600">Defina quanto quer gastar por categoria — ex.: Mercado R$ 900, Lazer R$ 300.</p>}
          {envelopes.map((e) => {
            const row = budget.find((b) => b.category_name === e.category)!;
            const bar = e.status === "safe" ? "bg-emerald-500" : e.status === "warning" ? "bg-amber-500" : "bg-red-500";
            return (
              <div key={e.category} className="group rounded-lg border border-zinc-800/60 bg-zinc-900/30 p-3">
                <div className="flex items-center gap-2.5">
                  <CategoryBadge categories={categories} kind="despesa" name={e.category} size="sm" />
                  <span className="flex-1 truncate text-sm text-zinc-200">{e.category}</span>
                  <span className="font-mono text-xs text-zinc-400">{formatCurrency(e.spent)} /</span>
                  <input defaultValue={moneyToInput(e.allocated)} key={`${row.id}-${e.allocated}`} inputMode="decimal"
                    onBlur={(ev) => { if (parseMoney(ev.target.value) !== e.allocated) save(e.category, ev.target.value); }}
                    onKeyDown={(ev) => { if (ev.key === "Enter") ev.currentTarget.blur(); }}
                    className="w-24 rounded border border-transparent bg-transparent px-1.5 py-0.5 text-right font-mono text-xs text-zinc-200 hover:border-zinc-700 focus:border-cyan-500/50 focus:outline-none" />
                  <button className="text-zinc-700 hover:text-red-400 sm:opacity-0 sm:group-hover:opacity-100" title="Remover do orçamento"
                    onClick={async () => { await deleteBudgetCategory(row.id); loadBudget(); }}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-800">
                  <motion.div className={cn("h-full rounded-full", bar, e.isPulsing && "animate-pulse")}
                    initial={{ width: "0%" }} animate={{ width: `${Math.min(e.percent, 100)}%` }} transition={{ duration: 1.2, ease: [0.34, 1.56, 0.64, 1] }} />
                </div>
                <p className={cn("mt-1 text-[11px]", e.remaining < 0 ? "text-red-400" : "text-zinc-600")}>
                  {e.remaining >= 0 ? `Ainda pode gastar ${formatCurrency(e.remaining)}` : `Passou ${formatCurrency(-e.remaining)} do limite`} · {e.percent.toFixed(0)}%
                </p>
              </div>
            );
          })}
          {available.length > 0 && (
            <form className="flex gap-2 pt-1" onSubmit={async (ev) => {
              ev.preventDefault();
              const cat = adding.category || available[0]?.name;
              if (!cat) return;
              await save(cat, adding.amount || "0");
              setAdding({ category: "", amount: "" });
            }}>
              <select value={adding.category || available[0]?.name} onChange={(e) => setAdding({ ...adding, category: e.target.value })}
                className="h-9 min-w-0 flex-1 rounded-lg border border-zinc-700/60 bg-zinc-900/80 px-2 text-sm text-zinc-200">
                {available.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
              </select>
              <Input value={adding.amount} onChange={(e) => setAdding({ ...adding, amount: e.target.value })} inputMode="decimal" placeholder="Limite R$" className="w-28 font-mono" />
              <Button type="submit" variant="neon" size="sm" className="h-9"><Plus className="h-4 w-4" /></Button>
            </form>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-sm">Gastos sem limite definido</CardTitle></CardHeader>
        <CardContent className="space-y-1.5">
          {unbudgeted.length === 0 && <p className="py-4 text-center text-xs text-zinc-600">Tudo o que foi gasto está dentro de alguma categoria orçada.</p>}
          {unbudgeted.map((u) => (
            <div key={u.category} className="flex items-center gap-2 text-sm">
              <CategoryBadge categories={categories} kind="despesa" name={u.category} size="sm" />
              <span className="flex-1 truncate text-zinc-300">{u.category}</span>
              <span className="font-mono text-xs text-zinc-400">{formatCurrency(u.total)}</span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

// ════════════════════════════════════════════════════════════
// METAS / CAIXINHAS
// ════════════════════════════════════════════════════════════

function GoalsTab() {
  const { ready } = useFinanceRefs();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [contribs, setContribs] = useState<GoalContribution[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<{ open: boolean; editing: Goal | null }>({ open: false, editing: null });
  const [moving, setMoving] = useState<{ goal: Goal; sign: 1 | -1 } | null>(null);
  const [history, setHistory] = useState<Goal | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await getGoals();
      setGoals(r.goals); setContribs(r.contributions);
    } catch (err) { toast({ title: "Erro ao carregar metas", description: errorMessage(err), variant: "destructive" }); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { if (ready) load(); }, [ready, load]);

  const active = goals.filter((g) => !g.archived);
  const totalSaved = active.reduce((s, g) => s + goalProgress(g, contribs).saved, 0);

  if (loading) return <LoadingBlock />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-zinc-500">Guardado nas metas: <span className="font-mono font-semibold text-emerald-400">{formatCurrency(totalSaved)}</span></p>
        <Button size="sm" className="gap-1.5" onClick={() => setForm({ open: true, editing: null })}><Plus className="h-4 w-4" />Nova meta</Button>
      </div>
      {active.length === 0 && (
        <Card><CardContent className="py-12 text-center">
          <PiggyBank className="mx-auto h-8 w-8 text-zinc-700" />
          <p className="mt-2 text-sm text-zinc-500">Crie uma caixinha: reserva de emergência, viagem, carro...</p>
          <p className="text-xs text-zinc-600">O app mostra quanto guardar por mês para chegar no prazo.</p>
        </CardContent></Card>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {active.map((g, i) => {
          const p = goalProgress(g, contribs);
          return (
            <motion.div key={g.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}
              className="group rounded-xl border border-zinc-800 bg-[rgba(22,27,38,0.8)] p-4">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border" style={{ color: g.color, borderColor: `${g.color}40`, backgroundColor: `${g.color}14` }}>
                  <IconGlyph icon={g.icon} className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-zinc-100">{g.name}</p>
                  <p className="text-[11px] text-zinc-600">{g.target_date ? `até ${formatMonthYear(g.target_date)}` : "sem prazo"}</p>
                </div>
                <Button variant="ghost" size="icon" className="h-7 w-7 sm:opacity-0 sm:group-hover:opacity-100" onClick={() => setForm({ open: true, editing: g })}><Pencil className="h-3.5 w-3.5" /></Button>
              </div>
              <div className="mt-4 flex items-end justify-between">
                <p className="font-mono text-xl font-bold text-zinc-100">{formatCurrency(p.saved)}</p>
                <p className="font-mono text-xs text-zinc-500">de {formatCurrency(Number(g.target_amount))}</p>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-zinc-800">
                <motion.div className="h-full rounded-full" style={{ backgroundColor: g.color }}
                  initial={{ width: "0%" }} animate={{ width: `${p.percent}%` }} transition={{ duration: 1.2, ease: [0.34, 1.56, 0.64, 1] }} />
              </div>
              <p className="mt-1.5 text-[11px] text-zinc-500">
                {p.remaining <= 0 ? "🎉 Meta atingida!" : p.monthlyNeeded
                  ? <>Guarde <span className="font-mono text-zinc-300">{formatCurrency(p.monthlyNeeded)}</span>/mês por {p.monthsLeft} {p.monthsLeft === 1 ? "mês" : "meses"}</>
                  : <>Faltam <span className="font-mono text-zinc-300">{formatCurrency(p.remaining)}</span></>}
              </p>
              <div className="mt-3 grid grid-cols-3 gap-1.5">
                <Button variant="neon" size="sm" className="gap-1" onClick={() => setMoving({ goal: g, sign: 1 })}><Plus className="h-3 w-3" />Guardar</Button>
                <Button variant="outline" size="sm" className="gap-1" onClick={() => setMoving({ goal: g, sign: -1 })}><Minus className="h-3 w-3" />Resgatar</Button>
                <Button variant="ghost" size="sm" onClick={() => setHistory(g)}>Histórico</Button>
              </div>
            </motion.div>
          );
        })}
      </div>

      <GoalForm state={form} onClose={() => setForm({ open: false, editing: null })} onSaved={load} />
      <ContributionDialog target={moving} onClose={() => setMoving(null)} onSaved={load} />
      <Dialog open={!!history} onOpenChange={(o) => { if (!o) setHistory(null); }}>
        <DialogContent className="sm:max-w-sm bg-zinc-900 border-zinc-800">
          <DialogHeader><DialogTitle className="text-zinc-100">{history?.name} — movimentações</DialogTitle></DialogHeader>
          <div className="max-h-80 space-y-1 overflow-y-auto">
            {contribs.filter((c) => c.goal_id === history?.id).map((c) => (
              <div key={c.id} className="group flex items-center gap-2 text-sm">
                <span className="font-mono text-xs text-zinc-600">{formatDate(c.contribution_date)}</span>
                <span className="flex-1 truncate text-xs text-zinc-500">{c.note}</span>
                <span className={cn("font-mono text-xs", Number(c.amount) >= 0 ? "text-emerald-400" : "text-red-400")}>{formatCurrency(Number(c.amount))}</span>
                <button className="text-zinc-700 hover:text-red-400" onClick={async () => { await deleteContribution(c.id); load(); }}><Trash2 className="h-3 w-3" /></button>
              </div>
            ))}
            {contribs.filter((c) => c.goal_id === history?.id).length === 0 && <p className="py-4 text-center text-xs text-zinc-600">Nenhuma movimentação ainda.</p>}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function GoalForm({ state, onClose, onSaved }: { state: { open: boolean; editing: Goal | null }; onClose: () => void; onSaved: () => void }) {
  const e = state.editing;
  const [f, setF] = useState({ name: "", target: "", date: "", color: PALETTE[1], icon: "piggy-bank" });
  useEffect(() => {
    if (!state.open) return;
    setF(e ? { name: e.name, target: moneyToInput(Number(e.target_amount)), date: e.target_date?.slice(0, 7) ?? "", color: e.color, icon: e.icon }
      : { name: "", target: "", date: "", color: PALETTE[1], icon: "piggy-bank" });
  }, [state.open, e?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    try {
      const payload = { name: f.name.trim(), target_amount: parseMoney(f.target), target_date: f.date ? `${f.date}-01` : null, color: f.color, icon: f.icon };
      if (e) await updateGoal(e.id, payload); else await createGoal(payload);
      toast({ title: e ? "Meta atualizada" : "Meta criada", variant: "success" });
      onSaved(); onClose();
    } catch (err) { toast({ title: "Erro", description: errorMessage(err), variant: "destructive" }); }
  }

  return (
    <Dialog open={state.open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-sm bg-zinc-900 border-zinc-800">
        <DialogHeader><DialogTitle className="text-zinc-100">{e ? "Editar meta" : "Nova meta"}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <Input value={f.name} onChange={(x) => setF({ ...f, name: x.target.value })} placeholder="Ex: Reserva de emergência" required maxLength={80} autoFocus />
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label className="text-xs text-zinc-400">Valor alvo (R$)</Label>
              <Input value={f.target} onChange={(x) => setF({ ...f, target: x.target.value })} inputMode="decimal" className="font-mono" required /></div>
            <div className="space-y-1.5"><Label className="text-xs text-zinc-400">Prazo (opcional)</Label>
              <Input type="month" value={f.date} onChange={(x) => setF({ ...f, date: x.target.value })} /></div>
          </div>
          <ColorPicker value={f.color} onChange={(c) => setF({ ...f, color: c })} />
          <div className="space-y-1.5">
            <Label className="text-xs text-zinc-400">Ícone</Label>
            <div className="flex flex-wrap gap-1">
              {ICON_KEYS.map((k) => (
                <button key={k} type="button" onClick={() => setF({ ...f, icon: k })}
                  className={cn("flex h-8 w-8 items-center justify-center rounded-lg border", f.icon === k ? "border-cyan-500/60 bg-cyan-500/10 text-cyan-300" : "border-zinc-800 text-zinc-500")}>
                  <IconGlyph icon={k} className="h-3.5 w-3.5" />
                </button>
              ))}
            </div>
          </div>
          <DialogFooter className="gap-2">
            {e && <Button type="button" variant="destructive" className="mr-auto" onClick={async () => {
              if (!window.confirm(`Excluir a meta “${e.name}” e o histórico dela?`)) return;
              await deleteGoal(e.id); onSaved(); onClose();
            }}>Excluir</Button>}
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit">Salvar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ContributionDialog({ target, onClose, onSaved }: { target: { goal: Goal; sign: 1 | -1 } | null; onClose: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => { if (target) { setAmount(""); setNote(""); } }, [target]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!target) return;
    const v = parseMoney(amount);
    if (!(v > 0)) return toast({ title: "Informe o valor", variant: "destructive" });
    try {
      await addContribution({ goal_id: target.goal.id, amount: v * target.sign, contribution_date: new Date().toISOString().slice(0, 10), note: note.trim() || null });
      toast({ title: target.sign > 0 ? "Valor guardado" : "Resgate registrado", variant: "success" });
      onSaved(); onClose();
    } catch (err) { toast({ title: "Erro", description: errorMessage(err), variant: "destructive" }); }
  }
  return (
    <Dialog open={!!target} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-xs bg-zinc-900 border-zinc-800">
        <DialogHeader><DialogTitle className="text-zinc-100">{target?.sign === 1 ? "Guardar em" : "Resgatar de"} {target?.goal.name}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="R$ 0,00" className="font-mono" autoFocus />
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Observação (opcional)" maxLength={200} />
          <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancelar</Button><Button type="submit">Confirmar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ════════════════════════════════════════════════════════════
// PROJEÇÃO 12 MESES
// ════════════════════════════════════════════════════════════

function ProjectionTab() {
  const { ready, accounts } = useFinanceRefs();
  const [rows, setRows] = useState<ProjectionMonth[]>([]);
  const [avg, setAvg] = useState(0);
  const [loading, setLoading] = useState(true);
  const start = getCurrentCompetencia();

  useEffect(() => {
    if (!ready) return;
    (async () => {
      try {
        const end = shiftMonth(start, 11);
        const histMonths = [1, 2, 3].map((n) => shiftMonth(start, -n));
        const [totals, templates, materialized, future, history] = await Promise.all([
          getMonthlyTotals(), getTemplates(), getMaterializedTemplateMonths(start, end),
          getLancamentosRange(start, end), getLancamentosRange(histMonths[2], histMonths[0]),
        ]);
        const initial = accounts.reduce((s, a) => s + Number(a.initial_balance), 0);
        const avgVariable = averageVariableExpense(history, histMonths);
        setAvg(avgVariable);
        setRows(buildProjection({
          start, count: 12, totals, currentBalance: currentBalance(totals, initial),
          templates, materialized, futureItems: future, avgVariable,
        }));
      } catch (err) {
        toast({ title: "Erro na projeção", description: errorMessage(err), variant: "destructive" });
      } finally {
        setLoading(false);
      }
    })();
  }, [ready, accounts, start]);

  const firstNegative = rows.find((r) => r.balanceEnd < 0);
  const chartData = useMemo(() => rows.map((r) => ({
    mes: formatMonthYearShort(r.competencia), Receitas: r.income, Despesas: r.expense, Saldo: r.balanceEnd,
  })), [rows]);

  if (loading) return <LoadingBlock label="Calculando projeção..." />;

  return (
    <div className="space-y-4">
      {firstNegative ? (
        <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-4 py-3 text-sm text-red-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>No ritmo atual, o saldo fica negativo em <b className="capitalize">{formatMonthYear(firstNegative.competencia)}</b> ({formatCurrency(firstNegative.balanceEnd)}). Dá tempo de ajustar.</span>
        </div>
      ) : rows.length > 0 && (
        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-300">
          Saldo positivo nos próximos 12 meses — previsto {formatCurrency(rows[rows.length - 1].balanceEnd)} em <span className="capitalize">{formatMonthYear(rows[rows.length - 1].competencia)}</span>.
        </div>
      )}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Próximos 12 meses</CardTitle>
          <p className="text-xs text-zinc-500">Considera fixos, parcelas, o que já está lançado e uma estimativa de gastos diversos de <span className="font-mono text-zinc-300">{formatCurrency(avg)}</span>/mês (média dos últimos 3 meses).</p>
        </CardHeader>
        <CardContent>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2}>
                <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="mes" tick={{ fill: CHART_COLORS.axis, fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: CHART_COLORS.axis, fontSize: 11 }} axisLine={false} tickLine={false} width={56}
                  tickFormatter={(v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v))} />
                <Tooltip cursor={{ fill: "rgba(255,255,255,0.04)" }}
                  contentStyle={{ background: "#18181b", border: "1px solid #3f3f46", borderRadius: 8, fontSize: 12 }}
                  labelStyle={{ color: "#e4e4e7" }} itemStyle={{ color: "#d4d4d8" }}
                  formatter={(v: number, name: string) => [formatCurrency(v), name]} />
                <Legend wrapperStyle={{ fontSize: 11, color: "#a1a1aa" }} />
                <Bar dataKey="Receitas" fill={CHART_COLORS.receita} radius={[4, 4, 0, 0]} maxBarSize={18} />
                <Bar dataKey="Despesas" fill={CHART_COLORS.despesa} radius={[4, 4, 0, 0]} maxBarSize={18} />
                <Line dataKey="Saldo" type="monotone" stroke={CHART_COLORS.saldo} strokeWidth={2} dot={{ r: 4, fill: CHART_COLORS.saldo, strokeWidth: 2, stroke: "#161b26" }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-800 text-left text-[10px] font-mono uppercase tracking-widest text-zinc-600">
                <th className="px-4 py-2.5">Mês</th><th className="py-2.5 text-right">Receitas</th><th className="py-2.5 text-right">Despesas</th>
                <th className="py-2.5 text-right">Sobra</th><th className="px-4 py-2.5 text-right">Saldo no fim</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.competencia} className="border-b border-zinc-800/50">
                  <td className="px-4 py-2 capitalize text-zinc-300">{formatMonthYear(r.competencia)}</td>
                  <td className="py-2 text-right font-mono text-emerald-400">{formatCurrency(r.income)}</td>
                  <td className="py-2 text-right font-mono text-purple-300" title={r.estimatedVariable > 0 ? `inclui ${formatCurrency(r.estimatedVariable)} de estimativa de diversos` : undefined}>{formatCurrency(r.expense)}</td>
                  <td className={cn("py-2 text-right font-mono", r.income - r.expense >= 0 ? "text-zinc-300" : "text-red-400")}>{formatCurrency(r.income - r.expense)}</td>
                  <td className={cn("px-4 py-2 text-right font-mono font-semibold", r.balanceEnd >= 0 ? "text-cyan-300" : "text-red-400")}>{formatCurrency(r.balanceEnd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
