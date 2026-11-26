# F12 — Histórico do formulário legado e corte controlado

**Estado:** implementação preparada localmente; importação e corte de produção pendentes

**Responsável pela decisão de negócio:** operação Enpulse e responsável pelo banco de produção

**Dependências:** F1–F11 validadas; origem e destino confirmados; backup restaurável; clientes vinculados por CNPJ; aprovação da janela de corte

## Objetivo e atores

O cliente autenticado consulta seus envios anteriores sem receber acesso a pedidos de outro CNPJ. A equipe Enpulse consulta a trilha completa por cliente e base. O operador de migração importa dados históricos de `public.pedidos_bombeio` para `enpulse_bombeio` com evidências de completude. O formulário público antigo só é encerrado após conferir a nova jornada.

## Cenários de aceite

1. Dadas duas linhas legadas do mesmo CNPJ no mesmo dia, ambas entram como registros históricos distintos, com ID antigo rastreável; a reconciliação identifica a última linha por `criado_em, id` conforme a visão legada.
2. Dado o mesmo lote importado novamente, nenhuma linha, item ou evento novo é criado; o retorno informa quantas linhas foram ignoradas.
3. Dado o mesmo `(origem, id_antigo)` com conteúdo diferente, o lote inteiro falha sem importações parciais.
4. Dado CNPJ sem cliente correspondente, o lote inteiro falha e o operador resolve o cadastro antes de continuar.
5. Dado usuário anônimo ou autenticado, a função de importação não pode ser executada. O cliente A enxerga apenas os pedidos de A pela política RLS existente.
6. Dado status legado `ajustado`, o registro recebe `em_analise` como estado de navegação, com `status_original=ajustado` no evento. A migração não atribui volume confirmado nem decisão de aceite.
7. Dado relatório de reconciliação, todas as linhas, seis somatórios de volume, status, datas e últimos envios por CNPJ/dia devem coincidir com a origem antes do corte.

## Invariantes

- `public.pedidos_bombeio`, sua visão, trigger e rota pública permanecem intocados durante a preparação.
- Cada `(origem, id_antigo)` identifica exatamente um pedido novo via `migracao_legado`. Cada pedido importado contém três itens e um evento de proveniência.
- `criado_em`, `data_pedido`, `hora_envio_local`, `dentro_prazo`, seis volumes e status original são preservados; `user_agent` não é copiado.
- O legado não registra o usuário autor, a programação publicada, as datas alvo por produto, o volume confirmado ou uma ligação explícita de reenvio. Esses campos permanecem vazios; a migração não os deduz.
- `data_pedido` no legado é **data do envio**, não data alvo do bombeio. `data_envio_legado` guarda essa semântica. `data_operacional` recebe a mesma data apenas para satisfazer a coluna obrigatória atual; UI e relatórios devem usar `origem_sistema` para não tratar essa cópia como data alvo real.
- A escrita do lote é transacional. Um erro de validação ou conflito não deixa lote parcialmente importado.
- Não há fechamento automático do formulário público nem exclusão de dados legados.

## Contratos

**Entrada da migração:** `enpulse_bombeio.importar_legado_lote(origem, base_id, regra_id, corte, fuso, lote_jsonb)`. A origem estável é `public.pedidos_bombeio`; cada lote tem de 1 a 100 objetos com as colunas do legado. `regra_id` deve pertencer à base. Corte e fuso devem ser escolhidos a partir da evidência histórica disponível e registrados no relatório do corte. O booleano `dentro_prazo` original é preservado, sem recálculo.

**Saída:** `{"importados": n, "ignorados": n}`. O protocolo usa `LG-` e um digest da origem mais o ID antigo. A chave de idempotência é determinística; o hash do conteúdo usa as colunas de negócio tipadas, portanto campos extras no arquivo não modificam a comparação. O replay também exige os mesmos cliente, base, regra, corte, fuso e data legada; qualquer diferença interrompe o lote.

**Estados:** `recebido`, `em_analise`, `confirmado`, `recusado` são copiados. `ajustado` vira `em_analise` somente no estado atual, com status original no evento. Um `confirmado` legado mantém `volume_confirmado=null`, porque não há quantidade confirmada na fonte.

**Reconciliação:** `node scripts/legacy-reconcile.mjs --legacy ... --clients ... --imported ...` apenas lê arquivos locais, não acessa o banco nem credenciais. Compara campos por ID e informa diferenças sem imprimir CNPJ. Um resultado `conciliado=true` exige os arquivos de clientes e destino, sem divergências. Os arquivos sensíveis permanecem fora do repositório.

## Dados e autorização

| Operação | Anônimo | Cliente A | Cliente B | Operador/administrador da base | Service role |
|---|---:|---:|---:|---:|---:|
| Executar importação | Não | Não | Não | Não | Sim |
| Ler histórico de A | Não | Sim | Não | Sim | Sim |
| Ler mapeamento `migracao_legado` | Não | Não | Não | Não | Sim |
| Alterar linha legada em `public` por esta migração | Não | Não | Não | Não | Não |

As políticas existentes em `pedidos`, `pedido_itens` e `pedido_eventos` controlam leitura por cliente e base. A função nova é `security definer` com execução revogada de `public`, `anon` e `authenticated`, concedida apenas a `service_role`. A importação não cria usuários nem associa e-mails; o cliente deve estar credenciado pelo CNPJ correto antes de visualizar o histórico.

## Experiência

O histórico precisa de selo “Histórico importado” e data com rótulo “Enviado em”. O detalhe mostra o status original e os volumes enviados. Campos inexistentes no legado aparecem como “Não registrado no formulário anterior”; não devem aparecer como zero ou confirmação. A equipe interna deve poder filtrar `origem_sistema`, e relatórios de programação devem excluir pedidos legados de métricas por data alvo, ou exibi-los em seção histórica específica. Estado vazio, carregamento, erro e leitura no celular seguem o design system da plataforma.

## Observabilidade e reversão

Registrar por lote: origem, intervalo de IDs, quantidade importada/ignorada, horário e digest do arquivo, sem credenciais ou CNPJ em logs. Antes de importar, confirmar backup restaurável da origem e do destino. Se a reconciliação falhar, interromper a importação, manter a rota antiga e investigar. Não remover registros importados automaticamente. O retorno da interface à versão anterior é independente de qualquer restauração de banco, que exige plano e aprovação próprios.

## Evidências

- `node scripts/verify-legacy.mjs`: valida lote sintético, replay idempotente, falha por alteração, cliente ausente, comparação de volumes, mapeamento de status e isolamento RLS.
- `node scripts/legacy-reconcile.mjs --legacy <arquivo> --clients <arquivo> --imported <arquivo>`: evidência local de origem/destino.
- Runbook operacional: [CORTE_LEGADO.md](../../plataforma/CORTE_LEGADO.md).

## Decisões pendentes

| Decisão | Dono | Antes de |
|---|---|---|
| Identificar projeto Supabase, backup/restauração e fonte completa | Responsável técnico Enpulse | Qualquer escrita real |
| Confirmar se o horário de corte e fuso mudaram ao longo do histórico | Operação Enpulse | Preencher metadados históricos |
| Validar tratamento visual de `ajustado` e pedidos `confirmado` sem volume confirmado | Operação Enpulse | Exposição do histórico |
| Aprovar janela de congelamento, reconciliação e fechamento da rota pública | Operação Enpulse | Corte de produção |
