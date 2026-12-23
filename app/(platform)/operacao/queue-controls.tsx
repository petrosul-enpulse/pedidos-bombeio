"use client";

import { useRouter } from "next/navigation";
import { useTransition, type FormEvent } from "react";

import { filtrosParecer, rotulos } from "./parecer";

type Base = { id: string; nome: string };

export function QueueFilters({ data, base, status, parecer, produto, bases }: {
  data: string; base: string; status: string; parecer: string; produto:string; bases: Base[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const params = new URLSearchParams();
    for (const field of ["data", "base", "status", "parecer", "produto"] as const) {
      const value = form.get(field);
      if (typeof value === "string" && value) params.set(field, value);
    }
    startTransition(() => router.push(`/operacao?${params.toString()}`));
  }

  return <form className="platform-card platform-filter-form" onSubmit={submit} aria-busy={pending}>
    <div className="platform-field"><label htmlFor="filtro-data">Data operacional</label><input id="filtro-data" name="data" type="date" defaultValue={data} /></div>
    <div className="platform-field"><label htmlFor="filtro-produto">Produto com volume solicitado</label><select id="filtro-produto" name="produto" defaultValue={produto}><option value="">Todos os produtos</option><option value="GAS_A">Gasolina A</option><option value="S10_A">Diesel S10 A</option><option value="S500_A">Diesel S500 A</option></select></div>
    <div className="platform-field"><label htmlFor="filtro-base">Base</label><select id="filtro-base" name="base" defaultValue={base}><option value="">Todas as bases autorizadas</option>{bases.map((item) => <option key={item.id} value={item.id}>{item.nome}</option>)}</select></div>
    <div className="platform-field"><label htmlFor="filtro-status">Situação</label><select id="filtro-status" name="status" defaultValue={status}><option value="">Todas</option>{["recebido", "em_analise", "confirmado", "recusado"].map((item) => <option key={item} value={item}>{item.replaceAll("_", " ")}</option>)}</select></div>
    <div className="platform-field"><label htmlFor="filtro-parecer">Parecer da IA</label><select id="filtro-parecer" name="parecer" defaultValue={parecer}><option value="">Todos</option>{filtrosParecer.map(v=><option key={v} value={v}>{rotulos[v]}</option>)}</select></div>
    <button className="platform-button" type="submit" disabled={pending}>{pending ? "Aplicando..." : "Aplicar filtros"}</button>
  </form>;
}

export function RefreshQueueButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return <button className="platform-button platform-button-secondary" type="button" disabled={pending}
    onClick={() => startTransition(() => router.refresh())}>
    {pending ? "Atualizando..." : "Atualizar fila"}
  </button>;
}
