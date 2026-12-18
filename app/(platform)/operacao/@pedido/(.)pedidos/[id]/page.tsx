import PedidoOperacaoPage from "../../../pedidos/[id]/page";
import { PedidoDrawer } from "../../../pedido-drawer";

export default async function PedidoInterceptado({ params }: { params: Promise<{ id: string }> }) {
  return <PedidoDrawer><PedidoOperacaoPage params={params} /></PedidoDrawer>;
}
