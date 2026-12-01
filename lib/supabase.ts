import { createBrowserClient } from "@supabase/ssr";

// Trim defende contra espaços/quebras de linha coladas por engano no painel do Vercel
const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
const supabaseAnonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();

// O cookie de sessão é gravado pelo próprio navegador (document.cookie), então
// não pode ser HttpOnly — por isso ele precisa das outras proteções. O default do
// @supabase/ssr é SameSite=Lax, sem Secure e validade de 400 dias; aqui alinhamos
// com o que o proxy já grava ao refrescar (strict + secure) e com o "Lembrar-me
// por 30 dias" que a tela de login promete.
export const supabase = createBrowserClient(supabaseUrl, supabaseAnonKey, {
  cookieOptions: {
    path: "/",
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    maxAge: 30 * 24 * 60 * 60,
  },
});

// ── Auth ─────────────────────────────────────────────────────

export async function signIn(
  email: string,
  password: string,
  rememberMe: boolean,
  captchaToken?: string
): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({
    email,
    password,
    options: captchaToken ? { captchaToken } : undefined,
  });
  if (error) throw error;

  // "Lembrar-me": localStorage persiste entre sessões do browser
  // Sem "Lembrar-me": sessionStorage apaga quando o tab fecha
  if (rememberMe) {
    localStorage.setItem("remember_me", "true");
    sessionStorage.removeItem("session_only");
  } else {
    localStorage.removeItem("remember_me");
    sessionStorage.setItem("session_only", "active");
  }
}

export async function signUp(
  email: string,
  password: string,
  fullName: string,
  rememberMe: boolean,
  captchaToken?: string
): Promise<{ needsConfirmation: boolean }> {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName }, ...(captchaToken ? { captchaToken } : {}) }, // full_name vai para user_metadata
  });
  if (error) throw error;

  // Se a confirmação de e-mail estiver desativada no Supabase, já vem sessão.
  // Nesse caso, gravar as flags de "Lembrar-me" para o ConditionalLayout não deslogar.
  if (data.session) {
    if (rememberMe) {
      localStorage.setItem("remember_me", "true");
      sessionStorage.removeItem("session_only");
    } else {
      localStorage.removeItem("remember_me");
      sessionStorage.setItem("session_only", "active");
    }
  }

  return { needsConfirmation: !data.session };
}

export async function signOut(): Promise<void> {
  localStorage.removeItem("remember_me");
  sessionStorage.removeItem("session_only");
  await supabase.auth.signOut();
}

export async function getUser() {
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}
