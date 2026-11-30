"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, MoreHorizontal, X } from "lucide-react";
import type { User } from "@supabase/supabase-js";
import { cn } from "@/lib/utils";
import { signOut } from "@/lib/supabase";
import { toast } from "@/lib/use-toast";
import { MODULES, isActivePath } from "@/lib/modules";
import { useModulePrefs } from "./ModulePrefsContext";

interface BottomNavProps {
  user: User | null;
}

/**
 * Barra inferior (celular): os módulos principais direto na barra e o resto
 * num painel "Mais" — assim nunca passa de 5 botões, mesmo com 8 módulos.
 */
export function BottomNav({ user }: BottomNavProps) {
  void user;
  const pathname = usePathname();
  const router = useRouter();
  const { isEnabled } = useModulePrefs();
  const [moreOpen, setMoreOpen] = useState(false);
  const visible = MODULES.filter((m) => isEnabled(m.key));
  const primary = visible.filter((m) => m.primary).slice(0, 4);
  const rest = visible.filter((m) => !primary.includes(m));
  const restActive = rest.some((m) => isActivePath(pathname, m.href));

  useEffect(() => { setMoreOpen(false); }, [pathname]);

  async function handleLogout() {
    try {
      await signOut();
      router.push("/login");
      router.refresh();
    } catch {
      toast({ title: "Erro ao sair", variant: "destructive" });
    }
  }

  const item = "relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-0.5 py-2 text-[10px] font-medium transition-colors";

  return (
    <>
      {moreOpen && (
        <div className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm md:hidden" onClick={() => setMoreOpen(false)}>
          <div className="absolute bottom-16 left-0 right-0 rounded-t-2xl border-t border-zinc-800 bg-zinc-950 p-3 pb-4" onClick={(e) => e.stopPropagation()}>
            <div className="grid grid-cols-3 gap-2">
              {rest.map(({ href, label, icon: Icon }) => {
                const active = isActivePath(pathname, href);
                return (
                  <Link key={href} href={href}
                    className={cn("flex flex-col items-center gap-1 rounded-xl border px-2 py-3 text-xs",
                      active ? "border-cyan-500/40 bg-cyan-500/10 text-cyan-300" : "border-zinc-800 text-zinc-400")}>
                    <Icon className="h-5 w-5" />{label}
                  </Link>
                );
              })}
              <button onClick={handleLogout} className="flex flex-col items-center gap-1 rounded-xl border border-zinc-800 px-2 py-3 text-xs text-zinc-400 active:text-red-400">
                <LogOut className="h-5 w-5" />Sair
              </button>
            </div>
          </div>
        </div>
      )}
      <nav className="fixed bottom-0 left-0 right-0 z-40 flex h-16 items-center border-t border-zinc-800/60 bg-[rgba(9,9,11,0.97)] backdrop-blur-xl md:hidden">
        {primary.map(({ href, label, icon: Icon }) => {
          const active = isActivePath(pathname, href);
          return (
            <Link key={href} href={href} className={cn(item, active ? "text-cyan-400" : "text-zinc-600 active:text-zinc-300")}>
              {active && <span className="absolute top-0 h-0.5 w-8 rounded-full bg-cyan-400 shadow-[0_0_8px_#06b6d4]" />}
              <Icon className={cn("h-5 w-5 shrink-0", active ? "text-cyan-400" : "text-zinc-600")} />
              <span className="max-w-full truncate">{label}</span>
            </Link>
          );
        })}
        <button onClick={() => setMoreOpen((o) => !o)} aria-label="Mais opções" aria-expanded={moreOpen}
          className={cn(item, restActive || moreOpen ? "text-cyan-400" : "text-zinc-600")}>
          {restActive && <span className="absolute top-0 h-0.5 w-8 rounded-full bg-cyan-400 shadow-[0_0_8px_#06b6d4]" />}
          {moreOpen ? <X className="h-5 w-5 shrink-0" /> : <MoreHorizontal className="h-5 w-5 shrink-0" />}
          <span className="max-w-full truncate">Mais</span>
        </button>
      </nav>
    </>
  );
}
