"use client";
import { useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronDown, Lightbulb, Rocket, ListChecks, Repeat2, Landmark, Target, ArrowRight, Handshake, type LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface Section {
  key: string;
  label: string;
  icon: LucideIcon;
  href: string;
  steps: { title: string; body: string }[];
  tip: string;
}

const SECTIONS: Section[] = [
  {
    key: "inicio", label: "Começando", icon: Rocket, href: "/contas",
    steps: [
      { title: "1. Acerte o saldo das contas", body: "Em Contas, crie suas contas (Nubank, Inter, carteira...) e use ⚖ Ajustar saldo com quanto tem hoje em cada uma. Faça isso UMA vez: o que você marca como pago sai do saldo e o que sobra passa sozinho para o mês seguinte — não lance o saldo como receita todo mês." },
      { title: "2. Cadastre seus fixos", body: "Em Fixos, coloque salário, aluguel, internet, academia, streaming... Eles aparecem sozinhos em todo mês novo — não existe mais \"inicializar mês\"." },
      { title: "3. Lance o dia a dia", body: "Em Lançamentos, use a barra de lançamento rápido: descrição + valor + Enter. O app lembra a categoria de descrições que você já usou." },
      { title: "4. Marque o que pagou/recebeu", body: "Clique na bolinha ✓ de cada linha. Só o que está marcado entra no saldo real; o resto entra no saldo previsto." },
    ],
    tip: "Você navega entre meses com as setas ‹ › no topo. Dá pra abrir meses futuros e já planejar.",
  },
  {
    key: "lancamentos", label: "Lançamentos", icon: ListChecks, href: "/lancamentos",
    steps: [
      { title: "Planilha editável", body: "No computador, clique no dia, na descrição ou no valor para editar direto na linha. Enter salva, Esc cancela. A categoria troca no próprio seletor." },
      { title: "Lançar com mais detalhes", body: "O botão Lançar abre o formulário completo: despesa, receita, compra parcelada ou empréstimo que você fez a alguém." },
      { title: "Filtros", body: "Fixos, Diversos, Cartão, Parcelas e Pendentes mostram só o que interessa — o total do rodapé acompanha o filtro." },
      { title: "Importar extrato", body: "O botão OFX importa o extrato do banco. Transações repetidas são ignoradas automaticamente." },
    ],
    tip: "O lançamento rápido já entra como pago/recebido, com a data de hoje — ideal para registrar na hora que gastou.",
  },
  {
    key: "fixos", label: "Fixos", icon: Repeat2, href: "/fixos",
    steps: [
      { title: "O que é um fixo", body: "Algo que se repete todo mês. Ao abrir qualquer mês, os fixos dele já estão lá como pendentes." },
      { title: "Mudou o valor?", body: "Edite o lançamento e escolha \"Este e os próximos\" (ou edite em Fixos). Meses passados e o que já foi pago nunca mudam." },
      { title: "Pausar, encerrar, pular um mês", body: "Pausar para de gerar; encerrar define o último mês; excluir um lançamento fixo \"só deste mês\" pula aquele mês sem afetar os outros." },
      { title: "Tornar algo fixo", body: "Em qualquer lançamento avulso, use o ícone ↻ (Repetir todo mês) e ele vira fixo a partir daquele mês." },
    ],
    tip: "A \"Sobra garantida\" em Fixos mostra quanto sobra só com receitas e despesas fixas — o seu piso de cada mês.",
  },
  {
    key: "contas", label: "Contas e cartões", icon: Landmark, href: "/contas",
    steps: [
      { title: "Saldo por conta", body: "Saldo = saldo inicial + recebidos − pagos ± transferências. Se não bater com o banco, use ⚖ Ajustar saldo." },
      { title: "Faturas", body: "Tudo que é lançado no cartão compõe a fatura do mês. Quando pagar, use \"Marcar fatura como paga\" para quitar tudo de uma vez." },
      { title: "Compras parceladas", body: "Lance como Parcelada: o app cria todas as parcelas nos meses certos (\"TV 3/10\") e mostra quanto ainda falta pagar." },
      { title: "Transferências", body: "Mover dinheiro entre contas não conta como gasto nem receita." },
    ],
    tip: "Escolha a conta padrão (★): lançamentos sem conta escolhida caem nela.",
  },
  {
    key: "dividas", label: "Dívidas", icon: Handshake, href: "/dividas",
    steps: [
      { title: "Alguém te deve", body: "Toque em \"Me devem\", diga quem é e o valor. Se o dinheiro saiu da sua conta agora (você emprestou), deixe a opção marcada e o saldo já desconta." },
      { title: "Você deve a alguém", body: "Toque em \"Eu devo\". Se pegou o dinheiro emprestado agora, marque que ele entrou na conta." },
      { title: "Pagamentos aos poucos", body: "Use \"Recebi\" ou \"Paguei\" com qualquer valor — o app mostra quanto falta e quita sozinho quando chega no total. Cada pagamento entra no saldo da conta." },
      { title: "Parcelado", body: "Ex.: Barbara te emprestou o cartão, R$ 500 em 12×. Coloque 12 em Parcelas: o app cria uma parcela por mês em Lançamentos. Cada mês é só tocar em \"Paguei 3/12\" (aqui ou em Lançamentos) que ele desconta do que falta." },
      { title: "Por pessoa", body: "A aba Por pessoa junta tudo: se o João te deve R$ 100 e você deve R$ 30 a ele, mostra o líquido de R$ 70." },
    ],
    tip: "Coloque a data combinada: dívidas vencidas ficam destacadas em vermelho.",
  },
  {
    key: "planejamento", label: "Planejamento", icon: Target, href: "/planejamento",
    steps: [
      { title: "Orçamento por categoria", body: "Defina um limite por categoria (Mercado R$ 900...). As barras ficam verdes, amarelas e vermelhas conforme você gasta. O orçamento continua sozinho no mês seguinte." },
      { title: "Metas (caixinhas)", body: "Crie objetivos com valor e prazo. O app diz quanto guardar por mês para chegar lá." },
      { title: "Projeção", body: "Mostra os próximos 12 meses somando fixos, parcelas e a média dos seus gastos diversos — e avisa o mês em que o saldo pode ficar negativo." },
    ],
    tip: "Relatórios mostra para onde foi o dinheiro em 6/12 meses e exporta tudo para Excel (CSV).",
  },
];

export default function TutorialPage() {
  const [tab, setTab] = useState(SECTIONS[0].key);
  const [open, setOpen] = useState<number | null>(0);
  const section = SECTIONS.find((s) => s.key === tab)!;

  return (
    <div className="space-y-6 animate-slide-in">
      <div>
        <p className="text-[11px] font-mono text-cyan-500/70 uppercase tracking-widest mb-1">// tutorial</p>
        <h1 className="text-2xl font-bold text-zinc-100 leading-none">Como usar</h1>
        <p className="mt-1 text-sm text-zinc-600">Seu controle financeiro em poucos minutos</p>
      </div>

      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
        {SECTIONS.map(({ key, label, icon: Icon }) => (
          <button key={key} onClick={() => { setTab(key); setOpen(0); }}
            className={cn("flex items-center justify-center gap-1.5 rounded-lg border px-2 py-2.5 text-xs font-medium transition-colors",
              tab === key ? "border-cyan-500/40 bg-cyan-500/10 text-cyan-300" : "border-zinc-800 text-zinc-500 hover:text-zinc-300")}>
            <Icon className="h-3.5 w-3.5" />{label}
          </button>
        ))}
      </div>

      <Card className="overflow-hidden">
        {section.steps.map((s, i) => (
          <div key={s.title} className="border-b border-zinc-800/60 last:border-0">
            <button onClick={() => setOpen(open === i ? null : i)} className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left">
              <span className="text-sm font-medium text-zinc-200">{s.title}</span>
              <ChevronDown className={cn("h-4 w-4 shrink-0 text-zinc-500 transition-transform", open === i && "rotate-180")} />
            </button>
            <AnimatePresence initial={false}>
              {open === i && (
                <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                  <p className="px-5 pb-4 text-sm leading-relaxed text-zinc-400">{s.body}</p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        ))}
      </Card>

      <div className="flex items-start gap-3 rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-3">
        <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        <p className="text-sm text-zinc-300">{section.tip}</p>
      </div>

      <Link href={section.href} className="inline-flex items-center gap-1.5 text-sm text-cyan-400 hover:text-cyan-300">
        Ir para {section.label} <ArrowRight className="h-4 w-4" />
      </Link>
    </div>
  );
}
