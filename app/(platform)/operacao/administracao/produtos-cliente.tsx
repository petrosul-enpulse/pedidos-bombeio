"use client";

import { useEffect, useState, type FormEvent } from "react";

type Produto = { id: string; codigo: string; nome: string; unidade: string };
type Escopo = { produtos: Produto[]; produtoIds: string[] };

function mensagem(value: unknown) {
  if (value && typeof value === "object" && "mensagem" in value &&
    typeof value.mensagem === "string") return value.mensagem;
  return "Não foi possível atualizar os produtos. Tente novamente.";
}

export function ProdutosCliente({ clienteId, clienteNome, disabled }: {
  clienteId: string; clienteNome: string; disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reloadVersion, setReloadVersion] = useState(0);
  const url = `/api/v1/admin/clientes/${encodeURIComponent(clienteId)}/produtos`;

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setNotice("");
    setProdutos([]);
    fetch(url, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body: unknown = await response.json().catch(() => null);
        if (!response.ok) throw new Error(mensagem(body));
        const scope = body as Escopo;
        if (!Array.isArray(scope.produtos) || !Array.isArray(scope.produtoIds)) {
          throw new Error("A lista de produtos retornou incompleta.");
        }
        return scope;
      })
      .then((scope) => {
        if (controller.signal.aborted) return;
        setProdutos(scope.produtos);
        setSavedIds(scope.produtoIds);
        setSelectedIds(scope.produtoIds);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : mensagem(cause));
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [open, url, reloadVersion]);

  const changed = JSON.stringify([...selectedIds].sort()) !== JSON.stringify([...savedIds].sort());
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!changed || saving || disabled) return;
    if (selectedIds.length === 0 && !window.confirm(
      `Remover todos os produtos de ${clienteNome}? Os solicitantes não poderão enviar novos pedidos até que um produto seja liberado.`,
    )) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(url, {
        method: "PATCH", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ produtoIds: selectedIds }),
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(mensagem(body));
      setSavedIds([...selectedIds]);
      setNotice("Produtos autorizados atualizados e registrados na auditoria.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : mensagem(cause));
    } finally { setSaving(false); }
  }

  return <section aria-label={`Produtos autorizados de ${clienteNome}`}>
    <div className="adm-subheading"><h4>Produtos autorizados</h4>
      <button className="adm-text-button" type="button" aria-expanded={open}
        onClick={() => setOpen(!open)} disabled={saving}>
        {open ? "Fechar produtos" : "Gerenciar produtos"}
      </button></div>
    {open && <div>
      {loading && <p className="adm-muted" role="status">Carregando produtos...</p>}
      {error && <div className="platform-error" role="alert">{error} {!produtos.length && <button
        className="adm-text-button" type="button" disabled={loading || saving}
        onClick={() => setReloadVersion((value) => value + 1)}>Tentar novamente</button>}</div>}
      {notice && <p className="adm-notice" role="status">{notice}</p>}
      {!loading && produtos.length === 0 && !error && <p className="adm-muted">Nenhum produto ativo no catálogo. Solicite a configuração do catálogo antes de liberar esta distribuidora.</p>}
      {!loading && produtos.length > 0 && <form onSubmit={(event) => void save(event)}>
        <fieldset className="adm-base-selector">
          <legend>Produtos que esta distribuidora pode solicitar</legend>
          <div className="adm-checkbox-grid">{produtos.map((produto) => {
            const inputId = `produto-${clienteId}-${produto.id}`;
            return <label key={produto.id} htmlFor={inputId} className="adm-checkbox">
              <input id={inputId} type="checkbox" disabled={saving || disabled}
                checked={selectedIds.includes(produto.id)}
                onChange={(event) => setSelectedIds((current) => event.target.checked
                  ? [...current, produto.id] : current.filter((id) => id !== produto.id))} />
              <span>{produto.nome} · {produto.codigo} ({produto.unidade})</span>
            </label>;
          })}</div>
        </fieldset>
        <p className="adm-hint">A alteração vale para novos envios. Pedidos anteriores permanecem no histórico.</p>
        <div className="adm-inline-actions">
          <button className="platform-button" type="submit"
            disabled={saving || disabled || !changed}>{saving ? "Salvando..." : "Salvar produtos"}</button>
          {changed && <button className="adm-text-button" type="button" disabled={saving}
            onClick={() => setSelectedIds(savedIds)}>Descartar alterações</button>}
        </div>
      </form>}
    </div>}
  </section>;
}
