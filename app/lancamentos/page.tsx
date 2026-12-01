"use client";
import { useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Plus, Upload, Search, Check, Copy, Pencil, Trash2, Repeat2, Layers, Handshake, CreditCard as CardIcon,
  ArrowDownCircle, ArrowUpCircle, Minus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MonthNav, PageHeader, LoadingBlock, errorMessage } from "@/components/finance/MonthNav";
import { useFinanceRefs } from "@/components/finance/FinanceRefs";
import { useMonthData } from "@/components/finance/useMonthData";
import { EntryForm, type EntryMode } from "@/components/finance/EntryForm";
import { DeleteEntryDialog } from "@/components/finance/DeleteEntryDialog";
import { CategoryBadge } from "@/components/finance/CategoryIcon";
import { OfxImportModal } from "@/components/finance/OfxImportModal";
import {
  createExpense, createIncome, duplicateLancamento, getDescriptionHints, makeRecurring,
  setLancamentoDone, updateLancamento, type DescriptionHint, type LancamentoPatch,
} from "@/lib/finance-db";
import { summarizeMonth, type Kind, type Lancamento } from "@/lib/finance";
import { cn, formatCurrency, formatMonthYear, getCurrentCompetencia, moneyToInput, parseMoney } from "@/lib/utils";
import { toast } from "@/lib/use-toast";

type Filter = "todos" | "receitas" | "despesas" | "fixos" | "diversos" | "cartao" | "parcelas" | "pendentes";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "todos", label: "Todos" },
  { key: "despesas", label: "Despesas" },
  { key: "receitas", label: "Receitas" },
  { key: "fixos", label: "Fixos" },
  { key: "diversos", label: "Diversos" },
  { key: "cartao", label: "Cartão" },
  { key: "parcelas", label: "Parcelas" },
  { key: "pendentes", label: "Pendentes" },
];

function matches(l: Lancamento, f: Filter): boolean {
  switch (f) {
    case "receitas": return l.kind === "receita";
    case "despesas": return l.kind === "despesa";
    case "fixos": return l.origin === "fixo";
    case "diversos": return l.origin === "avulso";
    case "cartao": return l.payment_method === "Cartão de Crédito";
    case "parcelas": return l.origin === "parcela" || l.origin === "emprestimo";
    case "pendentes": return !l.done;
    default: return true;
  }
}

