"use client";
import { useEffect, useMemo, useState } from "react";
import { ArrowDownCircle, ArrowUpCircle, Layers, Handshake, Repeat2 } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createExpense, createIncome, createLoan, createPurchase, createTemplate, getDescriptionHints,
  makeRecurring, setLancamentoDone, shiftMonth, updateLancamento, updateTemplate, type DescriptionHint,
} from "@/lib/finance-db";
import { PAYMENT_METHODS, splitInstallments, type Kind, type Lancamento, type PaymentMethod } from "@/lib/finance";
import { cn, formatCurrency, formatMonthYear, moneyToInput, parseMoney } from "@/lib/utils";
import { toast } from "@/lib/use-toast";
import { useFinanceRefs } from "./FinanceRefs";
import { errorMessage } from "./MonthNav";

export type EntryMode = "despesa" | "receita" | "parcelada" | "emprestimo";

interface EntryFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Mês em que o lançamento será criado. */
  competencia: string;
  initialMode?: EntryMode;
  editing?: Lancamento | null;
  onSaved: () => void;
}

const selectCls =
  "flex h-9 w-full rounded-lg border border-zinc-700/60 bg-zinc-900/80 px-3 text-sm text-zinc-100 focus-visible:outline-none focus-visible:border-cyan-500/70 focus-visible:ring-1 focus-visible:ring-cyan-500/40";

interface FormState {
  description: string;
  amount: string;
  category: string;
  day: string;
  done: boolean;
  payment_method: PaymentMethod;
  credit_card_id: string;
  account_id: string;
  repeat: boolean;
  scope: "this" | "future";
  installments: string;
  firstMonth: string;
  loanNote: string;
}

let hintsCache: DescriptionHint[] | null = null;

