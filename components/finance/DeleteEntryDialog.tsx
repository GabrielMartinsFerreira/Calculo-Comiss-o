"use client";
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { deleteLancamento, type DeleteScope } from "@/lib/finance-db";
import type { Lancamento } from "@/lib/finance";
import { formatCurrency } from "@/lib/utils";
import { toast } from "@/lib/use-toast";
import { errorMessage } from "./MonthNav";

/** Confirmação de exclusão — pergunta o alcance quando é fixo ou parcela. */
export function DeleteEntryDialog({ target, onClose, onDeleted }: {
  target: Lancamento | null;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState(false);

  async function run(scope: DeleteScope) {
    if (!target) return;
    setBusy(true);
    try {
      await deleteLancamento(target, scope);
      toast({
        title: scope === "future" ? "Fixo encerrado" : scope === "purchase" ? "Compra parcelada excluída" : "Lançamento excluído",
        variant: "success",
      });
      onDeleted();
      onClose();
    } catch (err) {
      toast({ title: "Erro ao excluir", description: errorMessage(err), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  const isFixo = !!target?.template_id;
  const isParcela = !!target?.purchase_id;

  return (
    <Dialog open={!!target} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-sm bg-zinc-900 border-zinc-800">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-zinc-100"><Trash2 className="h-4 w-4 text-red-400" />Excluir lançamento</DialogTitle>
        </DialogHeader>
        {target && (
          <div className="space-y-3 py-1">
            <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2">
              <p className="text-sm text-zinc-200">{target.description}</p>
              <p className="font-mono text-xs text-zinc-500">{formatCurrency(target.amount)}{isParcela && ` · parcela ${target.installment_number}/${target.installment_total}`}</p>
            </div>
            {isFixo && <p className="text-xs text-zinc-500">Este é um lançamento <span className="text-cyan-400">fixo</span>. Quer tirar só deste mês ou parar de repetir?</p>}
            {isParcela && <p className="text-xs text-zinc-500">Esta é uma parcela. Quer excluir só ela ou a compra inteira (todas as parcelas)?</p>}
            <div className="grid gap-2">
              <Button variant="destructive" disabled={busy} onClick={() => run("this")}>
                {isFixo ? "Só deste mês" : isParcela ? "Só esta parcela" : "Excluir"}
              </Button>
              {isFixo && (
                <Button variant="destructive" disabled={busy} onClick={() => run("future")}>Deste mês em diante (encerrar fixo)</Button>
              )}
              {isParcela && (
                <Button variant="destructive" disabled={busy} onClick={() => run("purchase")}>Compra inteira</Button>
              )}
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
