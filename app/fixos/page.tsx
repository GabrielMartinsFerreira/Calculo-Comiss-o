"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Plus, Pencil, Pause, Play, Trash2, CalendarX2, CreditCard as CardIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader, LoadingBlock, errorMessage } from "@/components/finance/MonthNav";
import { useFinanceRefs } from "@/components/finance/FinanceRefs";
import { CategoryBadge } from "@/components/finance/CategoryIcon";
import {
  createTemplate, deleteTemplate, endTemplate, getTemplates, setTemplateActive, shiftMonth, updateTemplate,
} from "@/lib/finance-db";
import { PAYMENT_METHODS, templateAppliesTo, type Kind, type PaymentMethod, type RecurringTemplate } from "@/lib/finance";
import { cn, formatCurrency, formatMonthYear, formatMonthYearShort, getCurrentCompetencia, moneyToInput, parseMoney } from "@/lib/utils";
import { toast } from "@/lib/use-toast";

const selectCls =
  "flex h-9 w-full rounded-lg border border-zinc-700/60 bg-zinc-900/80 px-3 text-sm text-zinc-100 focus-visible:outline-none focus-visible:border-cyan-500/70";

type Status = "ativo" | "pausado" | "encerrado" | "futuro";

function statusOf(t: RecurringTemplate, today: string): Status {
  if (t.end_month && t.end_month < today) return "encerrado";
  if (!t.active) return "pausado";
  if (t.start_month > today) return "futuro";
  return "ativo";
}

