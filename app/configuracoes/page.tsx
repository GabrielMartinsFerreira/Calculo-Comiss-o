"use client";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Plus, Pencil, Archive, ArchiveRestore, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader, errorMessage } from "@/components/finance/MonthNav";
import { useFinanceRefs } from "@/components/finance/FinanceRefs";
import { CategoryBadge, ICON_KEYS, IconGlyph } from "@/components/finance/CategoryIcon";
import { ColorPicker } from "@/components/finance/ColorPicker";
import { useModulePrefs } from "@/components/layout/ModulePrefsContext";
import { TOGGLEABLE_MODULES } from "@/lib/modules";
import { createCategory, deleteCategory, updateCategory } from "@/lib/finance-db";
import { PALETTE, type Category, type Kind } from "@/lib/finance";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/use-toast";

export default function ConfiguracoesPage() {
  const { categories, reload } = useFinanceRefs();
  const { isEnabled, toggle } = useModulePrefs();
  const [kind, setKind] = useState<Kind>("despesa");
  const [form, setForm] = useState<{ open: boolean; editing: Category | null }>({ open: false, editing: null });
  const list = categories.filter((c) => c.kind === kind);

  async function setArchived(c: Category, archived: boolean) {
    try { await updateCategory(c, { archived }); await reload(); }
    catch (err) { toast({ title: "Erro", description: errorMessage(err), variant: "destructive" }); }
  }

  return (
    <div className="space-y-6 animate-slide-in">
      <PageHeader section="configurações" title="Configurações" subtitle="Categorias e o que aparece no menu" />

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-sm">Categorias</CardTitle>
            <div className="flex gap-2">
              <div className="flex rounded-lg border border-zinc-800 p-0.5">
                {(["despesa", "receita"] as const).map((k) => (
                  <button key={k} onClick={() => setKind(k)}
                    className={cn("rounded-md px-3 py-1 text-xs", kind === k ? (k === "despesa" ? "bg-purple-500/15 text-purple-300" : "bg-emerald-500/15 text-emerald-300") : "text-zinc-500")}>
                    {k === "despesa" ? "Despesas" : "Receitas"}
                  </button>
                ))}
              </div>
              <Button size="sm" variant="neon" className="gap-1" onClick={() => setForm({ open: true, editing: null })}><Plus className="h-3.5 w-3.5" />Nova</Button>
            </div>
          </div>
          <p className="text-xs text-zinc-500">Renomear uma categoria atualiza todos os lançamentos antigos. Arquivar esconde dos formulários sem apagar o histórico.</p>
        </CardHeader>
        <CardContent className="grid gap-1.5 sm:grid-cols-2">
          {list.map((c, i) => (
            <motion.div key={c.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.02 }}
              className={cn("group flex items-center gap-2.5 rounded-lg border border-zinc-800/50 bg-zinc-900/30 px-3 py-2", c.archived && "opacity-50")}>
              <CategoryBadge categories={categories} kind={c.kind} name={c.name} size="sm" />
              <span className="flex-1 truncate text-sm text-zinc-200">{c.name}{c.archived && <span className="ml-1.5 text-[10px] text-zinc-600">arquivada</span>}</span>
              <div className="flex gap-0.5 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                <Button variant="ghost" size="icon" className="h-7 w-7" title="Editar" onClick={() => setForm({ open: true, editing: c })}><Pencil className="h-3.5 w-3.5" /></Button>
                <Button variant="ghost" size="icon" className="h-7 w-7" title={c.archived ? "Reativar" : "Arquivar"} onClick={() => setArchived(c, !c.archived)}>
                  {c.archived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
                </Button>
              </div>
            </motion.div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Menu</CardTitle>
          <p className="text-xs text-zinc-500">Esconda o que você não usa. Início, Lançamentos e Configurações ficam sempre visíveis. (Preferência deste aparelho.)</p>
        </CardHeader>
        <CardContent className="space-y-2">
          {TOGGLEABLE_MODULES.map((m) => {
            const on = isEnabled(m.key);
            const Icon = m.icon;
            return (
              <div key={m.key} className="flex items-center gap-3 rounded-lg border border-zinc-800/50 bg-zinc-900/30 px-3 py-2.5">
                <div className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border", on ? "border-cyan-500/30 bg-cyan-500/10" : "border-zinc-800")}>
                  <Icon className={cn("h-4 w-4", on ? "text-cyan-400" : "text-zinc-600")} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className={cn("text-sm", on ? "text-zinc-200" : "text-zinc-500")}>{m.label}</p>
                  <p className="truncate text-[11px] text-zinc-600">{m.description}</p>
                </div>
                <button type="button" role="switch" aria-checked={on} aria-label={`${on ? "Ocultar" : "Mostrar"} ${m.label}`} onClick={() => toggle(m.key)}
                  className={cn("relative h-6 w-11 shrink-0 rounded-full border transition-colors", on ? "border-cyan-400 bg-cyan-500/90" : "border-zinc-700 bg-zinc-800")}>
                  <span className={cn("absolute top-1/2 h-4 w-4 -translate-y-1/2 rounded-full bg-white shadow transition-all", on ? "left-[22px]" : "left-1")} />
                </button>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <CategoryForm state={form} kind={kind} onClose={() => setForm({ open: false, editing: null })} onSaved={reload} />
    </div>
  );
}

function CategoryForm({ state, kind, onClose, onSaved }: { state: { open: boolean; editing: Category | null }; kind: Kind; onClose: () => void; onSaved: () => Promise<void> }) {
  const e = state.editing;
  const [f, setF] = useState({ name: "", color: PALETTE[0], icon: "tag" });
  useEffect(() => {
    if (state.open) setF(e ? { name: e.name, color: e.color, icon: e.icon } : { name: "", color: PALETTE[0], icon: "tag" });
  }, [state.open, e?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    try {
      if (e) await updateCategory(e, { name: f.name.trim(), color: f.color, icon: f.icon });
      else await createCategory({ kind, name: f.name.trim(), color: f.color, icon: f.icon });
      await onSaved();
      toast({ title: e ? "Categoria atualizada" : "Categoria criada", variant: "success" });
      onClose();
    } catch (err) { toast({ title: "Erro", description: errorMessage(err), variant: "destructive" }); }
  }

  async function remove() {
    if (!e || !window.confirm(`Excluir “${e.name}”? Os lançamentos antigos mantêm o nome, só perdem a cor/ícone. Prefira arquivar.`)) return;
    try { await deleteCategory(e.id); await onSaved(); onClose(); }
    catch (err) { toast({ title: "Erro", description: errorMessage(err), variant: "destructive" }); }
  }

  return (
    <Dialog open={state.open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-sm bg-zinc-900 border-zinc-800">
        <DialogHeader><DialogTitle className="text-zinc-100">{e ? "Editar categoria" : `Nova categoria de ${kind}`}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border" style={{ color: f.color, borderColor: `${f.color}40`, backgroundColor: `${f.color}14` }}>
              <IconGlyph icon={f.icon} className="h-4 w-4" />
            </span>
            <Input value={f.name} onChange={(x) => setF({ ...f, name: x.target.value })} placeholder="Nome" required maxLength={60} autoFocus />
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
            {e && <Button type="button" variant="destructive" className="mr-auto" onClick={remove}><Trash2 className="h-3.5 w-3.5" /></Button>}
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit">Salvar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
