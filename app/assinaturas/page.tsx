import { redirect } from "next/navigation";

// Assinaturas viraram "Fixos" (motor de recorrência) — mantida para links antigos.
export default function AssinaturasRedirect() {
  redirect("/fixos");
}