export default function FixosPage() {
  const { ready, categories, cards } = useFinanceRefs();
  const [templates, setTemplates] = useState<RecurringTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<RecurringTemplate | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [newKind, setNewKind] = useState<Kind>("despesa");
  const [confirm, setConfirm] = useState<{ t: RecurringTemplate; action: "end" | "delete" } | null>(null);
  const today = getCurrentCompetencia();

  const load = useCallback(async () => {
    try {
      setTemplates(await getTemplates());
    } catch (err) {
      toast({ title: "Erro ao carregar fixos", description: errorMessage(err), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (ready) load(); }, [ready, load]);

  const current = templates.filter((t) => templateAppliesTo(t, today));
  const fixedIn = current.filter((t) => t.kind === "receita").reduce((s, t) => s + Number(t.amount), 0);
  const fixedOut = current.filter((t) => t.kind === "despesa").reduce((s, t) => s + Number(t.amount), 0);
  const onCard = current.filter((t) => t.kind === "despesa" && t.payment_method === "Cartão de Crédito").reduce((s, t) => s + Number(t.amount), 0);

  const groups = useMemo(() => ({
    receita: templates.filter((t) => t.kind === "receita"),
    despesa: templates.filter((t) => t.kind === "despesa"),
  }), [templates]);

  async function togglePause(t: RecurringTemplate) {
    try {
      await setTemplateActive(t, !t.active);
      toast({ title: t.active ? "Fixo pausado" : "Fixo reativado", description: t.active ? "Não será lançado nos próximos meses." : "Volta a aparecer nos próximos meses.", variant: "success" });
      load();
    } catch (err) {
      toast({ title: "Erro", description: errorMessage(err), variant: "destructive" });
    }
  }

  async function runConfirm() {
    if (!confirm) return;
    try {
      if (confirm.action === "end") {
        await endTemplate(confirm.t.id, shiftMonth(today, 1));
        toast({ title: "Fixo encerrado", description: `Último mês: ${formatMonthYear(today)}.`, variant: "success" });
      } else {
        await deleteTemplate(confirm.t);
        toast({ title: "Fixo excluído", description: "Os meses já pagos continuam no histórico.", variant: "success" });
      }
      setConfirm(null);
      load();
    } catch (err) {
      toast({ title: "Erro", description: errorMessage(err), variant: "destructive" });
    }
  }

  function openNew(kind: Kind) {
    setEditing(null);
    setNewKind(kind);
    setFormOpen(true);
  }

  return (
    <div className="space-y-6 animate-slide-in">
      <PageHeader section="fixos" title="Fixos do mês" subtitle="Contas e receitas que se repetem — aparecem sozinhas em cada mês novo">
        <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => openNew("receita")}><Plus className="h-4 w-4" />Receita fixa</Button>
        <Button size="sm" className="h-9 gap-1.5" onClick={() => openNew("despesa")}><Plus className="h-4 w-4" />Despesa fixa</Button>
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Receitas fixas" value={fixedIn} cls="text-emerald-400" />
        <Stat label="Despesas fixas" value={fixedOut} cls="text-purple-300" />
        <Stat label="Sobra garantida" value={fixedIn - fixedOut} cls={fixedIn - fixedOut >= 0 ? "text-cyan-300" : "text-red-400"} hint="receitas fixas − despesas fixas" />
        <Stat label="Fixos no cartão" value={onCard} cls="text-pink-300" />
      </div>

      {loading ? <LoadingBlock label="Carregando fixos…" /> : (
        <div className="grid gap-5 lg:grid-cols-2">
          {(["despesa", "receita"] as const).map((kind) => (
            <Card key={kind}>
              <CardHeader className="pb-3">
                <CardTitle className={cn("text-sm", kind === "receita" ? "text-emerald-400" : "text-purple-300")}>
                  {kind === "receita" ? "Receitas fixas" : "Despesas fixas"}
                  <span className="ml-2 font-mono text-[11px] text-zinc-600">{groups[kind].length}</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5">
                {groups[kind].length === 0 && (
                  <div className="py-8 text-center">
                    <p className="text-sm text-zinc-600">{kind === "receita" ? "Ex.: salário, aluguel que você recebe." : "Ex.: aluguel, internet, academia, streaming."}</p>
                    <Button variant="neon" size="sm" className="mt-3" onClick={() => openNew(kind)}>+ Adicionar</Button>
                  </div>
                )}
                {groups[kind].map((t, i) => {
                  const st = statusOf(t, today);
                  return (
                    <motion.div key={t.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }}
                      className={cn("group flex items-center gap-3 rounded-lg border border-zinc-800/50 bg-zinc-900/30 px-3 py-2.5 hover:border-zinc-700/60",
                        st !== "ativo" && "opacity-60")}>
                      <CategoryBadge categories={categories} kind={t.kind} name={t.category} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-zinc-200">{t.description}</p>
                        <p className="flex flex-wrap items-center gap-x-2 text-[11px] text-zinc-600">
                          <span>{t.day_of_month ? `todo dia ${t.day_of_month}` : "sem dia fixo"}</span>
                          <span>· {t.category}</span>
                          {t.payment_method === "Cartão de Crédito" && (
                            <span className="inline-flex items-center gap-0.5 text-pink-400/70"><CardIcon className="h-3 w-3" />{cards.find((c) => c.id === t.credit_card_id)?.name ?? <span className="text-amber-400">sem cartão escolhido — não entra na fatura</span>}</span>
                          )}
                          {st === "pausado" && <span className="text-amber-400">· pausado</span>}
                          {st === "encerrado" && <span className="text-zinc-500">· encerrado em {formatMonthYearShort(t.end_month!)}</span>}
                          {st === "futuro" && <span className="text-cyan-400">· começa {formatMonthYearShort(t.start_month)}</span>}
                          {st === "ativo" && t.end_month && <span>· até {formatMonthYearShort(t.end_month)}</span>}
                        </p>
                      </div>
                      <span className={cn("shrink-0 font-mono text-sm font-semibold", t.kind === "receita" ? "text-emerald-400" : "text-purple-300")}>
                        {formatCurrency(Number(t.amount))}
                      </span>
                      <div className="flex shrink-0 gap-0.5 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-zinc-600 hover:text-zinc-200" title="Editar"
                          onClick={() => { setEditing(t); setFormOpen(true); }}><Pencil className="h-3.5 w-3.5" /></Button>
                        {st !== "encerrado" && (
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-zinc-600 hover:text-amber-300" title={t.active ? "Pausar" : "Reativar"}
                            onClick={() => togglePause(t)}>{t.active ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}</Button>
                        )}
                        {st === "ativo" && (
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-zinc-600 hover:text-zinc-200" title="Encerrar após este mês"
                            onClick={() => setConfirm({ t, action: "end" })}><CalendarX2 className="h-3.5 w-3.5" /></Button>
                        )}
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-zinc-700 hover:text-red-400" title="Excluir"
                          onClick={() => setConfirm({ t, action: "delete" })}><Trash2 className="h-3.5 w-3.5" /></Button>
                      </div>
                    </motion.div>
                  );
                })}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <TemplateForm open={formOpen} onOpenChange={setFormOpen} editing={editing} initialKind={newKind} onSaved={load} />

      <Dialog open={!!confirm} onOpenChange={(o) => { if (!o) setConfirm(null); }}>
        <DialogContent className="sm:max-w-sm bg-zinc-900 border-zinc-800">
          <DialogHeader>
            <DialogTitle className="text-zinc-100">{confirm?.action === "end" ? "Encerrar fixo" : "Excluir fixo"}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-zinc-400">
            {confirm?.action === "end"
              ? <>“{confirm?.t.description}” fica até <span className="capitalize">{formatMonthYear(today)}</span> e não aparece mais a partir do mês que vem.</>
              : <>“{confirm?.t.description}” deixa de se repetir. Os lançamentos pendentes deste mês em diante são removidos; o que já foi pago continua no histórico.</>}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)}>Cancelar</Button>
            <Button variant="destructive" onClick={runConfirm}>{confirm?.action === "end" ? "Encerrar" : "Excluir"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Stat({ label, value, cls, hint }: { label: string; value: number; cls: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-zinc-800/60 bg-[rgba(22,27,38,0.8)] px-4 py-3" title={hint}>
      <p className="text-[10px] font-mono uppercase tracking-widest text-zinc-600">{label}</p>
      <p className={cn("mt-1 font-mono text-lg font-bold", cls)}>{formatCurrency(value)}</p>
      <p className="text-[11px] text-zinc-600">por mês</p>
    </div>
  );
}

function TemplateForm({ open, onOpenChange, editing, initialKind, onSaved }: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  editing: RecurringTemplate | null;
  initialKind: Kind;
  onSaved: () => void;
}) {
  const { categoriesOf, cards, accounts, defaultAccount, month: selectedMonth } = useFinanceRefs();
  const today = getCurrentCompetencia();
  // Fixo novo começa no mês que está aberto no app (ex.: cadastrando o Amil de novembro com novembro aberto).
  const startDefault = selectedMonth || today;
  const [kind, setKind] = useState<Kind>(initialKind);
  const [f, setF] = useState({ description: "", amount: "", category: "", day: "", payment_method: "Pix" as PaymentMethod, credit_card_id: "", account_id: "", start_month: today, end_month: "", applyFrom: today });
  const [saving, setSaving] = useState(false);
  const cats = categoriesOf(kind);
  const months = useMemo(() => Array.from({ length: 25 }, (_, i) => shiftMonth(today, i - 12)), [today]);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setKind(editing.kind);
      setF({
        description: editing.description, amount: moneyToInput(Number(editing.amount)), category: editing.category,
        day: editing.day_of_month ? String(editing.day_of_month) : "", payment_method: editing.payment_method ?? "Pix",
        credit_card_id: editing.credit_card_id ?? "", account_id: editing.account_id ?? "",
        start_month: editing.start_month, end_month: editing.end_month ?? "", applyFrom: today > editing.start_month ? today : editing.start_month,
      });
    } else {
      setKind(initialKind);
      setF({ description: "", amount: "", category: "", day: "", payment_method: "Pix", credit_card_id: "", account_id: "", start_month: startDefault, end_month: "", applyFrom: today });
    }
  }, [open, editing?.id, initialKind]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (open && !f.category && cats[0]) setF((p) => ({ ...p, category: cats[0].name }));
  }, [open, cats, f.category]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const amount = parseMoney(f.amount);
      if (!(amount >= 0)) throw new Error("Valor inválido");
      const day = f.day ? parseInt(f.day) : null;
      const isCard = kind === "despesa" && f.payment_method === "Cartão de Crédito";
      if (isCard && !f.credit_card_id) {
        throw new Error(cards.length ? "Escolha em qual cartão cai essa cobrança — sem isso ela não entra em nenhuma fatura." : "Cadastre o cartão em Contas → Cartões primeiro.");
      }
      const payload = {
        kind, description: f.description.trim(), category: f.category, amount, day_of_month: day,
        payment_method: kind === "despesa" ? f.payment_method : null,
        credit_card_id: isCard ? f.credit_card_id || null : null,
        account_id: f.account_id || null,
        start_month: f.start_month, end_month: f.end_month || null, active: editing ? editing.active : true,
      };
      if (editing) {
        await updateTemplate(editing.id, payload, f.applyFrom);
        toast({ title: "Fixo atualizado", description: `Vale a partir de ${formatMonthYear(f.applyFrom)}.`, variant: "success" });
      } else {
        await createTemplate(payload);
        toast({ title: "Fixo criado", description: "Já aparece nos lançamentos a partir do mês inicial.", variant: "success" });
      }
      onSaved();
      onOpenChange(false);
    } catch (err) {
      toast({ title: "Não foi possível salvar", description: errorMessage(err), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md bg-zinc-900 border-zinc-800 max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className={kind === "receita" ? "text-emerald-400" : "text-purple-300"}>
            {editing ? "Editar fixo" : kind === "receita" ? "Nova receita fixa" : "Nova despesa fixa"}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3 py-1">
          {!editing && (
            <div className="grid grid-cols-2 gap-1.5">
              {(["despesa", "receita"] as const).map((k) => (
                <button key={k} type="button" onClick={() => { setKind(k); set("category", ""); }}
                  className={cn("rounded-lg border px-2 py-2 text-xs", kind === k
                    ? k === "receita" ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300" : "border-purple-500/50 bg-purple-500/10 text-purple-300"
                    : "border-zinc-800 text-zinc-500")}>
                  {k === "receita" ? "Receita" : "Despesa"}
                </button>
              ))}
            </div>
          )}
          <div className="space-y-1.5">
            <Label className="text-xs text-zinc-400">Descrição</Label>
            <Input value={f.description} onChange={(e) => set("description", e.target.value)} placeholder="Ex: Aluguel, Netflix, Salário" required maxLength={200} autoFocus />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-400">Valor mensal (R$)</Label>
              <Input value={f.amount} onChange={(e) => set("amount", e.target.value)} inputMode="decimal" className="font-mono" placeholder="0,00" required />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-400">Todo dia</Label>
              <Input type="number" min={1} max={31} value={f.day} onChange={(e) => set("day", e.target.value)} className="font-mono" placeholder="Ex: 10" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-zinc-400">Categoria</Label>
            <select className={selectCls} value={f.category} onChange={(e) => set("category", e.target.value)}>
              {!cats.some((c) => c.name === f.category) && f.category && <option value={f.category}>{f.category}</option>}
              {cats.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
            </select>
          </div>
          {kind === "despesa" && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs text-zinc-400">Pagamento</Label>
                <select className={selectCls} value={f.payment_method} onChange={(e) => {
                  const pm = e.target.value as PaymentMethod;
                  // escolheu cartão: já seleciona o cartão se houver um só (ou o primeiro)
                  setF((p) => ({ ...p, payment_method: pm, credit_card_id: pm === "Cartão de Crédito" && !p.credit_card_id ? cards[0]?.id ?? "" : p.credit_card_id }));
                }}>
                  {PAYMENT_METHODS.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
              {f.payment_method === "Cartão de Crédito" && (
                <div className="space-y-1.5">
                  <Label className="text-xs text-zinc-400">Cartão</Label>
                  <select className={selectCls} value={f.credit_card_id} onChange={(e) => set("credit_card_id", e.target.value)}>
                    <option value="">Escolher…</option>
                    {cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              )}
            </div>
          )}
          {accounts.length > 1 && (
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-400">Conta</Label>
              <select className={selectCls} value={f.account_id} onChange={(e) => set("account_id", e.target.value)}>
                <option value="">{defaultAccount ? `${defaultAccount.name} (padrão)` : "Conta padrão"}</option>
                {accounts.filter((a) => !a.archived).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-400">Começa em</Label>
              <select className={cn(selectCls, "capitalize")} value={f.start_month} onChange={(e) => set("start_month", e.target.value)}>
                {!months.includes(f.start_month) && <option value={f.start_month}>{formatMonthYear(f.start_month)}</option>}
                {months.map((m) => <option key={m} value={m}>{formatMonthYear(m)}</option>)}
              </select>
              <p className="text-[11px] text-zinc-600">Aparece sozinho deste mês em diante — pode ser um mês que já passou.</p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-400">Termina em</Label>
              <select className={cn(selectCls, "capitalize")} value={f.end_month} onChange={(e) => set("end_month", e.target.value)}>
                <option value="">Sem fim</option>
                {f.end_month && !months.includes(f.end_month) && <option value={f.end_month}>{formatMonthYear(f.end_month)}</option>}
                {months.filter((m) => m >= f.start_month).map((m) => <option key={m} value={m}>{formatMonthYear(m)}</option>)}
              </select>
            </div>
          </div>
          {editing && (
            <div className="space-y-1.5 rounded-lg border border-cyan-500/15 bg-cyan-500/5 p-3">
              <Label className="text-xs text-zinc-400">A mudança vale a partir de</Label>
              <select className={cn(selectCls, "capitalize")} value={f.applyFrom} onChange={(e) => set("applyFrom", e.target.value)}>
                {months.filter((m) => m >= editing.start_month).map((m) => <option key={m} value={m}>{formatMonthYear(m)}</option>)}
              </select>
              <p className="text-[11px] text-zinc-500">Meses anteriores e lançamentos já pagos não mudam.</p>
            </div>
          )}
          <DialogFooter className="pt-1">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
            <Button type="submit" disabled={saving}>{saving ? "Salvando…" : "Salvar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
