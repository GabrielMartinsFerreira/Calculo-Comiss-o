"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { AlertCircle, ArrowDownLeft, ArrowUpRight, CheckCircle2, Handshake, History, Pencil, Plus, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader, LoadingBlock, errorMessage } from "@/components/finance/MonthNav";
import { useFinanceRefs } from "@/components/finance/FinanceRefs";
import {
  addDebtPayment, createDebt, deleteDebt, deleteDebtPayment, getActiveLoans, getDebts, updateDebt,
} from "@/lib/finance-db";
import { debtStatus, debtsByPerson, type Debt, type DebtDirection, type DebtPayment, type PersonalLoan } from "@/lib/finance";
import { cn, formatCurrency, formatDate, moneyToInput, parseMoney, todayISO } from "@/lib/utils";
import { toast } from "@/lib/use-toast";

type Tab = "a_receber" | "a_pagar" | "pessoas" | "quitadas";

const selectCls =
  "flex h-9 w-full rounded-lg border border-zinc-700/60 bg-zinc-900/80 px-3 text-sm text-zinc-100 focus-visible:outline-none focus-visible:border-cyan-500/70";

export default function DividasPage() {
  const { ready } = useFinanceRefs();
  const [debts, setDebts] = useState<Debt[]>([]);
  const [payments, setPayments] = useState<DebtPayment[]>([]);
  const [loans, setLoans] = useState<PersonalLoan[]>([]);
  const [loading, setLoading] = useState(true);
  const [missingTable, setMissingTable] = useState(false);
  const [tab, setTab] = useState<Tab>("a_receber");
  const [form, setForm] = useState<{ open: boolean; editing: Debt | null; direction: DebtDirection }>({ open: false, editing: null, direction: "a_receber" });
  const [paying, setPaying] = useState<Debt | null>(null);
  const [history, setHistory] = useState<Debt | null>(null);

  const load = useCallback(async () => {
    try {
      const [r, l] = await Promise.all([getDebts(), getActiveLoans().catch(() => [] as PersonalLoan[])]);
      setDebts(r.debts); setPayments(r.payments); setLoans(l);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === "PGRST205" || code === "42P01") setMissingTable(true);
      else toast({ title: "Erro ao carregar dívidas", description: errorMessage(err), variant: "destructive" });
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { if (ready) load(); }, [ready, load]);

  const status = useMemo(() => new Map(debts.map((d) => [d.id, debtStatus(d, payments)])), [debts, payments]);
  const open = debts.filter((d) => (status.get(d.id)?.remaining ?? 0) > 0);
  const loansTotal = loans.reduce((s, l) => s + Number(l.installment_amount) * l.remaining_installments, 0);
  const totalReceber = open.filter((d) => d.direction === "a_receber").reduce((s, d) => s + status.get(d.id)!.remaining, 0) + loansTotal;
  const totalPagar = open.filter((d) => d.direction === "a_pagar").reduce((s, d) => s + status.get(d.id)!.remaining, 0);
  const people = useMemo(() => debtsByPerson(debts, payments).filter((p) => p.open > 0), [debts, payments]);
  const personNames = useMemo(() => [...new Set(debts.map((d) => d.person.trim()))].sort((a, b) => a.localeCompare(b, "pt-BR")), [debts]);

  const list = tab === "quitadas"
    ? debts.filter((d) => (status.get(d.id)?.remaining ?? 0) === 0)
    : open.filter((d) => d.direction === tab).sort((a, b) => Number(status.get(b.id)!.overdue) - Number(status.get(a.id)!.overdue) || (a.due_date ?? "9").localeCompare(b.due_date ?? "9"));

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: "a_receber", label: "Me devem", count: open.filter((d) => d.direction === "a_receber").length + loans.length },
    { key: "a_pagar", label: "Eu devo", count: open.filter((d) => d.direction === "a_pagar").length },
    { key: "pessoas", label: "Por pessoa", count: people.length },
    { key: "quitadas", label: "Quitadas", count: debts.length - open.length },
  ];

  return (
    <div className="space-y-6 animate-slide-in">
      <PageHeader section="dívidas" title="Dívidas" subtitle="Quem te deve, a quem você deve — e quanto falta">
        <div className="flex gap-2">
          <Button size="sm" variant="neon" className="gap-1" onClick={() => setForm({ open: true, editing: null, direction: "a_receber" })}><ArrowDownLeft className="h-4 w-4" />Me devem</Button>
          <Button size="sm" className="gap-1" onClick={() => setForm({ open: true, editing: null, direction: "a_pagar" })}><ArrowUpRight className="h-4 w-4" />Eu devo</Button>
        </div>
      </PageHeader>

      {missingTable ? (
        <Card><CardContent className="py-10 text-center text-sm text-zinc-400">
          Falta criar as tabelas de dívidas no banco: rode <span className="font-mono text-cyan-300">supabase/migrations/015_dividas.sql</span> no SQL Editor do Supabase.
        </CardContent></Card>
      ) : loading ? <LoadingBlock /> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <Kpi label="Me devem" value={totalReceber} cls="text-emerald-400" sub={`${tabs[0].count} em aberto`} />
            <Kpi label="Eu devo" value={totalPagar} cls="text-orange-400" sub={`${tabs[1].count} em aberto`} />
            <div className="col-span-2 lg:col-span-1">
              <Kpi label="Saldo com as pessoas" value={totalReceber - totalPagar} cls={totalReceber - totalPagar >= 0 ? "text-cyan-300" : "text-red-400"}
                sub={totalReceber - totalPagar >= 0 ? "mais a receber do que a pagar" : "mais a pagar do que a receber"} />
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {tabs.map((t) => (
              <button key={t.key} onClick={() => setTab(t.key)}
                className={cn("rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                  tab === t.key ? "border-cyan-500/50 bg-cyan-500/15 text-cyan-300" : "border-zinc-800 text-zinc-500 hover:text-zinc-300")}>
                {t.label} <span className="font-mono opacity-70">{t.count}</span>
              </button>
            ))}
          </div>

          {tab === "pessoas" ? (
            <Card>
              <CardContent className="divide-y divide-zinc-800/60 p-0">
                {people.length === 0 && <Empty text="Ninguém com dívida em aberto." />}
                {people.map((p) => (
                  <div key={p.person} className="flex items-center gap-3 px-4 py-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-zinc-700 bg-zinc-800/50 text-sm font-semibold text-zinc-300">{p.person.slice(0, 1).toUpperCase()}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-zinc-100">{p.person}</p>
                      <p className="text-[11px] text-zinc-600">
                        {p.aReceber > 0 && <>te deve <span className="font-mono text-emerald-400/80">{formatCurrency(p.aReceber)}</span></>}
                        {p.aReceber > 0 && p.aPagar > 0 && " · "}
                        {p.aPagar > 0 && <>você deve <span className="font-mono text-orange-400/80">{formatCurrency(p.aPagar)}</span></>}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className={cn("font-mono text-sm font-semibold", p.net >= 0 ? "text-emerald-400" : "text-orange-400")}>{formatCurrency(Math.abs(p.net))}</p>
                      <p className="text-[10px] text-zinc-600">{p.net >= 0 ? "a receber" : "a pagar"} (líquido)</p>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {list.length === 0 && !(tab === "a_receber" && loans.length > 0) && (
                <div className="sm:col-span-2 xl:col-span-3"><Card><Empty text={
                  tab === "a_receber" ? "Ninguém te deve nada. Emprestou? Toque em “Me devem”."
                    : tab === "a_pagar" ? "Você não deve nada a ninguém. 🎉" : "Nenhuma dívida quitada ainda."
                } /></Card></div>
              )}
              {list.map((d, i) => {
                const s = status.get(d.id)!;
                const receber = d.direction === "a_receber";
                return (
                  <motion.div key={d.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 8) * 0.04 }}
                    className={cn("group rounded-xl border bg-[rgba(22,27,38,0.8)] p-4 transition-colors hover:border-zinc-700",
                      s.overdue ? "border-red-500/30" : "border-zinc-800")}>
                    <div className="flex items-start gap-3">
                      <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border",
                        receber ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400" : "border-orange-500/30 bg-orange-500/10 text-orange-400")}>
                        {receber ? <ArrowDownLeft className="h-5 w-5" /> : <ArrowUpRight className="h-5 w-5" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-zinc-100">{d.person}</p>
                        <p className="truncate text-[11px] text-zinc-600">{d.description || (receber ? "te deve" : "você deve")} · desde {formatDate(d.debt_date)}</p>
                      </div>
                      <Button variant="ghost" size="icon" className="h-7 w-7 sm:opacity-0 sm:group-hover:opacity-100" aria-label="Editar"
                        onClick={() => setForm({ open: true, editing: d, direction: d.direction })}><Pencil className="h-3.5 w-3.5" /></Button>
                    </div>

                    <div className="mt-3 flex items-end justify-between">
                      <div>
                        <p className="text-[10px] font-mono uppercase tracking-widest text-zinc-600">{s.remaining > 0 ? "Falta" : "Quitada"}</p>
                        <p className={cn("font-mono text-xl font-bold", s.remaining === 0 ? "text-zinc-500" : receber ? "text-emerald-400" : "text-orange-400")}>{formatCurrency(s.remaining > 0 ? s.remaining : Number(d.amount))}</p>
                      </div>
                      <p className="font-mono text-xs text-zinc-500">de {formatCurrency(Number(d.amount))}</p>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-800">
                      <motion.div className={cn("h-full rounded-full", receber ? "bg-emerald-500" : "bg-orange-500")}
                        initial={{ width: "0%" }} animate={{ width: `${s.percent}%` }} transition={{ duration: 1.2, ease: [0.34, 1.56, 0.64, 1] }} />
                    </div>
                    <div className="mt-2 flex items-center gap-2 text-[11px]">
                      {s.overdue ? <Badge variant="destructive" className="gap-1"><AlertCircle className="h-3 w-3" />venceu {formatDate(d.due_date!)}</Badge>
                        : d.due_date && s.remaining > 0 ? <span className="text-zinc-500">vence {formatDate(d.due_date)}</span>
                          : s.remaining === 0 ? <span className="flex items-center gap-1 text-emerald-500"><CheckCircle2 className="h-3 w-3" />quitada</span>
                            : <span className="text-zinc-600">sem vencimento</span>}
                      {s.paid > 0 && s.remaining > 0 && <span className="text-zinc-600">· já {receber ? "recebeu" : "pagou"} {formatCurrency(s.paid)}</span>}
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-1.5">
                      {s.remaining > 0
                        ? <Button size="sm" variant={receber ? "neon" : "default"} className="gap-1" onClick={() => setPaying(d)}>
                            <Plus className="h-3 w-3" />{receber ? "Recebi" : "Paguei"}
                          </Button>
                        : <Button size="sm" variant="outline" onClick={async () => {
                            try { await updateDebt(d.id, { settled: false }); load(); } catch (err) { toast({ title: "Erro", description: errorMessage(err), variant: "destructive" }); }
                          }}>Reabrir</Button>}
                      <Button size="sm" variant="ghost" className="gap-1" onClick={() => setHistory(d)}><History className="h-3 w-3" />Histórico</Button>
                    </div>
                  </motion.div>
                );
              })}
              {tab === "a_receber" && loans.map((l) => (
                <div key={l.id} className="rounded-xl border border-zinc-800 bg-[rgba(22,27,38,0.8)] p-4">
                  <div className="flex items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-orange-500/30 bg-orange-500/10 text-orange-400"><Handshake className="h-5 w-5" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-zinc-100">{l.debtor_name}</p>
                      <p className="text-[11px] text-zinc-600">empréstimo parcelado · {l.total_installments - l.remaining_installments}/{l.total_installments} pagas</p>
                    </div>
                  </div>
                  <p className="mt-3 font-mono text-xl font-bold text-emerald-400">{formatCurrency(Number(l.installment_amount) * l.remaining_installments)}</p>
                  <p className="text-[11px] text-zinc-600">{l.remaining_installments}× {formatCurrency(Number(l.installment_amount))} · marque cada parcela como recebida em Lançamentos</p>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      <DebtForm state={form} personNames={personNames} onClose={() => setForm((f) => ({ ...f, open: false, editing: null }))} onSaved={load}
        onDelete={async (d) => {
          if (!window.confirm(`Excluir a dívida com ${d.person}? Os lançamentos gerados por ela (empréstimo e pagamentos) também serão apagados.`)) return;
          try { await deleteDebt(d, payments); toast({ title: "Dívida excluída", variant: "success" }); load(); }
          catch (err) { toast({ title: "Erro", description: errorMessage(err), variant: "destructive" }); }
        }} />
      <PaymentDialog debt={paying} remaining={paying ? status.get(paying.id)?.remaining ?? 0 : 0} paid={paying ? status.get(paying.id)?.paid ?? 0 : 0}
        onClose={() => setPaying(null)} onSaved={load} />
      <Dialog open={!!history} onOpenChange={(o) => { if (!o) setHistory(null); }}>
        <DialogContent className="sm:max-w-sm bg-zinc-900 border-zinc-800">
          <DialogHeader><DialogTitle className="text-zinc-100">{history?.person} — pagamentos</DialogTitle></DialogHeader>
          <div className="max-h-80 space-y-1.5 overflow-y-auto">
            {payments.filter((p) => p.debt_id === history?.id).map((p) => (
              <div key={p.id} className="flex items-center gap-2 text-sm">
                <span className="font-mono text-xs text-zinc-500">{formatDate(p.paid_on)}</span>
                <span className="flex-1 truncate text-xs text-zinc-500">{p.note}</span>
                <span className="font-mono text-xs text-emerald-400">{formatCurrency(Number(p.amount))}</span>
                <button aria-label="Excluir pagamento" className="text-zinc-600 hover:text-red-400" onClick={async () => {
                  if (!window.confirm("Excluir este pagamento? O lançamento dele também sai do saldo.")) return;
                  try { await deleteDebtPayment(p); load(); } catch (err) { toast({ title: "Erro", description: errorMessage(err), variant: "destructive" }); }
                }}><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            ))}
            {payments.filter((p) => p.debt_id === history?.id).length === 0 && <p className="py-4 text-center text-xs text-zinc-600">Nenhum pagamento ainda.</p>}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Kpi({ label, value, sub, cls }: { label: string; value: number; sub: string; cls: string }) {
  return (
    <Card><CardContent className="p-4">
      <p className="text-[10px] font-mono uppercase tracking-widest text-zinc-600">{label}</p>
      <p className={cn("mt-1 font-mono text-xl font-bold", cls)}>{formatCurrency(Math.abs(value))}</p>
      <p className="truncate text-[11px] text-zinc-600">{sub}</p>
    </CardContent></Card>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="py-10 text-center">
      <Users className="mx-auto h-8 w-8 text-zinc-700" />
      <p className="mt-2 text-sm text-zinc-500">{text}</p>
    </div>
  );
}

// ── Formulário de dívida ─────────────────────────────────────

function DebtForm({ state, personNames, onClose, onSaved, onDelete }: {
  state: { open: boolean; editing: Debt | null; direction: DebtDirection };
  personNames: string[];
  onClose: () => void; onSaved: () => void; onDelete: (d: Debt) => void;
}) {
  const { accounts, defaultAccount } = useFinanceRefs();
  const e = state.editing;
  const blank = { direction: state.direction, person: "", description: "", amount: "", date: todayISO(), due: "", move: true, account: "" };
  const [f, setF] = useState(blank);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!state.open) return;
    setF(e ? {
      direction: e.direction, person: e.person, description: e.description ?? "", amount: moneyToInput(Number(e.amount)),
      date: e.debt_date, due: e.due_date ?? "", move: false, account: "",
    } : { ...blank, account: defaultAccount?.id ?? "" });
  }, [state.open, e?.id, state.direction]); // eslint-disable-line react-hooks/exhaustive-deps

  const receber = f.direction === "a_receber";

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const payload = {
        direction: f.direction, person: f.person.trim(), description: f.description.trim() || null,
        amount: parseMoney(f.amount), debt_date: f.date, due_date: f.due || null,
      };
      if (e) await updateDebt(e.id, payload);
      else await createDebt(payload, f.move, f.account || null);
      toast({ title: e ? "Dívida atualizada" : "Dívida registrada", variant: "success" });
      onSaved(); onClose();
    } catch (err) { toast({ title: "Erro", description: errorMessage(err), variant: "destructive" }); }
    finally { setSaving(false); }
  }

  return (
    <Dialog open={state.open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md bg-zinc-900 border-zinc-800">
        <DialogHeader><DialogTitle className="text-zinc-100">{e ? "Editar dívida" : receber ? "Alguém me deve" : "Eu devo a alguém"}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/50 p-1">
            {(["a_receber", "a_pagar"] as const).map((d) => (
              <button key={d} type="button" onClick={() => setF({ ...f, direction: d })}
                className={cn("rounded-md px-3 py-1.5 text-xs font-medium", f.direction === d
                  ? d === "a_receber" ? "bg-emerald-500/15 text-emerald-300" : "bg-orange-500/15 text-orange-300"
                  : "text-zinc-500")}>
                {d === "a_receber" ? "Me devem" : "Eu devo"}
              </button>
            ))}
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-zinc-400">{receber ? "Quem te deve" : "A quem você deve"}</Label>
            <Input value={f.person} onChange={(x) => setF({ ...f, person: x.target.value })} list="debt-people" placeholder="Nome da pessoa" required maxLength={80} autoFocus />
            <datalist id="debt-people">{personNames.map((n) => <option key={n} value={n} />)}</datalist>
          </div>
          <Input value={f.description} onChange={(x) => setF({ ...f, description: x.target.value })} placeholder="Do que é? (opcional) — ex.: almoço, conserto do carro" maxLength={200} />
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label className="text-xs text-zinc-400">Valor (R$)</Label>
              <Input value={f.amount} onChange={(x) => setF({ ...f, amount: x.target.value })} inputMode="decimal" placeholder="0,00" className="font-mono" required /></div>
            <div className="space-y-1.5"><Label className="text-xs text-zinc-400">Data</Label>
              <Input type="date" value={f.date} onChange={(x) => setF({ ...f, date: x.target.value })} required /></div>
          </div>
          <div className="space-y-1.5"><Label className="text-xs text-zinc-400">Combinou de pagar até (opcional)</Label>
            <Input type="date" value={f.due} onChange={(x) => setF({ ...f, due: x.target.value })} /></div>

          {!e && (
            <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
              <label className="flex items-start gap-2 text-sm text-zinc-300">
                <input type="checkbox" className="mt-0.5 accent-cyan-500" checked={f.move} onChange={(x) => setF({ ...f, move: x.target.checked })} />
                <span>{receber ? "O dinheiro saiu da minha conta (emprestei agora)" : "O dinheiro entrou na minha conta (peguei emprestado agora)"}
                  <span className="block text-[11px] text-zinc-600">Desmarque se é uma dívida antiga ou que não passou pela sua conta (ex.: rachou uma conta).</span></span>
              </label>
              {f.move && accounts.length > 1 && (
                <select className={cn(selectCls, "mt-2")} value={f.account} onChange={(x) => setF({ ...f, account: x.target.value })}>
                  {accounts.filter((a) => !a.archived).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              )}
            </div>
          )}

          <DialogFooter className="gap-2">
            {e && <Button type="button" variant="destructive" className="mr-auto" onClick={() => onDelete(e)}>Excluir</Button>}
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={saving}>{saving ? "Salvando…" : "Salvar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Registrar pagamento ──────────────────────────────────────

function PaymentDialog({ debt, remaining, paid, onClose, onSaved }: {
  debt: Debt | null; remaining: number; paid: number; onClose: () => void; onSaved: () => void;
}) {
  const { accounts, defaultAccount } = useFinanceRefs();
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState("");
  const [account, setAccount] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!debt) return;
    setAmount(moneyToInput(remaining)); setDate(todayISO()); setNote(""); setAccount(defaultAccount?.id ?? "");
  }, [debt?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const receber = debt?.direction === "a_receber";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!debt || saving) return;
    const v = parseMoney(amount);
    if (!(v > 0)) return toast({ title: "Informe o valor", variant: "destructive" });
    if (v > remaining + 0.005) return toast({ title: `O valor passa do que falta (${formatCurrency(remaining)})`, variant: "destructive" });
    setSaving(true);
    try {
      await addDebtPayment(debt, paid, { debt_id: debt.id, amount: v, paid_on: date, note: note.trim() || null }, account || null);
      toast({ title: v >= remaining - 0.005 ? "Dívida quitada! 🎉" : "Pagamento registrado", description: "Já entrou no saldo da conta.", variant: "success" });
      onSaved(); onClose();
    } catch (err) { toast({ title: "Erro", description: errorMessage(err), variant: "destructive" }); }
    finally { setSaving(false); }
  }

  return (
    <Dialog open={!!debt} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-xs bg-zinc-900 border-zinc-800">
        <DialogHeader><DialogTitle className="text-zinc-100">{receber ? `${debt?.person} te pagou` : `Você pagou ${debt?.person}`}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <p className="text-xs text-zinc-500">Falta <span className="font-mono text-zinc-300">{formatCurrency(remaining)}</span>. Pode ser só uma parte.</p>
          <div className="flex gap-2">
            <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" className="font-mono" autoFocus />
            <Button type="button" variant="outline" size="sm" className="h-9 shrink-0" onClick={() => setAmount(moneyToInput(remaining))}>Tudo</Button>
          </div>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          {accounts.length > 1 && (
            <select className={selectCls} value={account} onChange={(e) => setAccount(e.target.value)} aria-label="Conta">
              {accounts.filter((a) => !a.archived).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          )}
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Observação (opcional)" maxLength={200} />
          <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancelar</Button><Button type="submit" disabled={saving}>Confirmar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
