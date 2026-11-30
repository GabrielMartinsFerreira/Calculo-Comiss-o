import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createMiddlewareClient } from "@/lib/supabase-middleware";
import { isProtectedPath, isSubscriptionActive, SUBSCRIPTION_GATE_ENABLED } from "@/lib/subscription";
import type { SubscriptionGate } from "@/lib/types";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isLoginPage = pathname === "/login";

  // ── 1. Pré-checagem rápida (sem rede): presença do cookie sb-*-auth-token ──
  const hasSession = request.cookies.getAll().some(
    (c) => c.name.match(/^sb-.+-auth-token/) && c.value
  );

  if (!hasSession) {
    if (isLoginPage) return NextResponse.next();
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  if (isLoginPage) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    return NextResponse.redirect(url);
  }

  // ── 2. Validação real da sessão no servidor (JWT checado no Supabase) ──
  // getUser() também refresca os cookies via `response`.
  const { supabase, response } = createMiddlewareClient(request);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  // ── 3. Gate de assinatura (SaaS) — desligado: app de uso pessoal ──
  if (SUBSCRIPTION_GATE_ENABLED && isProtectedPath(pathname)) {
    try {
      const { data, error } = await supabase
        .from("subscriptions")
        .select("status, current_period_end")
        .maybeSingle();
      if (!error && !isSubscriptionActive((data ?? null) as SubscriptionGate | null)) {
        const url = request.nextUrl.clone();
        url.pathname = "/checkout";
        return NextResponse.redirect(url);
      }
    } catch {
      // fail-open
    }
  }

  return response;
}

export const config = {
  matcher: [
    // `/api/*` fica de fora: cada rota já valida a própria autenticação
    // (getUser() no checkout/portal, assinatura HMAC no webhook da Stripe).
    // manifest.json/sw.js/workbox-*/swe-worker-* precisam ser públicos (PWA).
    "/((?!api|_next/static|_next/image|favicon\\.ico|manifest\\.json|sw\\.js|workbox-.*|swe-worker-.*|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
