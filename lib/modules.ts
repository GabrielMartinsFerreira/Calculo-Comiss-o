import {
  LayoutDashboard, ListChecks, Repeat2, Target, Landmark, BarChart2, Settings2, BookOpen, Handshake,
  type LucideIcon,
} from "lucide-react";

/**
 * Definição central dos módulos de navegação. Fonte única para a Sidebar,
 * o BottomNav e a página de Configurações.
 *
 * `toggleable = false` → módulo sempre visível (não pode ser ocultado).
 * `primary = true` → aparece direto na barra inferior do celular (o resto vai para "Mais").
 */
export interface ModuleDef {
  key: string;
  href: string;
  label: string;
  icon: LucideIcon;
  toggleable: boolean;
  primary?: boolean;
  description?: string;
}

export const MODULES: ModuleDef[] = [
  { key: "inicio",        href: "/",              label: "Início",        icon: LayoutDashboard, toggleable: false, primary: true, description: "Resumo do mês, saldo e próximos vencimentos" },
  { key: "lancamentos",   href: "/lancamentos",   label: "Lançamentos",   icon: ListChecks,      toggleable: false, primary: true, description: "Receitas e despesas do mês, estilo planilha" },
  { key: "fixos",         href: "/fixos",         label: "Fixos",         icon: Repeat2,         toggleable: true,  primary: true, description: "Contas e receitas que se repetem todo mês" },
  { key: "planejamento",  href: "/planejamento",  label: "Planejamento",  icon: Target,          toggleable: true,  primary: true, description: "Orçamento por categoria, metas e projeção" },
  { key: "contas",        href: "/contas",        label: "Contas",        icon: Landmark,        toggleable: true,  description: "Saldos, cartões, faturas e compras parceladas" },
  { key: "dividas",       href: "/dividas",       label: "Dívidas",       icon: Handshake,       toggleable: true,  description: "Quem te deve e a quem você deve" },
  { key: "relatorios",   href: "/relatorios",    label: "Relatórios",    icon: BarChart2,       toggleable: true,  description: "Gastos por categoria, evolução e exportação" },
  { key: "tutorial",      href: "/tutorial",      label: "Tutorial",      icon: BookOpen,        toggleable: true,  description: "Guia rápido de uso" },
  { key: "configuracoes", href: "/configuracoes", label: "Configurações", icon: Settings2,       toggleable: false, description: "Categorias e preferências" },
];

export const TOGGLEABLE_MODULES = MODULES.filter((m) => m.toggleable);

export type ModulePrefs = Record<string, boolean>;

/** Preferência padrão: todos os módulos ativáveis começam visíveis. */
export function defaultModulePrefs(): ModulePrefs {
  const prefs: ModulePrefs = {};
  for (const m of TOGGLEABLE_MODULES) prefs[m.key] = true;
  return prefs;
}

/** Rota ativa? (`/contas/x` ativa "Contas"; `/` só ativa no próprio `/`). */
export function isActivePath(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
