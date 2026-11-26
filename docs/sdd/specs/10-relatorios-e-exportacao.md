# 10 — Relatórios operacionais e exportação auditada

**Estado:** implementação local; aplicação da migração, integração real com Auth/Supabase e validação de produção pendentes.

**Dependências:** [pedido programado](08-pedidos-programados.md), decisão e comunicação da operação. A exportação v1 de um dia continua disponível para o legado durante o corte.

## Resultado e atores

Um integrante Enpulse autenticado consulta até 31 dias de pedidos nas bases a que tem acesso, filtra base e situação, compara volume solicitado com volume decidido e acompanha falhas da devolutiva e marcos externos. Pode baixar CSV do mesmo filtro. A solicitação de exportação registra ator, período, base, situação, inclusão de versões substituídas e contagens em `enpulse_bombeio.exportacoes_relatorios` antes da resposta HTTP.

## Cenários de aceite

1. Operador com acesso à Base Paulínia recebe somente pedidos dessa base; uma base não autorizada passada na URL é recusada. A lista de bases também respeita RLS. Cliente e usuário anônimo não acessam o relatório.
2. Administrador só consulta com `aal2`. Uma identidade com vínculos ativos simultâneos de integrante e cliente não recebe acesso.
3. Filtro de data usa `data_operacional`, inclusive nas bordas. Período maior que 31 dias, data inválida, situação desconhecida e página inválida retornam `422`. Acima de 1.000 pedidos retorna limite explícito, sem total truncado silenciosamente.
4. Por padrão, versões `substituido` ficam fora dos totais; a opção de inclusão preserva histórico. Filtrar especificamente `substituido` mostra essas versões.
5. Pedido novo usa `pedido_itens_programados` por produto/data alvo, ou por produto/período no modo `total_periodo`. Pedido sem programação usa `pedido_itens`. O agregado de compatibilidade do pedido novo não é somado novamente.
   O histórico importado da migração `20261126000006_importacao_legado.sql` usa `data_envio_legado` como data de envio e deixa data alvo vazia. A interface e o CSV identificam sua origem sem apresentar `data_operacional` como alvo real.
6. Solicitação, previsão de saída opcional e decisão aparecem em colunas distintas. Previsão ausente e decisão pendente ficam vazias no CSV; zero informado é `0,000`. Ajuste é diferença `decidido - solicitado`, sem substituir o valor original.
7. Fórmula de sugestão ainda não aprovada: interface explica a indisponibilidade e a coluna `Sugerido m³` permanece vazia. Nenhum volume é inferido de saldo, giro ou espaço em tanque.
8. Estado de comunicação é derivado da outbox de eventos de decisão: não iniciada, sem destinatário, pendente, enviada ou falha. Checkpoints de Canal Cliente e confirmação da base são registros manuais, nunca evidência de integração automática.
   Pedido sem item visível gera alerta de dados incompletos e bloqueia a exportação; o total de volume não é apresentado como completo nesse caso. O frescor de estoque pertence à bancada de análise e não é inferido pelo relatório.
9. Exportação usa sessão e mesma origem, limite de período e tamanho, CSV UTF-8 com BOM e separador `;`. Texto controlado por usuários é escapado para evitar fórmula de planilha. Auditoria falha fechada: se o banco não registrar a exportação, o arquivo não é entregue.
10. Operador não lê a trilha de exportações; administrador com MFA pode lê-la. Nenhum perfil autenticado grava diretamente a tabela. A função de registro valida papel, MFA quando aplicável e base antes de inserir.

## Contrato

`GET /api/v2/operacao/relatorios?inicio=AAAA-MM-DD&fim=AAAA-MM-DD&base=UUID&status=confirmado&substituidos=1&pagina=1` retorna `filters`, `bases`, `summary`, `rows` (50 por página), `totalRows` e a mensagem de sugestão indisponível. O padrão é do primeiro dia do mês corrente até hoje no fuso `America/Sao_Paulo`. O filtro físico usa `pedidos.data_operacional`, que para o histórico importado foi preenchido com sua data de envio; o rótulo apresentado é sempre “data de envio” nessa origem. `POST /api/v2/operacao/relatorios/exportar` recebe os mesmos filtros em JSON e retorna o período inteiro, com máximo de 1.000 pedidos, em CSV.

`summary` distingue quantidade de pedidos e itens; soma solicitado e decidido, pedidos confirmados e ajustados, falhas/ausência de destinatário, marcos externos registrados e média do envio até a decisão. Decisão pendente não entra na média. O relatório não afirma que comunicação pendente foi entregue nem que marco ausente aconteceu fora do sistema.

Respostas usam `Cache-Control: private, no-store`; erros têm `codigo` e `mensagem` sem revelar pedidos de outra base. A auditoria no banco representa a **solicitação autorizada** de CSV, não um comprovante de que o navegador salvou ou abriu o arquivo.

## Dados, segurança e reversão

As leituras usam o cliente Supabase da sessão e RLS das tabelas `bases`, `pedidos`, `pedido_itens_programados`, `pedido_itens`, `clientes`, `pedido_eventos`, `notificacoes_outbox` e `checkpoints_externos`. Não há chave `service_role` no caminho de leitura/exportação. A migração `20261126000005_relatorios.sql` cria a tabela de trilha e RPC `security definer` com `search_path` vazio, grants explícitos e política de leitura apenas para `admin_autorizado()`.

A API não expõe a trilha nesta fatia; a consulta SQL administrativa fica disponível sob RLS. Reverter a interface não apaga a trilha já gravada. A retenção de relatórios e a lista final de colunas/destinatários exigem aprovação de negócio antes do corte definitivo.

## Evidência e pendências

`node scripts/verify-relatorios.mjs` aplica as migrações até a 00006 num Postgres isolado (PGlite) e verifica MFA do administrador, base autorizada/não autorizada, cliente negado, limite de período, contagem nula, escrita direta bloqueada e visibilidade da auditoria. `node scripts/verify-report-csv.mjs` verifica origem do legado, valores nulos/zero, diferença negativa e neutralização de fórmula. `pnpm exec tsc --noEmit` valida os contratos TypeScript. Pendente: teste de RLS e CSV com sessão/Auth reais, comparação de totais com a fila em dados representativos, visual em desktop/celular e migração remota coordenada. Não há evidência de dados dinâmicos de produção nesta implementação local.
