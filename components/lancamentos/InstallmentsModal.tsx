"use client";
import { useEffect, useState, useCallback } from "react";
import { CheckCircle2, RotateCcw, Circle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getOrderInstallments, payInstallment, unpayInstallment, getMonthlyPaidTotal } from "@/lib/supabase";
import { getCommissionRate } from "@/lib/commission";
import { formatCurrency, formatDate, formatMonthYear } from "@/lib/utils";
import { toast } from "@/lib/use-toast";
import type { ServiceOrder, OrderInstallment } from "@/lib/types";

interface InstallmentsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  order: ServiceOrder | null;
  onChanged: () => void;
}

/**
 * Gestão das parcelas de uma OS parcelada. Mostra, por parcela, a comissão
 * estimada = valor da parcela × taxa vigente do MÊS de vencimento dela
 * (a mesma taxa que lib/commission.ts aplicaria ao total pago daquele mês
 * hoje — muda se mais vendas entrarem nesse mês, exatamente como a
 * comissão "real" já se recalcula em Finanças).
 */
export function InstallmentsModal({ open, onOpenChange, order, onChanged }: InstallmentsModalProps) {
  const [installments, setInstallments] = useState<OrderInstallment[]>([]);
  const [rateByCompetencia, setRateByCompetencia] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!order) return;
    setLoading(true);
    try {
      const rows = await getOrderInstallments(order.id);
      setInstallments(rows);

      const competencias = [...new Set(rows.map((r) => r.competencia))];
      const totals = await Promise.all(competencias.map((c) => getMonthlyPaidTotal(c)));
      const rates: Record<string, number> = {};
      competencias.forEach((c, i) => { rates[c] = getCommissionRate(totals[i]); });
      setRateByCompetencia(rates);
    } catch {
      toast({ title: "Erro ao carregar parcelas", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [order]);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  async function toggle(installment: OrderInstallment) {
    if (!order || installment.installment_number === 0) return; // sinal já é fixo (pago no ato)
    setBusyId(installment.id);
    try {
      if (installment.status === "Pago") {
        await unpayInstallment(installment.id, order.id);
      } else {
        await payInstallment(installment.id, order.id);
      }
      await load();
      onChanged();
    } catch {
      toast({ title: "Erro ao atualizar parcela", variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  }

  const totalPago = installments.filter((i) => i.status === "Pago").reduce((s, i) => s + i.amount, 0);
  const totalComissao = installments
    .filter((i) => i.status === "Pago")
    .reduce((s, i) => s + i.amount * (rateByCompetencia[i.competencia] ?? 0), 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg bg-zinc-900 border-zinc-800 max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-zinc-100">
            Parcelas — {order?.os_number} <span className="text-zinc-500 font-normal">· {order?.client_name}</span>
          </DialogTitle>
        </DialogHeader>

        {loading ? (
          <div className="py-10 text-center text-sm text-zinc-600 font-mono">Carregando...</div>
        ) : (
          <div className="space-y-3 py-2">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-zinc-800/60 bg-zinc-900/40 px-3 py-2">
                <p className="text-[10px] text-zinc-600 uppercase tracking-wider">Recebido</p>
                <p className="font-mono text-sm font-semibold text-emerald-400">{formatCurrency(totalPago)}</p>
              </div>
              <div className="rounded-lg border border-zinc-800/60 bg-zinc-900/40 px-3 py-2">
                <p className="text-[10px] text-zinc-600 uppercase tracking-wider">Comissão já garantida</p>
                <p className="font-mono text-sm font-semibold text-cyan-400">{formatCurrency(totalComissao)}</p>
              </div>
            </div>

            <div className="space-y-1.5">
              {installments.map((inst) => {
                const rate = rateByCompetencia[inst.competencia] ?? 0;
                const commission = inst.amount * rate;
                const isSinal = inst.installment_number === 0;
                const isPago = inst.status === "Pago";
                return (
                  <div
                    key={inst.id}
                    className="flex items-center gap-3 rounded-lg border border-zinc-800/50 bg-zinc-900/30 px-3 py-2.5"
                  >
                    <button
                      type="button"
                      disabled={isSinal || busyId === inst.id}
                      onClick={() => toggle(inst)}
                      title={isSinal ? "Sinal — recebido no ato" : isPago ? "Marcar como pendente" : "Marcar como pago"}
                      className="shrink-0 disabled:opacity-60 disabled:cursor-default"
                    >
                      {isPago ? (
                        <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                      ) : (
                        <Circle className="h-5 w-5 text-zinc-600 hover:text-zinc-400 transition-colors" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-zinc-200">
                          {isSinal ? "Sinal" : `Parcela ${inst.installment_number}`}
                        </span>
                        <Badge variant={isPago ? "success" : "warning"} pulse={!isPago && !isSinal}>
                          {isPago ? "Pago" : "Pendente"}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-zinc-600 font-mono">
                        Vence {formatDate(inst.due_date)} · {formatMonthYear(inst.competencia)}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="font-mono text-sm font-semibold text-zinc-100">{formatCurrency(inst.amount)}</p>
                      <p className="text-[11px] font-mono text-cyan-400">
                        {isPago ? "+" : "≈"} {formatCurrency(commission)}
                      </p>
                    </div>

                    {!isSinal && (
                      <Button
                        variant="ghost" size="icon"
                        disabled={busyId === inst.id}
                        onClick={() => toggle(inst)}
                        className="h-7 w-7 shrink-0 text-zinc-600 hover:text-zinc-200 hover:bg-zinc-700/50"
                        title={isPago ? "Desfazer" : "Confirmar recebimento"}
                      >
                        {isPago ? <RotateCcw className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>

            <p className="text-[10px] text-zinc-700 font-mono pt-1">
              // comissão estimada pela taxa vigente do mês de vencimento — muda se mais vendas entrarem nesse mês
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
