# 09 — Bancada, dados operacionais e devolutiva

## Objetivo

Permitir que a equipe Enpulse acompanhe pedidos e ausências por programação,
registre dados operacionais com origem, decida volumes por data e produto e
acompanhe a devolutiva. O sistema não sugere volume enquanto a fórmula não for
aprovada. Os marcos Petrobras e base são registros manuais de ações externas.

## Regras de domínio

1. A fila mostra pedidos vigentes e clientes ativos vinculados à base de uma
   programação publicada que ainda não enviaram pedido. Toda leitura respeita
   `acessos_base` e o papel ativo.
2. Um snapshot é append-only e contém cliente, base, produto, data de
   referência, saldo, saída média opcional, período da média, origem, horário
   de coleta, autor e observação interna opcional. `NULL` é dado ausente; zero
   é valor declarado. Snapshot vencido ou ausente exige revisão manual.
3. Dias de estoque é `saldo / saída média diária` somente quando a média é
   positiva. Esse quociente não é uma recomendação de bombeio.
4. O gestor ou administrador autorizado decide **todos** os itens de um pedido
   programado em uma operação transacional. Cada item é identificado por UUID,
   preservando data e produto. Divergência do solicitado exige motivo
   comunicável. A versão esperada do pedido impede decisão concorrente.
5. A confirmação emite evento e outbox na mesma transação. Falha de envio não
   desfaz a decisão; operador/gestor/admin podem reservar reprocessamento das
   notificações em falha. O worker de e-mail permanece separado do pedido.
6. `canal_cliente` (referência 15h) e `confirmacao_base` (referência 15h30)
   registram autor, horário da ação e referência. Registrar não executa a ação
   na Petrobras ou na base. A mesma entrada repetida devolve o registro
   existente; divergência precisa de revisão humana.
7. O limite de frescor começa em 24 horas e pode ser configurado por
   administrador com MFA. A alteração é auditada.

## Contratos e autorização

| Operação | Papel e escopo | Efeito |
| --- | --- | --- |
| `POST /api/v1/operacao/snapshots` | operador/gestor/admin na base | Chama `registrar_snapshot_operacional`. |
| `POST /api/v1/admin/frescor` | admin com AAL2 | Chama `configurar_frescor`. |
| `POST /api/v2/operacao/pedidos/{id}/decisao` | gestor/admin na base | Chama `confirmar_pedido_programado`; conflito de versão é 409. |
| `POST /api/v1/operacao/notificacoes/{id}/reprocessar` | operador/gestor/admin na base do pedido | Chama `reprocessar_notificacao`. |
| `POST /api/v1/operacao/checkpoints` | operador/gestor/admin na base | Chama `registrar_checkpoint_externo`. |

As APIs usam a sessão do usuário. As funções `SECURITY DEFINER` conferem papel
e base no banco; a UI não é fronteira de autorização. Clientes não leem
snapshots, parâmetros internos, outbox ou marcos operacionais pela RLS.
O cliente vê apenas a decisão e o motivo público nos próprios pedidos.
O RPC agregado antigo recusa pedidos programados e o RPC legado de criação
fica sem `EXECUTE` para `authenticated` a partir da migração 04. Rotas v1
de criação e reenvio respondem 410.

## Estados de tela

- Ausência de pedido e ausência de programação são situações distintas.
- Cada produto mostra dado ausente, atual ou vencido; origem e coleta ficam
  visíveis. A busca traz o snapshot mais recente **por produto**.
- A bancada apresenta solicitado, previsão de saída, dado operacional e
  decidido. O campo de sugestão permanece desabilitado até fórmula aprovada.
- Notificações exibem destinatário, estado, tentativas e horário de envio.
- Marcos externos exibem claramente `registrado manualmente`.

## Verificação e publicação

- `node scripts/verify-migrations.mjs` aplica as migrações em PGlite e verifica
  RLS, papéis, snapshot, decisão por item, motivo e bloqueio do RPC agregado.
- `pnpm exec tsc --noEmit` e `pnpm build` validam o código Next.js.
- Antes de produção, auditar o projeto Supabase de destino, aplicar migrações
  na ordem, verificar grants/RLS remotamente, configurar canal de e-mail e
  executar jornada com dois clientes e dois papéis internos. Nenhum teste
  local confirma o estado remoto.

## Decisões abertas

Fórmula de sugestão, aceite do cliente em ajuste, canal de devolutiva e
tratamento de exceções de prazo dependem da Enpulse. Até aprovação, a
decisão é manual, o ajuste é justificado e os marcos são registrados sem
promessa de integração externa.
