# 11 — Produtos autorizados por distribuidora

**Estado:** implementação local; migração remota e validação com Auth real pendentes.

**Dependências:** [credenciamento](06-credenciamento-administrativo.md) e [pedidos programados](08-pedidos-programados.md).

## Resultado

Cada distribuidora tem uma lista explícita de produtos que pode solicitar. O formulário apresenta somente essa lista e a função de criação do pedido exige uma linha por produto autorizado e data alvo, ou uma linha por produto no modo de total do período. Um produto ativo no catálogo global não concede acesso automaticamente a clientes já cadastrados.

## Cenários de aceite

1. A migração concede todos os produtos ativos aos clientes existentes, preservando o comportamento inicial. Um cliente criado depois recebe os produtos ativos naquele instante; produto cadastrado posteriormente exige concessão explícita.
2. Administrador ativo com `aal2` pode substituir a lista de um cliente. Repetir a mesma configuração não duplica evento; alterações registram ator, lista anterior e lista nova. Gestor, cliente e administrador em `aal1` não alteram o vínculo.
3. Cliente A consulta apenas seus vínculos; cliente B não vê os de A. Cliente não escreve diretamente em `clientes_produtos`.
4. Pedido programado com a matriz completa dos produtos autorizados é aceito. Item de produto não autorizado ou matriz baseada no catálogo global é recusado sem gravação parcial, também quando a RPC é chamada diretamente.
5. Repetição da mesma chave e conteúdo conserva o protocolo original mesmo após a revogação de um produto; novo pedido usa o escopo vigente. Alteração de escopo e criação de pedido são ordenadas pelo bloqueio da linha do cliente.

## Contrato e dados

Migração `20261126000007_clientes_produtos.sql`: `clientes_produtos(cliente_id, produto_id, ativo, criado_em, atualizado_em, atualizado_por)` usa chave composta e RLS de leitura. `admin_configurar_produtos_cliente(cliente_id, produto_ids[])` exige MFA e troca o conjunto ativo numa transação. A lista vazia suspende todos os produtos da distribuidora sem apagar pedidos anteriores. A função `criar_pedido_programado` mantém janela, idempotência e reenvio da migração 00003, mas calcula a matriz e valida cada item pelo vínculo ativo.

O formulário `/cliente/novo` consulta a lista do cliente selecionado. Se não houver produtos autorizados, mostra pendência de cadastro. Na administração, a seção **Produtos autorizados** de cada distribuidora permite selecionar e salvar a lista. `GET/PATCH /api/v1/admin/clientes/{id}/produtos` exigem administrador com MFA; `PATCH` também exige mesma origem e valida o corpo antes de chamar a RPC. Erros preservam a seleção para nova tentativa. Na criação, a interface informa que o catálogo ativo é concedido inicialmente e orienta ajustar a lista antes dos convites.

## Evidência e publicação

`node scripts/verify-clientes-produtos.mjs` aplica as migrações em PGlite e cobre backfill, cliente novo, RLS, MFA, auditoria, matriz por cliente, produto negado e retry após revogação. Ainda são necessários teste de Auth/PostgREST real, revisão visual e aplicação no projeto Supabase de destino antes de ativar o novo formulário em produção. A migração é aditiva e mantém os pedidos históricos intactos.