export default function LancamentosPage() {
  const { month, categories, categoriesOf, cards } = useFinanceRefs();
  const { items, setItems, loading, error, reload, projectedEnd, opening } = useMonthData(month);

  const [filter, setFilter] = useState<Filter>("todos");
  const [search, setSearch] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<EntryMode>("despesa");
  const [editing, setEditing] = useState<Lancamento | null>(null);
  const [deleting, setDeleting] = useState<Lancamento | null>(null);
  const [ofxOpen, setOfxOpen] = useState(false);

  const summary = useMemo(() => summarizeMonth(items), [items]);
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((l) => matches(l, filter) && (!q || l.description.toLowerCase().includes(q) || l.category.toLowerCase().includes(q)));
  }, [items, filter, search]);
  const visibleIn = visible.filter((l) => l.kind === "receita").reduce((s, l) => s + l.amount, 0);
  const visibleOut = visible.filter((l) => l.kind === "despesa").reduce((s, l) => s + l.amount, 0);
  const cardName = (id: string | null) => cards.find((c) => c.id === id)?.name;

  function openNew(mode: EntryMode) {
    setEditing(null);
    setFormMode(mode);
    setFormOpen(true);
  }

  async function toggleDone(l: Lancamento) {
    const next = !l.done;
    setItems((prev) => prev.map((x) => (x.id === l.id ? { ...x, done: next } : x))); // otimista
    try {
      await setLancamentoDone(l, next);
      if (l.loan_id && next) toast({ title: "Parcela recebida", description: "A próxima já foi lançada no mês seguinte.", variant: "success" });
      reload();
    } catch (err) {
      toast({ title: "Erro ao atualizar", description: errorMessage(err), variant: "destructive" });
      reload();
    }
  }

  async function patch(l: Lancamento, p: LancamentoPatch) {
    setItems((prev) => prev.map((x) => (x.id === l.id ? { ...x, ...p, day: p.day !== undefined ? p.day : x.day } : x)));
    try {
      await updateLancamento(l, p);
      reload();
    } catch (err) {
      toast({ title: "Erro ao salvar", description: errorMessage(err), variant: "destructive" });
      reload();
    }
  }

  async function duplicate(l: Lancamento) {
    try {
      await duplicateLancamento(l);
      toast({ title: "Lançamento duplicado", variant: "success" });
      reload();
    } catch (err) {
      toast({ title: "Erro ao duplicar", description: errorMessage(err), variant: "destructive" });
    }
  }

  async function repeat(l: Lancamento) {
    try {
      await makeRecurring(l);
      toast({ title: "Agora é fixo", description: "Vai aparecer sozinho nos próximos meses.", variant: "success" });
      reload();
    } catch (err) {
      toast({ title: "Erro", description: errorMessage(err), variant: "destructive" });
    }
  }

  return (
    <div className="space-y-5 animate-slide-in">
      <PageHeader section="lançamentos" title="Lançamentos" subtitle="Tudo o que entra e sai no mês — clique num valor para editar">
        <MonthNav />
        <Button variant="outline" size="sm" className="h-9 gap-2 text-xs" onClick={() => setOfxOpen(true)}>
          <Upload className="h-3.5 w-3.5" />OFX
        </Button>
        <Button size="sm" className="h-9 gap-1.5" onClick={() => openNew("despesa")}>
          <Plus className="h-4 w-4" />Lançar
        </Button>
      </PageHeader>

      {/* Resumo */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Receitas" value={summary.incomeTotal} sub={`${formatCurrency(summary.incomeReceived)} recebido`} tone="green" />
        <Kpi label="Despesas" value={summary.expenseTotal} sub={`${formatCurrency(summary.expensePaid)} pago`} tone="purple" />
        <Kpi label="Sobra do mês" value={summary.monthResult} sub={summary.incomeTotal > 0 ? `${summary.savingsRate.toFixed(0)}% da receita` : "—"} tone={summary.monthResult >= 0 ? "cyan" : "red"} />
        <Kpi label="Saldo previsto no fim" value={projectedEnd} sub="contas + pendências até aqui" tone={projectedEnd >= 0 ? "cyan" : "red"} />
      </div>
      <BalanceFlow month={month} opening={opening} received={summary.incomeReceived} paid={summary.expensePaid} projectedEnd={projectedEnd} />

      <QuickAdd month={month} onAdded={reload} categoriesOf={categoriesOf} onOpenFull={openNew} />

      {/* Filtros */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => {
            const count = items.filter((l) => matches(l, f.key)).length;
            return (
              <button key={f.key} onClick={() => setFilter(f.key)}
                className={cn("rounded-full border px-3 py-1 text-xs transition-colors",
                  filter === f.key ? "border-cyan-500/50 bg-cyan-500/10 text-cyan-300" : "border-zinc-800 text-zinc-500 hover:text-zinc-300")}>
                {f.label} <span className="font-mono text-[10px] opacity-60">{count}</span>
              </button>
            );
          })}
        </div>
        <div className="relative w-full sm:w-56">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-600" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar…"
            className="h-8 w-full rounded-lg border border-zinc-800 bg-zinc-900/60 pl-8 pr-3 text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-cyan-500/50" />
        </div>
      </div>

      {error && <p className="rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2 text-sm text-red-400">{error}</p>}

      {loading ? <LoadingBlock label="Carregando lançamentos…" /> : (
        <Card className="overflow-hidden hover:border-zinc-800">
          {visible.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-14 text-center">
              <p className="text-sm text-zinc-500">{items.length === 0 ? "Nenhum lançamento neste mês ainda." : "Nada com esse filtro."}</p>
              {items.length === 0 && (
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="neon" size="sm" onClick={() => openNew("despesa")}>+ Despesa</Button>
                  <Button variant="outline" size="sm" onClick={() => openNew("receita")}>+ Receita</Button>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Desktop: planilha */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-zinc-800 text-left text-[10px] font-mono uppercase tracking-widest text-zinc-600">
                      <th className="w-10 py-2.5 pl-4"></th>
                      <th className="w-14 py-2.5">Dia</th>
                      <th className="py-2.5">Descrição</th>
                      <th className="w-44 py-2.5">Categoria</th>
                      <th className="w-36 py-2.5">Pagamento</th>
                      <th className="w-32 py-2.5 pr-2 text-right">Valor</th>
                      <th className="w-32 py-2.5 pr-4"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((l) => (
                      <tr key={l.id} className={cn("group border-b border-zinc-800/50 transition-colors hover:bg-zinc-800/30", l.done && "opacity-70")}>
                        <td className="py-1.5 pl-4"><DoneButton l={l} onClick={() => toggleDone(l)} /></td>
                        <td className="py-1.5">
                          <InlineText value={l.day ? String(l.day) : ""} placeholder="—" className="w-10 font-mono text-zinc-400" inputMode="numeric"
                            onCommit={(v) => {
                              const d = v.trim() ? parseInt(v) : null;
                              if (d !== null && (isNaN(d) || d < 1 || d > 31)) return toast({ title: "Dia entre 1 e 31", variant: "destructive" });
                              if (d !== l.day) patch(l, { day: d });
                            }} />
                        </td>
                        <td className="py-1.5">
                          <div className="flex items-center gap-2 min-w-0">
                            <InlineText value={l.description} className={cn("min-w-0 flex-1 truncate", l.done ? "text-zinc-400" : "text-zinc-200")}
                              onCommit={(v) => { if (v.trim() && v.trim() !== l.description) patch(l, { description: v.trim() }); }} />
                            <OriginTag l={l} />
                          </div>
                        </td>
                        <td className="py-1.5">
                          <div className="flex items-center gap-2">
                            <CategoryBadge categories={categories} kind={l.kind} name={l.category} size="sm" />
                            <select value={l.category} onChange={(e) => patch(l, { category: e.target.value })}
                              className="w-full min-w-0 cursor-pointer truncate rounded bg-transparent py-1 text-xs text-zinc-400 hover:text-zinc-200 focus:outline-none [&>option]:bg-zinc-900">
                              {!categoriesOf(l.kind).some((c) => c.name === l.category) && <option value={l.category}>{l.category}</option>}
                              {categoriesOf(l.kind).map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
                            </select>
                          </div>
                        </td>
                        <td className="py-1.5 text-xs text-zinc-500">
                          {l.kind === "despesa" ? (
                            <span className="flex items-center gap-1">
                              {l.payment_method === "Cartão de Crédito" && <CardIcon className="h-3 w-3 text-pink-400/70" />}
                              {l.payment_method === "Cartão de Crédito" ? cardName(l.credit_card_id) ?? "Cartão" : l.payment_method}
                            </span>
                          ) : <span className="text-zinc-700">—</span>}
                        </td>
                        <td className="py-1.5 pr-2 text-right">
                          <InlineText value={moneyToInput(l.amount)} display={`${l.kind === "despesa" ? "−" : "+"} ${formatCurrency(l.amount)}`}
                            className={cn("font-mono font-semibold text-right", l.kind === "receita" ? "text-emerald-400" : "text-purple-300")}
                            inputMode="decimal"
                            onCommit={(v) => {
                              const n = parseMoney(v);
                              if (!(n >= 0)) return toast({ title: "Valor inválido", variant: "destructive" });
                              if (n !== l.amount) patch(l, { amount: n });
                            }} />
                        </td>
                        <td className="py-1.5 pr-4">
                          <RowActions l={l} onEdit={() => { setEditing(l); setFormOpen(true); }} onDelete={() => setDeleting(l)}
                            onDuplicate={() => duplicate(l)} onRepeat={() => repeat(l)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile: lista */}
              <div className="divide-y divide-zinc-800/60 md:hidden">
                {visible.map((l) => (
                  <div key={l.id} className={cn("flex items-center gap-3 px-3 py-2.5", l.done && "opacity-70")}>
                    <DoneButton l={l} onClick={() => toggleDone(l)} />
                    <button className="flex min-w-0 flex-1 items-center gap-2.5 text-left" onClick={() => { setEditing(l); setFormOpen(true); }}>
                      <CategoryBadge categories={categories} kind={l.kind} name={l.category} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className={cn("block truncate text-sm", l.done ? "text-zinc-400" : "text-zinc-200")}>{l.description}</span>
                        <span className="flex items-center gap-1.5 truncate text-[11px] text-zinc-600">
                          {l.day ? `dia ${l.day}` : "sem dia"} · {l.category}
                          <OriginTag l={l} compact />
                        </span>
                      </span>
                      <span className={cn("shrink-0 font-mono text-sm font-semibold", l.kind === "receita" ? "text-emerald-400" : "text-purple-300")}>
                        {l.kind === "despesa" ? "−" : "+"}{formatCurrency(l.amount)}
                      </span>
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 px-4 py-2.5 text-xs text-zinc-500">
                <span>{visible.length} lançamento{visible.length !== 1 && "s"}</span>
                <span className="font-mono">
                  <span className="text-emerald-400">+{formatCurrency(visibleIn)}</span>
                  <span className="mx-2 text-zinc-700">|</span>
                  <span className="text-purple-300">−{formatCurrency(visibleOut)}</span>
                </span>
              </div>
            </>
          )}
        </Card>
      )}

      {/* Botão flutuante (celular) */}
      <button onClick={() => openNew("despesa")} aria-label="Novo lançamento"
        className="fixed bottom-20 right-4 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-cyan-500 text-zinc-950 shadow-neon-cyan md:hidden">
        <Plus className="h-6 w-6" />
      </button>

      <EntryForm open={formOpen} onOpenChange={(o) => { setFormOpen(o); if (!o) setEditing(null); }}
        competencia={month} initialMode={formMode} editing={editing} onSaved={reload} />
      <DeleteEntryDialog target={deleting} onClose={() => setDeleting(null)} onDeleted={reload} />
      <OfxImportModal open={ofxOpen} onOpenChange={setOfxOpen} creditCards={cards} onSuccess={reload} />
    </div>
  );
}

// ── Peças ────────────────────────────────────────────────────

/** Extrato do mês: o saldo passa sozinho de um mês para o outro, como numa conta de banco. */
function BalanceFlow({ month, opening, received, paid, projectedEnd }: { month: string; opening: number; received: number; paid: number; projectedEnd: number }) {
  const now = opening + received - paid;
  const money = (v: number, cls?: string) => <span className={cn("font-mono", cls ?? (v < 0 ? "text-red-400" : "text-zinc-200"))}>{formatCurrency(v)}</span>;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-zinc-800/60 bg-zinc-900/30 px-4 py-2.5 text-xs text-zinc-500">
      <span>Começou {formatMonthYear(month).split(" ")[0].toLowerCase()} com {money(opening)}</span>
      <span className="text-zinc-700">→</span>
      <span>entrou {money(received, "text-emerald-400")}</span>
      <span className="text-zinc-700">·</span>
      <span>saiu {money(paid, "text-purple-300")}</span>
      <span className="text-zinc-700">→</span>
      <span>agora {money(now)}</span>
      <span className="ml-auto text-[11px] text-zinc-600" title="O que sobrar no fim do mês é o saldo inicial do mês seguinte — não precisa lançar de novo.">
        sobra para o mês seguinte: {money(projectedEnd, projectedEnd < 0 ? "text-red-400" : "text-cyan-300")}
      </span>
    </div>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: number; sub: string; tone: "green" | "purple" | "cyan" | "red" }) {
  const color = { green: "text-emerald-400", purple: "text-purple-300", cyan: "text-cyan-300", red: "text-red-400" }[tone];
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
      className="rounded-xl border border-zinc-800/60 bg-[rgba(22,27,38,0.8)] px-4 py-3">
      <p className="text-[10px] font-mono uppercase tracking-widest text-zinc-600">{label}</p>
      <p className={cn("mt-1 font-mono text-lg font-bold leading-tight", color)}>{formatCurrency(value)}</p>
      <p className="mt-0.5 truncate text-[11px] text-zinc-600">{sub}</p>
    </motion.div>
  );
}

function DoneButton({ l, onClick }: { l: Lancamento; onClick: () => void }) {
  const label = l.kind === "receita" ? (l.done ? "Recebido" : "Marcar como recebido") : (l.done ? "Pago" : "Marcar como pago");
  return (
    <button onClick={onClick} title={label} aria-label={label} aria-pressed={l.done}
      className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-all",
        l.done ? "border-emerald-500 bg-emerald-500/20 text-emerald-400" : "border-zinc-600 text-transparent hover:border-emerald-500/60 hover:text-emerald-500/50")}>
      <Check className="h-3.5 w-3.5" />
    </button>
  );
}

function OriginTag({ l, compact }: { l: Lancamento; compact?: boolean }) {
  if (l.origin === "fixo") return <span title="Fixo — repete todo mês" className="inline-flex shrink-0 items-center gap-0.5 text-[10px] text-cyan-500/80"><Repeat2 className="h-3 w-3" />{!compact && "fixo"}</span>;
  if (l.origin === "parcela") return <span title="Compra parcelada" className="inline-flex shrink-0 items-center gap-0.5 font-mono text-[10px] text-fuchsia-400/80"><Layers className="h-3 w-3" />{l.installment_number}/{l.installment_total}</span>;
  if (l.origin === "emprestimo") {
    const loan = l.loan;
    const label = loan ? `${loan.total_installments - loan.remaining_installments + (l.done ? 0 : 1)}/${loan.total_installments}`
      : l.installment_number && l.installment_total ? `${l.installment_number}/${l.installment_total}` : "";
    return <span title={l.debt_id ? "Parcela de dívida (veja em Dívidas)" : "Empréstimo a receber"} className="inline-flex shrink-0 items-center gap-0.5 font-mono text-[10px] text-orange-400/80"><Handshake className="h-3 w-3" />{label}</span>;
  }
  return null;
}

function RowActions({ l, onEdit, onDelete, onDuplicate, onRepeat }: {
  l: Lancamento; onEdit: () => void; onDelete: () => void; onDuplicate: () => void; onRepeat: () => void;
}) {
  const btn = "h-7 w-7 text-zinc-600 hover:text-zinc-200";
  return (
    <div className="flex justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
      {l.origin === "avulso" && (
        <Button variant="ghost" size="icon" className={btn} title="Repetir todo mês" onClick={onRepeat}><Repeat2 className="h-3.5 w-3.5" /></Button>
      )}
      <Button variant="ghost" size="icon" className={btn} title="Duplicar" onClick={onDuplicate}><Copy className="h-3.5 w-3.5" /></Button>
      <Button variant="ghost" size="icon" className={btn} title="Editar" onClick={onEdit}><Pencil className="h-3.5 w-3.5" /></Button>
      <Button variant="ghost" size="icon" className="h-7 w-7 text-zinc-700 hover:text-red-400" title="Excluir" onClick={onDelete}><Trash2 className="h-3.5 w-3.5" /></Button>
    </div>
  );
}

/** Célula que vira input ao clicar. Enter/sair do campo salva, Esc cancela. */
function InlineText({ value, display, placeholder, className, inputMode, onCommit }: {
  value: string;
  display?: string;
  placeholder?: string;
  className?: string;
  inputMode?: "decimal" | "numeric";
  onCommit: (v: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const cancelled = useRef(false);

  if (!editing) {
    return (
      <button type="button" className={cn("block max-w-full rounded px-1.5 py-1 text-left hover:bg-zinc-800/70", className)}
        onClick={() => { setDraft(value); cancelled.current = false; setEditing(true); }} title="Clique para editar">
        {display ?? (value || <span className="text-zinc-700">{placeholder}</span>)}
      </button>
    );
  }
  return (
    <input autoFocus value={draft} inputMode={inputMode} onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") { cancelled.current = true; e.currentTarget.blur(); }
      }}
      onBlur={() => { setEditing(false); if (!cancelled.current) onCommit(draft); }}
      className={cn("w-full rounded border border-cyan-500/50 bg-zinc-900 px-1.5 py-1 text-sm focus:outline-none", className)} />
  );
}

/** Lançamento rápido: descrição + valor + Enter. A categoria vem do histórico daquela descrição. */
let quickHints: DescriptionHint[] | null = null;

function QuickAdd({ month, onAdded, categoriesOf, onOpenFull }: {
  month: string;
  onAdded: () => void;
  categoriesOf: (k: Kind) => { id: string; name: string }[];
  onOpenFull: (m: EntryMode) => void;
}) {
  const [kind, setKind] = useState<Kind>("despesa");
  const [desc, setDesc] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [hints, setHints] = useState<DescriptionHint[]>(quickHints ?? []);
  const [busy, setBusy] = useState(false);
  const descRef = useRef<HTMLInputElement>(null);
  const cats = categoriesOf(kind);
  const hint = hints.find((h) => h.kind === kind && h.description.toLowerCase() === desc.trim().toLowerCase());
  const effectiveCategory = category || hint?.category || (kind === "despesa" ? "Outro" : "Outro");

  function loadHints() {
    if (quickHints) return;
    getDescriptionHints().then((h) => { quickHints = h; setHints(h); }).catch(() => {});
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const value = parseMoney(amount);
    if (!desc.trim()) return descRef.current?.focus();
    if (!(value > 0)) return toast({ title: "Informe o valor", variant: "destructive" });
    setBusy(true);
    const today = new Date();
    const day = month === getCurrentCompetencia() ? today.getDate() : null;
    try {
      if (kind === "receita") {
        await createIncome({ competencia: month, description: desc.trim(), category: effectiveCategory, type: "Variável", amount: value, due_day: day, status: "Recebido" });
      } else {
        await createExpense({
          competencia: month, description: desc.trim(), category: effectiveCategory, type: "Variável", amount: value, due_day: day,
          payment_method: hint?.payment_method ?? "Pix", credit_card_id: hint?.credit_card_id ?? null, status: "Pago",
        });
      }
      quickHints = null;
      setDesc(""); setAmount(""); setCategory("");
      descRef.current?.focus();
      onAdded();
    } catch (err) {
      toast({ title: "Erro ao lançar", description: errorMessage(err), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 rounded-xl border border-zinc-800/60 bg-zinc-900/40 p-2 sm:flex-row sm:items-center">
      <div className="flex shrink-0 rounded-lg border border-zinc-800 p-0.5">
        <button type="button" onClick={() => { setKind("despesa"); setCategory(""); }} title="Despesa"
          className={cn("flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs", kind === "despesa" ? "bg-purple-500/15 text-purple-300" : "text-zinc-500")}>
          <Minus className="h-3 w-3" />Saída
        </button>
        <button type="button" onClick={() => { setKind("receita"); setCategory(""); }} title="Receita"
          className={cn("flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs", kind === "receita" ? "bg-emerald-500/15 text-emerald-300" : "text-zinc-500")}>
          <Plus className="h-3 w-3" />Entrada
        </button>
      </div>
      <input ref={descRef} value={desc} onChange={(e) => setDesc(e.target.value)} onFocus={loadHints} list="quick-hints"
        placeholder={kind === "despesa" ? "Lançamento rápido: ex. Mercado" : "Ex: Freelance"} maxLength={200}
        className="h-9 min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-900/80 px-3 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-cyan-500/50" />
      <datalist id="quick-hints">
        {hints.filter((h) => h.kind === kind).slice(0, 60).map((h) => <option key={h.description} value={h.description} />)}
      </datalist>
      <div className="flex gap-2">
        <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="R$ 0,00"
          className="h-9 w-28 rounded-lg border border-zinc-800 bg-zinc-900/80 px-3 font-mono text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-cyan-500/50" />
        <select value={effectiveCategory} onChange={(e) => setCategory(e.target.value)}
          className="h-9 min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-900/80 px-2 text-xs text-zinc-300 focus:outline-none sm:w-36 sm:flex-none">
          {!cats.some((c) => c.name === effectiveCategory) && <option value={effectiveCategory}>{effectiveCategory}</option>}
          {cats.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
        </select>
        <Button type="submit" size="sm" className="h-9" disabled={busy} title="Lançar (Enter)">
          {kind === "despesa" ? <ArrowDownCircle className="h-4 w-4" /> : <ArrowUpCircle className="h-4 w-4" />}
        </Button>
      </div>
      <button type="button" onClick={() => onOpenFull(kind)} className="hidden shrink-0 px-1 text-[11px] text-zinc-500 hover:text-cyan-400 lg:block">
        mais opções
      </button>
    </form>
  );
}
