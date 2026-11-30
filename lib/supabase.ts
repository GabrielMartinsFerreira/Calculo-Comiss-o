import { createBrowserClient } from "@supabase/ssr";

// Trim defende contra espaços/quebras de linha coladas por engano no painel do Vercel
const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
const supabaseAnonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();

export const supabase = createBrowserClient(supabaseUrl, supabaseAnonKey);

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