export function EntryForm({ open, onOpenChange, competencia, initialMode = "despesa", editing, onSaved }: EntryFormProps) {
  const { categoriesOf, accounts, cards, defaultAccount } = useFinanceRefs();
  const [mode, setMode] = useState<EntryMode>(initialMode);
  const [saving, setSaving] = useState(false);
  const [hints, setHints] = useState<DescriptionHint[]>(hintsCache ?? []);
  const [form, setForm] = useState<FormState>(() => blank());

  const kind: Kind = mode === "receita" || mode === "emprestimo" ? "receita" : "despesa";
  const isEdit = !!editing;
  const cats = categoriesOf(kind);

  function blank(): FormState {
    return {
      description: "", amount: "", category: "", day: "", done: false,
      payment_method: "Pix", credit_card_id: "", account_id: "",
      repeat: false, scope: "this", installments: "2", firstMonth: competencia, loanNote: "",
    };
  }

  // Hidrata ao abrir (o componente fica montado fora do DialogContent).
  useEffect(() => {
    if (!open) return;
    if (editing) {
      setMode(editing.kind);
      setForm({
        description: editing.description,
        amount: moneyToInput(editing.amount),
        category: editing.category,
        day: editing.day ? String(editing.day) : "",
        done: editing.done,
        payment_method: editing.payment_method ?? "Pix",
        credit_card_id: editing.credit_card_id ?? "",
        account_id: editing.account_id ?? "",
        repeat: false, scope: "this", installments: "2", firstMonth: competencia, loanNote: "",
      });
    } else {
      setMode(initialMode);
      setForm(blank());
    }
    if (!hintsCache) {
      getDescriptionHints().then((h) => { hintsCache = h; setHints(h); }).catch(() => {});
    }
  }, [open, editing?.id, initialMode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Categoria padrão quando muda o tipo (ou a lista carrega).
  useEffect(() => {
    if (!open || form.category) return;
    const fallback = mode === "emprestimo" ? "Empréstimo" : mode === "parcelada" ? "Compras" : cats[0]?.name ?? "Outro";
    const found = cats.find((c) => c.name === fallback) ?? cats[0];
    if (found) setForm((f) => ({ ...f, category: found.name }));
  }, [open, mode, cats, form.category]);

  function set<K extends keyof FormState>(k: K, v: FormState[K]) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  function switchMode(m: EntryMode) {
    setMode(m);
    setForm((f) => ({ ...f, category: "" }));
  }

  // Auto-sugestão: ao digitar uma descrição já usada, puxa categoria/pagamento.
  function onDescription(v: string) {
    set("description", v);
    const h = hints.find((x) => x.kind === kind && x.description.toLowerCase() === v.trim().toLowerCase());
    if (h && !isEdit) {
      setForm((f) => ({
        ...f, description: v,
        category: cats.some((c) => c.name === h.category) ? h.category : f.category,
        ...(h.payment_method ? { payment_method: h.payment_method, credit_card_id: h.credit_card_id ?? "" } : {}),
      }));
    }
  }

  const amount = parseMoney(form.amount);
  const nInst = parseInt(form.installments) || 0;
  const parts = useMemo(
    () => (mode === "parcelada" && amount > 0 && nInst > 0 ? splitInstallments(amount, nInst) : []),
    [mode, amount, nInst]
  );
  const monthOptions = useMemo(() => Array.from({ length: 7 }, (_, i) => shiftMonth(competencia, i - 1)), [competencia]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const day = form.day ? parseInt(form.day) : null;
      if (day !== null && (isNaN(day) || day < 1 || day > 31)) throw new Error("Dia deve ser entre 1 e 31");
      if (!(amount >= 0)) throw new Error("Informe um valor válido");
      const description = form.description.trim();
      const account_id = form.account_id || null;
      const isCard = form.payment_method === "Cartão de Crédito";
      const credit_card_id = isCard ? form.credit_card_id || null : null;
      if (isCard && showPayment && !credit_card_id) {
        throw new Error(cards.length ? "Escolha em qual cartão caiu essa compra — sem isso ela não entra na fatura." : "Cadastre o cartão em Contas → Cartões primeiro.");
      }

      if (mode === "emprestimo") {
        if (!(amount > 0)) throw new Error("Informe o valor da parcela");
        if (!(nInst > 0)) throw new Error("Informe o número de parcelas");
        await createLoan({ debtor_name: description, description: form.loanNote.trim() || null, installment_amount: amount, total_installments: nInst, due_day: day }, competencia);
        toast({ title: "Empréstimo registrado", description: `${nInst}× ${formatCurrency(amount)} a receber`, variant: "success" });
      } else if (mode === "parcelada") {
        if (!(amount > 0)) throw new Error("Informe o valor total");
        if (!(nInst >= 1)) throw new Error("Informe o número de parcelas");
        await createPurchase({
          description, category: form.category, total_amount: amount, installments_count: nInst,
          first_month: form.firstMonth, day_of_month: day, payment_method: form.payment_method,
          credit_card_id, account_id,
        });
        toast({ title: "Compra parcelada lançada", description: `${nInst}× ${formatCurrency(parts[0] ?? 0)} nos próximos meses`, variant: "success" });
      } else if (editing) {
        await updateLancamento(editing, {
          description, amount, category: form.category, day, account_id,
          ...(kind === "despesa" ? { payment_method: form.payment_method, credit_card_id } : {}),
        });
        if (editing.done !== form.done) await setLancamentoDone(editing, form.done);
        if (editing.template_id && form.scope === "future") {
          await updateTemplate(editing.template_id, {
            description, amount, category: form.category, day_of_month: day, account_id,
            ...(kind === "despesa" ? { payment_method: form.payment_method, credit_card_id } : {}),
          }, editing.competencia);
        }
        if (!editing.template_id && !editing.purchase_id && !editing.loan_id && form.repeat) {
          await makeRecurring({ ...editing, description, amount, category: form.category, day, account_id,
            payment_method: kind === "despesa" ? form.payment_method : null, credit_card_id });
        }
        toast({ title: "Lançamento atualizado", variant: "success" });
      } else {
        let template_id: string | null = null;
        if (form.repeat) {
          const t = await createTemplate({
            kind, description, category: form.category, amount, day_of_month: day,
            payment_method: kind === "despesa" ? form.payment_method : null,
            credit_card_id, account_id, start_month: competencia, end_month: null, active: true,
          });
          template_id = t.id;
        }
        const type = template_id ? "Fixo" as const : "Variável" as const;
        if (kind === "receita") {
          await createIncome({ competencia, description, category: form.category, type, amount, due_day: day,
            status: form.done ? "Recebido" : "Pendente", account_id, template_id });
        } else {
          await createExpense({ competencia, description, category: form.category, type, amount, due_day: day,
            payment_method: form.payment_method, status: form.done ? "Pago" : "Pendente",
            credit_card_id, account_id, template_id });
        }
        hintsCache = null;
        toast({
          title: kind === "receita" ? "Receita lançada" : "Despesa lançada",
          description: template_id ? "Vai se repetir automaticamente todo mês." : undefined,
          variant: "success",
        });
      }
      onSaved();
      onOpenChange(false);
    } catch (err) {
      toast({ title: "Não foi possível salvar", description: errorMessage(err), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  const accent =
    mode === "receita" ? "text-emerald-400" : mode === "emprestimo" ? "text-orange-400" : mode === "parcelada" ? "text-fuchsia-400" : "text-purple-400";
  const title = isEdit
    ? `Editar ${kind === "receita" ? "receita" : "despesa"}`
    : { despesa: "Nova despesa", receita: "Nova receita", parcelada: "Compra parcelada", emprestimo: "Empréstimo a receber" }[mode];

  const tabs: { m: EntryMode; label: string; icon: typeof ArrowDownCircle; cls: string }[] = [
    { m: "despesa",    label: "Despesa",    icon: ArrowDownCircle, cls: "data-[on=true]:border-purple-500/50 data-[on=true]:bg-purple-500/10 data-[on=true]:text-purple-300" },
    { m: "receita",    label: "Receita",    icon: ArrowUpCircle,   cls: "data-[on=true]:border-emerald-500/50 data-[on=true]:bg-emerald-500/10 data-[on=true]:text-emerald-300" },
    { m: "parcelada",  label: "Parcelada",  icon: Layers,          cls: "data-[on=true]:border-fuchsia-500/50 data-[on=true]:bg-fuchsia-500/10 data-[on=true]:text-fuchsia-300" },
    { m: "emprestimo", label: "Empréstimo", icon: Handshake,       cls: "data-[on=true]:border-orange-500/50 data-[on=true]:bg-orange-500/10 data-[on=true]:text-orange-300" },
  ];

  const showPayment = kind === "despesa";
  const labelAmount = mode === "parcelada" ? "Valor total (R$)" : mode === "emprestimo" ? "Valor da parcela (R$)" : "Valor (R$)";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg bg-zinc-900 border-zinc-800 max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className={accent}>{title}</DialogTitle>
          {isEdit && editing?.template_id && (
            <p className="flex items-center gap-1.5 text-[11px] text-cyan-500/80 font-mono"><Repeat2 className="h-3 w-3" /> lançamento fixo (se repete todo mês)</p>
          )}
          {isEdit && editing?.purchase_id && (
            <p className="text-[11px] text-fuchsia-400/80 font-mono">// parcela {editing.installment_number}/{editing.installment_total} de uma compra parcelada</p>
          )}
        </DialogHeader>

        {!isEdit && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {tabs.map(({ m, label, icon: Icon, cls }) => (
              <button key={m} type="button" data-on={mode === m} onClick={() => switchMode(m)}
                className={cn("flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800 px-2 py-2 text-xs font-medium text-zinc-500 transition-colors hover:text-zinc-300", cls)}>
                <Icon className="h-3.5 w-3.5" />{label}
              </button>
            ))}
          </div>
        )}

        <form onSubmit={handleSubmit} className="grid gap-3 py-1">
          <div className="space-y-1.5">
            <Label className="text-xs text-zinc-400">{mode === "emprestimo" ? "Quem está te devendo" : "Descrição"}</Label>
            <Input
              autoFocus
              list={mode === "emprestimo" ? undefined : "entry-hints"}
              placeholder={mode === "receita" ? "Ex: Salário, Freelance…" : mode === "emprestimo" ? "Ex: João" : "Ex: Mercado, Aluguel, Gasolina…"}
              value={form.description}
              onChange={(e) => onDescription(e.target.value)}
              required
              maxLength={200}
            />
            <datalist id="entry-hints">
              {hints.filter((h) => h.kind === kind).slice(0, 80).map((h) => <option key={h.description} value={h.description} />)}
            </datalist>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-400">{labelAmount}</Label>
              <Input inputMode="decimal" placeholder="0,00" className="font-mono" value={form.amount}
                onChange={(e) => set("amount", e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-400">{mode === "parcelada" || mode === "emprestimo" ? "Dia de vencimento" : "Dia"}</Label>
              <Input type="number" min={1} max={31} placeholder="Ex: 10" className="font-mono" value={form.day}
                onChange={(e) => set("day", e.target.value)} />
            </div>
          </div>

          {(mode === "parcelada" || mode === "emprestimo") && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs text-zinc-400">Nº de parcelas</Label>
                <Input type="number" min={1} max={mode === "parcelada" ? 120 : 600} className="font-mono" value={form.installments}
                  onChange={(e) => set("installments", e.target.value)} required />
              </div>
              {mode === "parcelada" ? (
                <div className="space-y-1.5">
                  <Label className="text-xs text-zinc-400">1ª parcela em</Label>
                  <select className={cn(selectCls, "capitalize")} value={form.firstMonth} onChange={(e) => set("firstMonth", e.target.value)}>
                    {monthOptions.map((m) => <option key={m} value={m}>{formatMonthYear(m)}</option>)}
                  </select>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Label className="text-xs text-zinc-400">Observação</Label>
                  <Input placeholder="Opcional" value={form.loanNote} onChange={(e) => set("loanNote", e.target.value)} maxLength={300} />
                </div>
              )}
            </div>
          )}

          {mode === "parcelada" && parts.length > 0 && (
            <div className="rounded-lg border border-fuchsia-500/20 bg-fuchsia-500/5 px-3 py-2 text-xs text-zinc-400">
              <span className="font-mono text-fuchsia-300">{nInst}× {formatCurrency(parts[0])}</span>
              {parts[parts.length - 1] !== parts[0] && <> (última {formatCurrency(parts[parts.length - 1])})</>}
              {" "}— de <span className="capitalize">{formatMonthYear(form.firstMonth)}</span> até{" "}
              <span className="capitalize">{formatMonthYear(shiftMonth(form.firstMonth, nInst - 1))}</span>
            </div>
          )}
          {mode === "emprestimo" && amount > 0 && nInst > 0 && (
            <div className="rounded-lg border border-orange-500/20 bg-orange-500/5 px-3 py-2 text-xs text-zinc-400">
              Total a receber: <span className="font-mono text-orange-300">{formatCurrency(amount * nInst)}</span> — a próxima parcela é criada quando você marca a atual como recebida.
            </div>
          )}

          {mode !== "emprestimo" && (
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-400">Categoria</Label>
              <select className={selectCls} value={form.category} onChange={(e) => set("category", e.target.value)} required>
                {!cats.some((c) => c.name === form.category) && form.category && <option value={form.category}>{form.category}</option>}
                {cats.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
              </select>
            </div>
          )}

          {showPayment && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs text-zinc-400">Pagamento</Label>
                <select className={selectCls} value={form.payment_method} onChange={(e) => {
                  const pm = e.target.value as PaymentMethod;
                  setForm((p) => ({ ...p, payment_method: pm, credit_card_id: pm === "Cartão de Crédito" && !p.credit_card_id ? cards[0]?.id ?? "" : p.credit_card_id }));
                }}>
                  {PAYMENT_METHODS.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
              {form.payment_method === "Cartão de Crédito" ? (
                <div className="space-y-1.5">
                  <Label className="text-xs text-zinc-400">Cartão</Label>
                  <select className={selectCls} value={form.credit_card_id} onChange={(e) => set("credit_card_id", e.target.value)}>
                    <option value="">{cards.length ? "Escolher…" : "Nenhum cadastrado"}</option>
                    {cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              ) : accounts.length > 1 ? (
                <AccountSelect value={form.account_id} onChange={(v) => set("account_id", v)} accounts={accounts} defaultName={defaultAccount?.name} />
              ) : <div />}
            </div>
          )}
          {!showPayment && accounts.length > 1 && (
            <AccountSelect value={form.account_id} onChange={(v) => set("account_id", v)} accounts={accounts} defaultName={defaultAccount?.name} label="Entra na conta" />
          )}

          {(mode === "despesa" || mode === "receita") && (
            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-zinc-800 bg-zinc-900/40 px-3 py-2.5">
              <input type="checkbox" className="h-4 w-4 accent-emerald-500" checked={form.done} onChange={(e) => set("done", e.target.checked)} />
              <span className="text-sm text-zinc-300">{kind === "receita" ? "Já recebi" : "Já paguei"}</span>
            </label>
          )}

          {(mode === "despesa" || mode === "receita") && (!isEdit || (!editing?.template_id && !editing?.purchase_id && !editing?.loan_id)) && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-cyan-500/15 bg-cyan-500/5 px-3 py-2.5">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-cyan-500" checked={form.repeat} onChange={(e) => set("repeat", e.target.checked)} />
              <span>
                <span className="block text-sm text-zinc-200">Repetir todo mês</span>
                <span className="block text-[11px] text-zinc-500">Vira um fixo: aparece sozinho nos próximos meses (dá pra editar ou encerrar em Fixos).</span>
              </span>
            </label>
          )}

          {isEdit && editing?.template_id && (
            <div className="space-y-1.5 rounded-lg border border-cyan-500/15 bg-cyan-500/5 p-3">
              <p className="text-xs text-zinc-400">Aplicar alteração em</p>
              <div className="grid grid-cols-2 gap-2">
                {([["this", "Só neste mês"], ["future", "Este e os próximos"]] as const).map(([v, l]) => (
                  <button key={v} type="button" onClick={() => set("scope", v)}
                    className={cn("rounded-lg border px-2 py-2 text-xs transition-colors",
                      form.scope === v ? "border-cyan-500/50 bg-cyan-500/10 text-cyan-300" : "border-zinc-800 text-zinc-500 hover:text-zinc-300")}>
                    {l}
                  </button>
                ))}
              </div>
            </div>
          )}

          <DialogFooter className="pt-1">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
            <Button type="submit" disabled={saving}>{saving ? "Salvando…" : isEdit ? "Salvar" : "Lançar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AccountSelect({ value, onChange, accounts, defaultName, label = "Conta" }: {
  value: string;
  onChange: (v: string) => void;
  accounts: { id: string; name: string; archived: boolean }[];
  defaultName?: string;
  label?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-zinc-400">{label}</Label>
      <select className={selectCls} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{defaultName ? `${defaultName} (padrão)` : "Conta padrão"}</option>
        {accounts.filter((a) => !a.archived).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
    </div>
  );
}
