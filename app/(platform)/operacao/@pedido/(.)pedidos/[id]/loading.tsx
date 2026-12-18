import { PedidoDrawer } from "../../../pedido-drawer";

export default function PedidoLoading() {
  return <PedidoDrawer><main className="platform-content" role="status" aria-live="polite">
    <div className="platform-page-heading"><div><span className="platform-kicker">Bancada de decisão</span><h1>Carregando pedido…</h1><p>Conferindo o histórico e os volumes.</p></div></div>
    <div className="platform-card" style={{ minHeight: 180 }} aria-hidden="true" />
  </main></PedidoDrawer>;
}
