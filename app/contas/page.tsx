"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Plus, Pencil, Trash2, ArrowRightLeft, Landmark, CreditCard as CardIcon, Layers, Star, Scale, CheckCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MonthNav, PageHeader, LoadingBlock, errorMessage } from "@/components/finance/MonthNav";
import { useFinanceRefs } from "@/components/finance/FinanceRefs";
import { ColorPicker } from "@/components/finance/ColorPicker";
import {
  adjustAccountBalance, createAccount, createCreditCard, createTransfer, deleteAccount, deleteCreditCard,
  deletePurchase, deleteTransfer, getAccountBalances, getMonthLancamentos, getPurchaseInstallments, getPurchases,
  getTransfers, payCardInvoice, setDefaultAccount, updateAccount, updateCreditCard,
} from "@/lib/finance-db";
import {
  ACCOUNT_KINDS, PALETTE, computeCardInvoices,
  type Account, type AccountKind, type CreditCard, type InstallmentPurchase, type Lancamento, type Transfer,
} from "@/lib/finance";
import { cn, formatCurrency, formatDate, formatMonthYearShort, moneyToInput, parseMoney } from "@/lib/utils";
import { toast } from "@/lib/use-toast";

const selectCls =
  "flex h-9 w-full rounded-lg border border-zinc-700/60 bg-zinc-900/80 px-3 text-sm text-zinc-100 focus-visible:outline-none focus-visible:border-cyan-500/70";

