"use client";
import { useState, useEffect, useMemo } from "react";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RotateCcw } from "lucide-react";
import { createOrder, updateOrder } from "@/lib/supabase";
import { getCompetencia, formatCurrency, formatDate } from "@/lib/utils";
import { previewInstallmentSchedule, evenSplit } from "@/lib/installments";
import { useModulePrefs } from "@/components/layout/ModulePrefsContext";
import { FEATURE_DEFAULT_PARCELADO } from "@/lib/modules";
import { toast } from "@/lib/use-toast";
import type { ServiceOrder, PaymentMethod, OrderStatus, PaymentType } from "@/lib/types";

interface OSFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  order?: ServiceOrder | null;
  onSuccess: () => void;
}

const baseEmptyForm = {
  os_number: "",
  client_name: "",
  order_date: format(new Date(), "yyyy-MM-dd"),
  order_value: "",
  payment_method: "" as PaymentMethod | "",
  status: "Pendente" as OrderStatus,
  payment_type: "avista" as PaymentType,
  down_payment: "",
  installment_count: "3",
};

export function OSForm({ open, onOpenChange, order, onSuccess }: OSFormProps) {
  const { isFeatureOn } = useModulePrefs();
  const [form, setForm] = useState(() => (order ? fromOrder(order) : baseEmptyForm));
  const [loading, setLoading] = useState(false);
  // Valor de cada parcela 1..N, editável — nem todo projeto é dividido
  // igualmente. Populado com a divisão automática e redistribuído sob demanda.
  const [customAmounts, setCustomAmounts] = useState<string[]>([]);
  // false = ainda mostrando a divisão automática (recalcula sozinha se
  // total/sinal/nº de parcelas mudarem); true = usuário editou algum valor
  // à mão (para de recalcular por conta própria, só via "Redistribuir").
  const [amountsTouched, setAmountsTouched] = useState(false);
  const isEditing = !!order;
  // Trava o tipo (e a estrutura financeira) de uma OS parcelada já existente —
  // pode já ter parcela paga. Gerencie as parcelas pela tabela de Lançamentos.
  const isLockedParceled = isEditing && order!.payment_type === "parcelado";

  function fromOrder(o: ServiceOrder) {
    return {
      os_number: o.os_number,
      client_name: o.client_name,
      order_date: o.order_date,
      order_value: o.order_value.toString(),
      payment_method: o.payment_method,
      status: o.status,
      payment_type: o.payment_type,
      down_payment: o.down_payment != null ? o.down_payment.toString() : "",
      installment_count: "3",
    };
  }

  // Reinicializa o formulário sempre que o diálogo abre ou o alvo de edição muda.
  // Necessário porque o componente é montado uma vez fora do DialogContent.
  useEffect(() => {
    if (!open) return;
    setForm(
      order
        ? fromOrder(order)
        : {
            ...baseEmptyForm,
            order_date: format(new Date(), "yyyy-MM-dd"),
            payment_type: isFeatureOn(FEATURE_DEFAULT_PARCELADO, false) ? "parcelado" : "avista",
          }
    );
    setCustomAmounts([]);
    setAmountsTouched(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- isFeatureOn muda de identidade a cada render; só nos importa o valor no momento em que o diálogo abre
  }, [open, order?.id]);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  const isParcelado = form.payment_type === "parcelado";
  const orderValueNum = parseFloat(form.order_value.replace(",", "."));
  const downPaymentNum = parseFloat((form.down_payment || "0").replace(",", "."));
  const installmentCountNum = parseInt(form.installment_count || "0", 10);
  const remainingExpected = !isNaN(orderValueNum) && !isNaN(downPaymentNum)
    ? Math.round((orderValueNum - downPaymentNum) * 100) / 100 : 0;

  // Enquanto o usuário não editar nenhuma parcela à mão, o preview
  // acompanha automaticamente total/sinal/nº de parcelas (divisão igual).
  // Após a 1ª edição manual, para de recalcular sozinho — só via "Redistribuir".
  useEffect(() => {
    if (!isParcelado || isLockedParceled || amountsTouched) return;
    const count = isNaN(installmentCountNum) ? 0 : Math.max(0, installmentCountNum);
    const defaults = evenSplit(isNaN(orderValueNum) ? 0 : orderValueNum, isNaN(downPaymentNum) ? 0 : downPaymentNum, count);
    setCustomAmounts(defaults.map((v) => v.toString()));
  }, [installmentCountNum, orderValueNum, downPaymentNum, isParcelado, isLockedParceled, amountsTouched]);

  function editAmount(index: number, value: string) {
    setAmountsTouched(true);
    setCustomAmounts((prev) => prev.map((v, i) => (i === index ? value : v)));
  }

  function redistribute() {
    const defaults = evenSplit(orderValueNum || 0, downPaymentNum || 0, installmentCountNum || 0);
    setCustomAmounts(defaults.map((v) => v.toString()));
    setAmountsTouched(false);
  }

  const customAmountsNum = customAmounts.map((v) => parseFloat((v || "0").replace(",", ".")));
  const customSum = Math.round(customAmountsNum.reduce((s, v) => s + (isNaN(v) ? 0 : v), 0) * 100) / 100;
  const sumMismatch = isParcelado && !isLockedParceled && installmentCountNum > 0 && Math.abs(customSum - remainingExpected) > 0.01;

  // Preview do cronograma — ajuda a conferir antes de salvar. Só para OS novas.
  const preview = useMemo(() => {
    if (!isParcelado || isLockedParceled) return null;
    if (isNaN(orderValueNum) || orderValueNum <= 0) return null;
    if (isNaN(downPaymentNum) || downPaymentNum < 0 || downPaymentNum > orderValueNum) return null;
    if (isNaN(installmentCountNum) || installmentCountNum < 0) return null;
    if (!form.order_date) return null;
    const custom = customAmountsNum.every((v) => !isNaN(v) && v > 0) && customAmountsNum.length === installmentCountNum
      ? customAmountsNum : undefined;
    try {
      return previewInstallmentSchedule(orderValueNum, downPaymentNum, installmentCountNum, form.order_date, custom);
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- customAmountsNum é recalculado a cada render a partir de customAmounts
  }, [isParcelado, isLockedParceled, orderValueNum, downPaymentNum, installmentCountNum, form.order_date, customAmounts]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.payment_method) return;
    const value = orderValueNum;
    if (isNaN(value) || value <= 0) {
      toast({ title: "Valor inválido", description: "Informe um valor maior que zero.", variant: "destructive" });
      return;
    }
    if (isParcelado && !isLockedParceled) {
      if (isNaN(downPaymentNum) || downPaymentNum < 0) {
        toast({ title: "Sinal inválido", description: "Informe um valor de sinal válido (pode ser 0).", variant: "destructive" });
        return;
      }
      if (downPaymentNum > value) {
        toast({ title: "Sinal maior que o total", description: "O sinal não pode ser maior que o valor total.", variant: "destructive" });
        return;
      }
      if (isNaN(installmentCountNum) || installmentCountNum < 1) {
        toast({ title: "Número de parcelas inválido", description: "Informe ao menos 1 parcela para o restante.", variant: "destructive" });
        return;
      }
      if (customAmountsNum.some((v) => isNaN(v) || v <= 0)) {
        toast({ title: "Valor de parcela inválido", description: "Toda parcela precisa de um valor maior que zero.", variant: "destructive" });
        return;
      }
    }
    setLoading(true);
    try {
      const payload = {
        os_number: form.os_number.trim(),
        client_name: form.client_name.trim(),
        order_date: form.order_date,
        order_value: value,
        payment_method: form.payment_method as PaymentMethod,
        status: form.status,
        payment_type: form.payment_type,
        down_payment: isParcelado ? downPaymentNum : null,
        competencia: getCompetencia(form.order_date),
      };
      if (isEditing) {
        await updateOrder(order.id, payload);
        toast({ title: "OS atualizada!", variant: "success" });
      } else {
        await createOrder(payload, isParcelado ? installmentCountNum : 0, isParcelado ? customAmountsNum : undefined);
        toast({ title: "OS cadastrada!", variant: "success" });
        setForm(baseEmptyForm);
      }
      onSuccess();
      onOpenChange(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message
        : typeof err === "object" && err !== null && "message" in err
        ? String((err as { message: unknown }).message)
        : JSON.stringify(err);
      toast({ title: "Erro ao salvar OS", description: msg, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md bg-zinc-900 border-zinc-800 max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-zinc-100">
            {isEditing ? "Editar OS" : "Nova Ordem de Serviço"}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="grid gap-4 py-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-400">Número da OS</Label>
              <Input placeholder="OS3994" value={form.os_number} onChange={(e) => set("os_number", e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-400">Data</Label>
              <Input type="date" value={form.order_date} onChange={(e) => set("order_date", e.target.value)} required />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs text-zinc-400">Nome do Cliente</Label>
            <Input placeholder="Nome do cliente" value={form.client_name} onChange={(e) => set("client_name", e.target.value)} required />
          </div>

          {/* Tipo de comissão — método atual (à vista) x novo (parcelado) */}
          <div className="space-y-1.5">
            <Label className="text-xs text-zinc-400">Tipo de Comissão</Label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isLockedParceled}
                onClick={() => set("payment_type", "avista")}
                className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                  !isParcelado ? "border-cyan-500/70 bg-cyan-500/10 text-cyan-400" : "border-zinc-700 bg-zinc-900/60 text-zinc-400 hover:border-zinc-600"
                }`}
              >
                À Vista
              </button>
              <button
                type="button"
                disabled={isLockedParceled}
                onClick={() => set("payment_type", "parcelado")}
                className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                  isParcelado ? "border-cyan-500/70 bg-cyan-500/10 text-cyan-400" : "border-zinc-700 bg-zinc-900/60 text-zinc-400 hover:border-zinc-600"
                }`}
              >
                Parcelado
              </button>
            </div>
            {isLockedParceled && (
              <p className="text-[11px] text-zinc-600">
                Estrutura travada após a criação — gerencie as parcelas pelo ícone na tabela de Lançamentos.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-400">{isParcelado ? "Valor Total (R$)" : "Valor (R$)"}</Label>
              <Input placeholder="0,00" value={form.order_value} onChange={(e) => set("order_value", e.target.value)} required disabled={isLockedParceled} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-400">Método de Pagamento</Label>
              <Select value={form.payment_method} onValueChange={(v) => set("payment_method", v as PaymentMethod)}>
                <SelectTrigger className="bg-zinc-900 border-zinc-700">
                  <SelectValue placeholder="Selecione..." />
                </SelectTrigger>
                <SelectContent className="bg-zinc-900 border-zinc-700">
                  <SelectItem value="Pix">Pix</SelectItem>
                  <SelectItem value="Boleto">Boleto</SelectItem>
                  <SelectItem value="Cartão">Cartão</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {isParcelado ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs text-zinc-400">Sinal recebido (R$)</Label>
                  <Input
                    placeholder="0,00"
                    value={form.down_payment}
                    onChange={(e) => set("down_payment", e.target.value)}
                    disabled={isLockedParceled}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-zinc-400">Nº de Parcelas (restante)</Label>
                  <Input
                    type="number"
                    min={1}
                    placeholder="3"
                    value={form.installment_count}
                    onChange={(e) => set("installment_count", e.target.value)}
                    disabled={isLockedParceled}
                  />
                </div>
              </div>

              {preview && (
                <div className="rounded-lg border border-zinc-800/60 bg-zinc-900/40 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-mono text-cyan-500/70 uppercase tracking-widest">// cronograma</p>
                    <button
                      type="button"
                      onClick={redistribute}
                      className="flex items-center gap-1 text-[10px] text-zinc-500 hover:text-cyan-400 transition-colors"
                      title="Redistribuir o restante em partes iguais"
                    >
                      <RotateCcw className="h-2.5 w-2.5" /> Redistribuir igualmente
                    </button>
                  </div>

                  {preview.map((p) => (
                    <div key={p.number} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-zinc-400 shrink-0">
                        {p.number === 0 ? "Sinal (recebido agora)" : `Parcela ${p.number}/${installmentCountNum}`}
                        <span className="text-zinc-600 ml-1.5 font-mono hidden sm:inline">{formatDate(p.dueDate)}</span>
                      </span>
                      {p.number === 0 ? (
                        <span className="font-mono text-zinc-200">{formatCurrency(p.amount)}</span>
                      ) : (
                        <div className="flex items-center gap-1">
                          <span className="text-zinc-600 font-mono">R$</span>
                          <Input
                            value={customAmounts[p.number - 1] ?? ""}
                            onChange={(e) => editAmount(p.number - 1, e.target.value)}
                            className="h-7 w-24 text-right font-mono text-xs px-2"
                          />
                        </div>
                      )}
                    </div>
                  ))}

                  <div className={`flex items-center justify-between text-[10px] pt-1.5 border-t border-zinc-800/50 ${sumMismatch ? "text-amber-400" : "text-zinc-600"}`}>
                    <span>Soma das parcelas: <span className="font-mono">{formatCurrency(customSum)}</span></span>
                    <span>Restante esperado: <span className="font-mono">{formatCurrency(remainingExpected)}</span></span>
                  </div>
                  {sumMismatch && (
                    <p className="text-[10px] text-amber-400">
                      A soma não bate com o restante (valor total − sinal) — tudo bem se foi negociado assim, cada parcela é independente.
                    </p>
                  )}
                  <p className="text-[10px] text-zinc-600 pt-1 border-t border-zinc-800/50">
                    Sua comissão é calculada por parcela, na taxa vigente do mês em que ela é paga — ver "Gerenciar Parcelas" após salvar.
                  </p>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-400">Status</Label>
              <Select value={form.status} onValueChange={(v) => set("status", v as OrderStatus)}>
                <SelectTrigger className="bg-zinc-900 border-zinc-700">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-zinc-900 border-zinc-700">
                  <SelectItem value="Pendente">Pendente</SelectItem>
                  <SelectItem value="Pago">Pago</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? "Salvando..." : isEditing ? "Salvar" : "Cadastrar OS"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
