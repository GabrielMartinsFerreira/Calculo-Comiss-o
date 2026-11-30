"use client";
import { ChevronLeft, ChevronRight, CalendarCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMonthYear, getCurrentCompetencia } from "@/lib/utils";
import { useFinanceRefs } from "./FinanceRefs";

/** ‹ Mês › — navegação de competência compartilhada entre as telas. */
export function MonthNav() {
  const { month, shiftMonth, setMonth } = useFinanceRefs();
  const isCurrent = month === getCurrentCompetencia();
  return (
    <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900/70 p-1">
      <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => shiftMonth(-1)} aria-label="Mês anterior">
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <span className="min-w-[9.5rem] text-center text-sm font-medium capitalize text-zinc-200 select-none">
        {formatMonthYear(month)}
      </span>
      <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => shiftMonth(1)} aria-label="Próximo mês">
        <ChevronRight className="h-4 w-4" />
      </Button>
      {!isCurrent && (
        <Button variant="ghost" size="icon" className="h-8 w-8 text-cyan-400" onClick={() => setMonth(getCurrentCompetencia())}
          aria-label="Voltar ao mês atual" title="Voltar ao mês atual">
          <CalendarCheck className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}

/** Cabeçalho padrão de página (design system) com ações à direita. */
export function PageHeader({ section, title, subtitle, children }: {
  section: string;
  title: string;
  subtitle?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <p className="text-[11px] font-mono text-cyan-500/70 uppercase tracking-widest mb-1">// {section}</p>
        <h1 className="text-2xl font-bold text-zinc-100 leading-none">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-zinc-600">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function LoadingBlock({ label = "Carregando..." }: { label?: string }) {
  return (
    <div className="flex items-center justify-center py-20">
      <div className="flex items-center gap-2 text-sm text-zinc-600 font-mono">
        <span className="h-1.5 w-1.5 rounded-full bg-cyan-500 animate-pulse" />
        {label}
      </div>
    </div>
  );
}

/** Mensagem de erro legível (Error, PostgrestError ou desconhecido). */
export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "object" && err !== null && "message" in err) return String((err as { message: unknown }).message);
  return "Erro desconhecido";
}