export default function ContasPage() {
  const { ready, accounts, cards, month, reload: reloadRefs } = useFinanceRefs();
  const [balances, setBalances] = useState<Record<string, number>>({});
  const [items, setItems] = useState<Lancamento[]>([]);
  const [purchases, setPurchases] = useState<InstallmentPurchase[]>([]);
  const [installments, setInstallments] = useState<{ purchase_id: string; amount: number; status: string; competencia: string }[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [loading, setLoading] = useState(true);

  const [accForm, setAccForm] = useState<{ open: boolean; editing: Account | null }>({ open: false, editing: null });
  const [adjusting, setAdjusting] = useState<Account | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [cardForm, setCardForm] = useState<{ open: boolean; editing: CreditCard | null }>({ open: false, editing: null });

  const load = useCallback(async () => {
    try {
      const [bal, its, pur, inst, trf] = await Promise.all([
        getAccountBalances(accounts), getMonthLancamentos(month), getPurchases(), getPurchaseInstallments(), getTransfers(),
      ]);
      setBalances(bal); setItems(its); setPurchases(pur); setInstallments(inst); setTransfers(trf);
    } catch (err) {
      toast({ title: "Erro ao carregar", description: errorMessage(err), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [accounts, month]);

  useEffect(() => { if (ready) load(); }, [ready, load]);

  const refreshAll = async () => { await reloadRefs(); };

  const activeAccounts = accounts.filter((a) => !a.archived);
  const total = activeAccounts.reduce((s, a) => s + (balances[a.id] ?? 0), 0);
  const invoices = computeCardInvoices(cards, items, month);

  const purchaseRows = useMemo(() => purchases.map((p) => {
    const its = installments.filter((i) => i.purchase_id === p.id);
    const paid = its.filter((i) => i.status === "Pago");
    const remaining = its.filter((i) => i.status !== "Pago").reduce((s, i) => s + Number(i.amount), 0);
    const last = its.reduce((m, i) => (i.competencia > m ? i.competencia : m), p.first_month);
    return { p, paidCount: paid.length, count: its.length, remaining, last };
  }).sort((a, b) => b.remaining - a.remaining), [purchases, installments]);
  const totalRemaining = purchaseRows.reduce((s, r) => s + r.remaining, 0);
  const accName = (id: string) => accounts.find((a) => a.id === id)?.name ?? "—";

  async function payInvoice(cardId: string) {
    try {
      await payCardInvoice(cardId, month);
      toast({ title: "Fatura marcada como paga", variant: "success" });
      load();
    } catch (err) {
      toast({ title: "Erro", description: errorMessage(err), variant: "destructive" });
    }
  }

  return (
    <div className="space-y-6 animate-slide-in">
      <PageHeader section="contas" title="Contas e cartões" subtitle="Onde está o seu dinheiro e o que já está comprometido">
        <MonthNav />
      </PageHeader>

      {loading ? <LoadingBlock /> : (
        <>
          {/* Contas */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2 text-sm"><Landmark className="h-4 w-4 text-cyan-400" />Contas</CardTitle>
                  <p className="mt-1 text-xs text-zinc-500">Saldo total hoje: <span className={cn("font-mono font-semibold", total >= 0 ? "text-cyan-300" : "text-red-400")}>{formatCurrency(total)}</span></p>
                </div>
                <div className="flex gap-2">
                  {activeAccounts.length > 1 && (
                    <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setTransferOpen(true)}><ArrowRightLeft className="h-3.5 w-3.5" />Transferir</Button>
                  )}
                  <Button variant="neon" size="sm" className="gap-1.5" onClick={() => setAccForm({ open: true, editing: null })}><Plus className="h-3.5 w-3.5" />Conta</Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {activeAccounts.map((a, i) => (
                <motion.div key={a.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}
                  className="group rounded-xl border border-zinc-800 bg-zinc-900/40 p-4" style={{ borderLeft: `3px solid ${a.color}` }}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 truncate text-sm font-medium text-zinc-200">
                        {a.name}{a.is_default && <Star className="h-3 w-3 fill-amber-400 text-amber-400" aria-label="Conta padrão" />}
                      </p>
                      <p className="text-[11px] text-zinc-600">{ACCOUNT_KINDS.find((k) => k.value === a.kind)?.label}</p>
                    </div>
                    <div className="flex gap-0.5 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                      <Button variant="ghost" size="icon" className="h-7 w-7" title="Ajustar saldo" onClick={() => setAdjusting(a)}><Scale className="h-3.5 w-3.5" /></Button>
                      <Button variant="ghost" size="icon" className="h-7 w-7" title="Editar" onClick={() => setAccForm({ open: true, editing: a })}><Pencil className="h-3.5 w-3.5" /></Button>
                    </div>
                  </div>
                  <p className={cn("mt-3 font-mono text-xl font-bold", (balances[a.id] ?? 0) >= 0 ? "text-zinc-100" : "text-red-400")}>
                    {formatCurrency(balances[a.id] ?? 0)}
                  </p>
                  {!a.is_default && (
                    <button className="mt-1 text-[11px] text-zinc-600 hover:text-amber-300" onClick={async () => { await setDefaultAccount(a.id); await refreshAll(); }}>
                      tornar padrão
                    </button>
                  )}
                </motion.div>
              ))}
            </CardContent>
            {activeAccounts.length > 0 && (
              <p className="px-6 pb-4 text-[11px] text-zinc-600">
                O saldo = saldo inicial + o que você marcou como recebido − o que marcou como pago. Use <Scale className="inline h-3 w-3" /> para acertar com o app do banco.
              </p>
            )}
            {transfers.length > 0 && (
              <div className="border-t border-zinc-800 px-6 py-3">
                <p className="mb-2 text-[10px] font-mono uppercase tracking-widest text-zinc-600">Últimas transferências</p>
                <div className="space-y-1">
                  {transfers.slice(0, 5).map((t) => (
                    <div key={t.id} className="group flex items-center gap-2 text-xs text-zinc-400">
                      <span className="font-mono text-zinc-600">{formatDate(t.transfer_date)}</span>
                      <span className="truncate">{accName(t.from_account_id)} → {accName(t.to_account_id)}</span>
                      <span className="ml-auto font-mono text-zinc-300">{formatCurrency(Number(t.amount))}</span>
                      <button className="text-zinc-700 hover:text-red-400" title="Excluir" onClick={async () => { await deleteTransfer(t.id); load(); }}>
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>

          {/* Cartões */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-sm"><CardIcon className="h-4 w-4 text-pink-400" />Cartões — fatura do mês</CardTitle>
                <Button variant="neon" size="sm" className="gap-1.5" onClick={() => setCardForm({ open: true, editing: null })}><Plus className="h-3.5 w-3.5" />Cartão</Button>
              </div>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-2">
              {invoices.length === 0 && <p className="py-6 text-center text-sm text-zinc-600 md:col-span-2">Nenhum cartão cadastrado.</p>}
              {invoices.map((inv) => {
                const pct = Math.min(inv.limitUsedPercent, 100);
                return (
                  <div key={inv.card.id} className="group rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-medium text-zinc-200">{inv.card.name}</p>
                        <p className="text-[11px] text-zinc-600">
                          {inv.closingDate ? `fecha ${formatDate(inv.closingDate)}` : "sem fechamento"} · {inv.dueDate ? `vence ${formatDate(inv.dueDate)}` : "sem vencimento"}
                        </p>
                      </div>
                      <div className="flex gap-0.5 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                        <Button variant="ghost" size="icon" className="h-7 w-7" title="Editar" onClick={() => setCardForm({ open: true, editing: inv.card })}><Pencil className="h-3.5 w-3.5" /></Button>
                      </div>
                    </div>
                    <div className="mt-3 flex items-end justify-between gap-2">
                      <div>
                        <p className="font-mono text-xl font-bold text-pink-200">{formatCurrency(inv.total)}</p>
                        <p className="text-[11px] text-zinc-600">{inv.entryCount} lançamento{inv.entryCount !== 1 && "s"}{inv.pending > 0 && ` · ${formatCurrency(inv.pending)} em aberto`}</p>
                      </div>
                      <span className={cn("rounded-md border px-2 py-0.5 text-[11px]",
                        inv.status === "Paga" ? "border-emerald-500/30 text-emerald-400" : inv.status === "Aberta" ? "border-orange-500/30 text-orange-400" : "border-zinc-700 text-zinc-500")}>
                        {inv.status}
                      </span>
                    </div>
                    {inv.card.limit_amount > 0 && (
                      <div className="mt-3">
                        <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
                          <motion.div className={cn("h-full rounded-full", inv.limitUsedPercent > 90 ? "bg-red-500" : inv.limitUsedPercent > 70 ? "bg-amber-500" : "bg-pink-500")}
                            initial={{ width: "0%" }} animate={{ width: `${pct}%` }} transition={{ duration: 1.2, ease: [0.34, 1.56, 0.64, 1] }} />
                        </div>
                        <p className="mt-1 text-[11px] text-zinc-600">{inv.limitUsedPercent.toFixed(0)}% do limite de {formatCurrency(inv.card.limit_amount)}</p>
                      </div>
                    )}
                    {inv.status === "Aberta" && (
                      <Button variant="outline" size="sm" className="mt-3 w-full gap-1.5" onClick={() => payInvoice(inv.card.id)}>
                        <CheckCheck className="h-3.5 w-3.5" />Marcar fatura como paga
                      </Button>
                    )}
                  </div>
                );
              })}
            </CardContent>
          </Card>

          {/* Compras parceladas */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-sm"><Layers className="h-4 w-4 text-fuchsia-400" />Compras parceladas</CardTitle>
              <p className="text-xs text-zinc-500">Ainda falta pagar: <span className="font-mono font-semibold text-fuchsia-300">{formatCurrency(totalRemaining)}</span></p>
            </CardHeader>
            <CardContent className="space-y-1.5">
              {purchaseRows.length === 0 && <p className="py-6 text-center text-sm text-zinc-600">Nenhuma compra parcelada. Lance uma em Lançamentos → Lançar → Parcelada.</p>}
              {purchaseRows.map(({ p, paidCount, count, remaining, last }) => (
                <div key={p.id} className={cn("group flex items-center gap-3 rounded-lg border border-zinc-800/50 bg-zinc-900/30 px-3 py-2.5", remaining === 0 && "opacity-50")}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-zinc-200">{p.description}</p>
                    <div className="mt-1 flex items-center gap-2">
                      <div className="h-1 w-24 overflow-hidden rounded-full bg-zinc-800">
                        <div className="h-full rounded-full bg-fuchsia-500" style={{ width: `${count ? (paidCount / count) * 100 : 0}%` }} />
                      </div>
                      <span className="font-mono text-[11px] text-zinc-500">{paidCount}/{count} · até {formatMonthYearShort(last)}</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-sm text-zinc-200">{formatCurrency(Number(p.total_amount))}</p>
                    <p className="font-mono text-[11px] text-fuchsia-300/80">{remaining > 0 ? `falta ${formatCurrency(remaining)}` : "quitada"}</p>
                  </div>
                  <Button variant="ghost" size="icon" className="h-7 w-7 text-zinc-700 hover:text-red-400 sm:opacity-0 sm:group-hover:opacity-100" title="Excluir compra (todas as parcelas)"
                    onClick={async () => {
                      if (!window.confirm(`Excluir “${p.description}” e todas as ${count} parcelas?`)) return;
                      try { await deletePurchase(p.id); toast({ title: "Compra excluída", variant: "success" }); load(); }
                      catch (err) { toast({ title: "Erro", description: errorMessage(err), variant: "destructive" }); }
                    }}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        </>
      )}

      <AccountForm state={accForm} onClose={() => setAccForm({ open: false, editing: null })} onSaved={refreshAll} />
      <AdjustDialog account={adjusting} current={adjusting ? balances[adjusting.id] ?? 0 : 0} onClose={() => setAdjusting(null)} onSaved={refreshAll} />
      <TransferDialog open={transferOpen} onClose={() => setTransferOpen(false)} accounts={activeAccounts} month={month} onSaved={load} />
      <CardForm state={cardForm} onClose={() => setCardForm({ open: false, editing: null })} onSaved={refreshAll} />
    </div>
  );
}

// ── Formulários ──────────────────────────────────────────────

function AccountForm({ state, onClose, onSaved }: { state: { open: boolean; editing: Account | null }; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: "", kind: "corrente" as AccountKind, balance: "", color: PALETTE[0] });
  const e = state.editing;
  useEffect(() => {
    if (!state.open) return;
    setF(e ? { name: e.name, kind: e.kind, balance: "", color: e.color } : { name: "", kind: "corrente", balance: "", color: PALETTE[0] });
  }, [state.open, e?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    try {
      if (e) {
        await updateAccount(e.id, { name: f.name.trim(), kind: f.kind, color: f.color });
      } else {
        const initial = f.balance ? parseMoney(f.balance) : 0;
        if (Number.isNaN(initial)) throw new Error("Saldo inválido");
        await createAccount({ name: f.name.trim(), kind: f.kind, color: f.color, initial_balance: initial });
      }
      toast({ title: e ? "Conta atualizada" : "Conta criada", variant: "success" });
      onSaved(); onClose();
    } catch (err) {
      toast({ title: "Erro", description: errorMessage(err), variant: "destructive" });
    }
  }

  async function remove() {
    if (!e) return;
    if (e.is_default) return toast({ title: "Escolha outra conta como padrão antes de excluir esta", variant: "destructive" });
    if (!window.confirm(`Excluir a conta “${e.name}”? Os lançamentos dela passam para a conta padrão.`)) return;
    try { await deleteAccount(e.id); onSaved(); onClose(); }
    catch (err) { toast({ title: "Erro", description: errorMessage(err), variant: "destructive" }); }
  }

  return (
    <Dialog open={state.open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-sm bg-zinc-900 border-zinc-800">
        <DialogHeader><DialogTitle className="text-zinc-100">{e ? "Editar conta" : "Nova conta"}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <div className="space-y-1.5"><Label className="text-xs text-zinc-400">Nome</Label>
            <Input value={f.name} onChange={(x) => setF({ ...f, name: x.target.value })} placeholder="Ex: Nubank, Inter, Carteira" required maxLength={60} autoFocus /></div>
          <div className="space-y-1.5"><Label className="text-xs text-zinc-400">Tipo</Label>
            <select className={selectCls} value={f.kind} onChange={(x) => setF({ ...f, kind: x.target.value as AccountKind })}>
              {ACCOUNT_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
            </select></div>
          {!e && (
            <div className="space-y-1.5"><Label className="text-xs text-zinc-400">Quanto tem nela hoje (R$)</Label>
              <Input value={f.balance} onChange={(x) => setF({ ...f, balance: x.target.value })} inputMode="decimal" className="font-mono" placeholder="0,00" /></div>
          )}
          <ColorPicker value={f.color} onChange={(c) => setF({ ...f, color: c })} />
          <DialogFooter className="gap-2">
            {e && !e.is_default && <Button type="button" variant="destructive" className="mr-auto" onClick={remove}>Excluir</Button>}
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit">Salvar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AdjustDialog({ account, current, onClose, onSaved }: { account: Account | null; current: number; onClose: () => void; onSaved: () => void }) {
  const [value, setValue] = useState("");
  useEffect(() => { if (account) setValue(moneyToInput(current)); }, [account?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!account) return;
    const desired = parseMoney(value);
    if (Number.isNaN(desired)) return toast({ title: "Valor inválido", variant: "destructive" });
    try {
      await adjustAccountBalance(account, current, desired);
      toast({ title: "Saldo ajustado", variant: "success" });
      onSaved(); onClose();
    } catch (err) { toast({ title: "Erro", description: errorMessage(err), variant: "destructive" }); }
  }
  return (
    <Dialog open={!!account} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-sm bg-zinc-900 border-zinc-800">
        <DialogHeader><DialogTitle className="text-zinc-100">Ajustar saldo — {account?.name}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <p className="text-xs text-zinc-500">O app calcula <span className="font-mono text-zinc-300">{formatCurrency(current)}</span>. Quanto o banco mostra agora? Corrigimos o saldo inicial para bater — nenhum lançamento é alterado.</p>
          <Input value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" className="font-mono" autoFocus />
          <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancelar</Button><Button type="submit">Ajustar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function TransferDialog({ open, onClose, accounts, month, onSaved }: { open: boolean; onClose: () => void; accounts: Account[]; month: string; onSaved: () => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ from: "", to: "", amount: "", date: today, description: "" });
  useEffect(() => {
    if (open) setF({ from: accounts[0]?.id ?? "", to: accounts[1]?.id ?? "", amount: "", date: today, description: "" });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await createTransfer({
        from_account_id: f.from, to_account_id: f.to, amount: parseMoney(f.amount),
        transfer_date: f.date, competencia: `${f.date.slice(0, 7)}-01`, description: f.description.trim() || null,
      });
      toast({ title: "Transferência registrada", variant: "success" });
      onSaved(); onClose();
    } catch (err) { toast({ title: "Erro", description: errorMessage(err), variant: "destructive" }); }
  }
  void month;
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-sm bg-zinc-900 border-zinc-800">
        <DialogHeader><DialogTitle className="text-zinc-100">Transferir entre contas</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label className="text-xs text-zinc-400">De</Label>
              <select className={selectCls} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
            <div className="space-y-1.5"><Label className="text-xs text-zinc-400">Para</Label>
              <select className={selectCls} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label className="text-xs text-zinc-400">Valor (R$)</Label>
              <Input value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} inputMode="decimal" className="font-mono" required /></div>
            <div className="space-y-1.5"><Label className="text-xs text-zinc-400">Data</Label>
              <Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required /></div>
          </div>
          <Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Observação (opcional)" maxLength={200} />
          <p className="text-[11px] text-zinc-600">Transferência não conta como gasto nem receita.</p>
          <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancelar</Button><Button type="submit">Transferir</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CardForm({ state, onClose, onSaved }: { state: { open: boolean; editing: CreditCard | null }; onClose: () => void; onSaved: () => void }) {
  const e = state.editing;
  const [f, setF] = useState({ name: "", limit: "", closing: "", due: "" });
  useEffect(() => {
    if (!state.open) return;
    setF(e ? { name: e.name, limit: moneyToInput(Number(e.limit_amount)), closing: e.closing_day ? String(e.closing_day) : "", due: e.due_day ? String(e.due_day) : "" }
      : { name: "", limit: "", closing: "", due: "" });
  }, [state.open, e?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    try {
      const payload = {
        name: f.name.trim(), limit_amount: f.limit ? parseMoney(f.limit) : 0,
        closing_day: f.closing ? parseInt(f.closing) : null, due_day: f.due ? parseInt(f.due) : null,
      };
      if (e) await updateCreditCard(e.id, payload); else await createCreditCard(payload);
      toast({ title: e ? "Cartão atualizado" : "Cartão criado", variant: "success" });
      onSaved(); onClose();
    } catch (err) { toast({ title: "Erro", description: errorMessage(err), variant: "destructive" }); }
  }
  async function remove() {
    if (!e || !window.confirm(`Excluir o cartão “${e.name}”? Os lançamentos continuam, só sem o vínculo.`)) return;
    try { await deleteCreditCard(e.id); onSaved(); onClose(); }
    catch (err) { toast({ title: "Erro", description: errorMessage(err), variant: "destructive" }); }
  }
  return (
    <Dialog open={state.open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-sm bg-zinc-900 border-zinc-800">
        <DialogHeader><DialogTitle className="text-zinc-100">{e ? "Editar cartão" : "Novo cartão"}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <Input value={f.name} onChange={(x) => setF({ ...f, name: x.target.value })} placeholder="Nome (ex: Nubank)" required maxLength={100} autoFocus />
          <div className="space-y-1.5"><Label className="text-xs text-zinc-400">Limite (R$)</Label>
            <Input value={f.limit} onChange={(x) => setF({ ...f, limit: x.target.value })} inputMode="decimal" className="font-mono" placeholder="0,00" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label className="text-xs text-zinc-400">Dia de fechamento</Label>
              <Input type="number" min={1} max={31} value={f.closing} onChange={(x) => setF({ ...f, closing: x.target.value })} /></div>
            <div className="space-y-1.5"><Label className="text-xs text-zinc-400">Dia de vencimento</Label>
              <Input type="number" min={1} max={31} value={f.due} onChange={(x) => setF({ ...f, due: x.target.value })} /></div>
          </div>
          <DialogFooter className="gap-2">
            {e && <Button type="button" variant="destructive" className="mr-auto" onClick={remove}>Excluir</Button>}
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit">Salvar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
