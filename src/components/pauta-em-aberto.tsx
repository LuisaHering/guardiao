import Link from "next/link";

// Os itens em aberto da Pauta médica, como aparecem dentro de uma linha que abre (Visão 360
// e "Acompanhamento" do painel).

export type ItemDePauta = { id: string; titulo: string; detalhe: string | null };

export const quantosNaPauta = (n: number) => `${n} ${n === 1 ? "item em aberto" : "itens em aberto"}`;

export function PautaEmAberto({ itens }: { itens: ItemDePauta[] }) {
  return (
    <>
      <ul className="flex flex-col gap-2">
        {itens.map((p) => (
          <li key={p.id} className="text-sm text-ink">
            {p.titulo}
            {p.detalhe && <span className="block text-subtle">{p.detalhe}</span>}
          </li>
        ))}
      </ul>
      <Link href="/pauta" className="inline-flex min-h-9 w-fit items-center text-sm font-medium text-primary underline underline-offset-4">
        Abrir a Pauta médica
      </Link>
    </>
  );
}
