import { addMonths, format, parseISO } from "date-fns";
import { getCompetencia } from "./utils";
import type { OrderInstallmentInsert } from "./types";

/**
 * Gera o cronograma de parcelas de uma OS parcelada: a "parcela 0" é o
 * sinal (down_payment), criada já 'Pago' na data da venda — só entra no
 * cronograma quando o sinal é > 0 (o CHECK do banco exige amount > 0 em
 * order_installments; sinal de R$0 não é um evento de caixa real, então
 * simplesmente não gera parcela 0). As parcelas 1..N são o restante,
 * divididas em partes iguais (a última absorve o resto do arredondamento),
 * vencendo em meses consecutivos a partir do mês seguinte à venda.
 *
 * Puro — não toca o Supabase. `serviceOrderId` só é necessário porque
 * o insert de `order_installments` exige a FK; chame depois de criar a OS.
 */
export function buildInstallmentSchedule(
  serviceOrderId: string,
  orderValue: number,
  downPayment: number,
  numInstallments: number,
  orderDate: string
): OrderInstallmentInsert[] {
  const schedule: OrderInstallmentInsert[] = [];

  if (downPayment > 0) {
    schedule.push({
      service_order_id: serviceOrderId,
      installment_number: 0,
      amount: downPayment,
      due_date: orderDate,
      competencia: getCompetencia(orderDate),
      status: "Pago",
      paid_at: new Date().toISOString(),
    });
  }

  const remaining = Math.round((orderValue - downPayment) * 100) / 100;
  if (numInstallments > 0 && remaining > 0) {
    const base = Math.floor((remaining / numInstallments) * 100) / 100;
    let allocated = 0;
    for (let i = 1; i <= numInstallments; i++) {
      const isLast = i === numInstallments;
      const amount = isLast ? Math.round((remaining - allocated) * 100) / 100 : base;
      allocated += amount;
      const dueDate = addMonths(parseISO(orderDate), i);
      schedule.push({
        service_order_id: serviceOrderId,
        installment_number: i,
        amount,
        due_date: format(dueDate, "yyyy-MM-dd"),
        competencia: getCompetencia(dueDate),
        status: "Pendente",
        paid_at: null,
      });
    }
  }

  return schedule;
}

/** Preview do cronograma (sem serviceOrderId) — usado no formulário antes de salvar. */
export function previewInstallmentSchedule(
  orderValue: number,
  downPayment: number,
  numInstallments: number,
  orderDate: string
): { number: number; amount: number; dueDate: string }[] {
  return buildInstallmentSchedule("preview", orderValue, downPayment, numInstallments, orderDate)
    .map((i) => ({ number: i.installment_number, amount: i.amount, dueDate: i.due_date }));
}
