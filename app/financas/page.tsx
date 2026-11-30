import { redirect } from "next/navigation";

// Rota antiga (antes do pivot financeiro) — mantida para links/favoritos do PWA.
export default function FinancasRedirect() {
  redirect("/lancamentos");
}
