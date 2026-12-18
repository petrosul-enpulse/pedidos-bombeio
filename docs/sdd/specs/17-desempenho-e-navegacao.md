# Navegação responsiva da plataforma

**Estado:** em implementação
**Responsável pela decisão de negócio:** operação Enpulse
**Dependências:** identidade e acesso, pedidos programados, relatórios e administração

## Objetivo e atores

Cliente e integrante Enpulse recebem resposta visível ao navegar e veem dados autorizados com menos consultas em série. A operação mantém o contexto da fila ao abrir um pedido. Nenhuma melhoria de velocidade muda a regra oficial do banco.

## Cenários de aceite

1. Dado integrante com acesso à fila, quando abre um pedido, então o detalhe aparece em painel, a URL contém o ID e fechar retorna à mesma fila, filtro e posição.
2. Dada a URL direta do pedido, quando a página é carregada ou atualizada, então o detalhe é uma página completa com a mesma autorização.
3. Dado cliente autorizado, quando abre o portal ou novo pedido, então a programação inicial chega no HTML/RSC e a janela exibida corresponde à base autorizada. O banco revalida a janela no envio.
4. Dado gestor ou administrador, quando abre programação, relatórios ou administração, então os dados iniciais começam no servidor e o conteúdo mostra carregamento acessível até chegar.
5. Dado filtro de relatório alterado duas vezes em sequência, quando a primeira requisição termina por último, então seu resultado não substitui o filtro atual. Os dados anteriores continuam visíveis com indicação de atualização.
6. Dado login ou saída, quando a sessão muda, então o shell reflete o estado novo sem uma segunda atualização de rota; conta sem vínculo não entra em portal protegido.
7. Dado acesso anônimo, sessão revogada ou cliente de outra empresa, quando acessa uma rota direta, então não recebe dados protegidos.

## Invariantes

- Identidade, papel, cliente e base são verificados no servidor e pelas políticas RLS; o estado transitório de navegação não concede acesso.
- O estado final de pedido e decisão só é mostrado após confirmação do banco. Prazo, janela e idempotência continuam oficiais no servidor.
- Leituras do servidor e da API usam a mesma função para formar a resposta, evitando divergência.
- Nenhum e-mail, CNPJ, token, volume ou conteúdo do pedido é registrado em métricas de navegação.

## Contratos

- Navegação: links internos marcados exibem indicador após 180 ms; mudança de rota o remove. O painel fecha por botão, Escape ou voltar do navegador.
- Relatório: `loadReportPage` devolve filtros, resumo, linhas paginadas e total; consulta cancelada não atualiza a interface.
- Administração: `loadAdminOverview` devolve dados apenas quando o chamador passou pela autorização de administrador.
- Programação: a página passa o primeiro ciclo e regras da base ao componente; mudanças de base continuam consultando APIs autenticadas.
- Erros de consulta inicial mostram mensagem acessível e não revelam dados de outro contexto.

## Dados e autorização

Nenhuma migração nesta fatia. As consultas permanecem sob a sessão do usuário no schema `enpulse_bombeio`. O portal cliente lê apenas o próprio vínculo; gestor e administrador podem ler programação; administração exige administrador. Anônimo não recebe conteúdo protegido. Cliente A não lê Cliente B; operador não lê administração.

## Experiência

Fila preservada sob painel; detalhe direto em tela completa. O painel tem foco inicial, Escape, ciclo de Tab, botão de fechar e versão móvel. Indicadores usam `role=status` e texto; movimento é reduzido com `prefers-reduced-motion`. Relatório mantém conteúdo anterior com sinalização de atualização e mensagem de erro com nova tentativa.

## Observabilidade e reversão

`performance.measure("enpulse:navigation")` registra duração local sem dados de usuário. O middleware expõe a duração da verificação de sessão por `Server-Timing`, também sem identidade. Comparar as transições com a linha de base do [plano](../../plataforma/PLANO_DESEMPENHO_NAVEGACAO.md). Reversão: remover o painel e restaurar a página direta; restaurar consultas iniciais via API, sem alteração de dados.

## Evidências

- `next build` e `pnpm test` passaram em 18/12/2026; os testes cobrem migrações, isolamento, programação, pedidos, relatórios, credenciais e papéis.
- Pelo navegador local, administrador entrou e saiu; a fila exibiu os cinco pedidos sintéticos; o painel abriu, fechou e devolveu o foco; URL direta exibiu página completa.
- Um pedido sintético passou para `em_analise`: o resultado foi mostrado apenas após resposta oficial da API e o detalhe foi revalidado.
- A leitura consolidada reduziu duas aberturas locais da fila ao detalhe a 1,4 s e 1,9 s, após uma amostra anterior de 4,2 s. O painel de carregamento apareceu em aproximadamente 190 ms. São amostras manuais, não percentis.
- Relatório inicial e administração renderizaram dados sem busca do navegador após hidratação. Ao filtrar relatório, o resumo anterior continuou visível até a nova resposta. Programação inicial e troca de base foram verificadas como administrador.
- Painel em viewport de 390 px ocupou a largura da tela; Escape retornou à fila. Acesso anônimo às rotas protegidas redirecionou para login e a API administrativa respondeu 401.
- Pendente: fluxo do solicitante no navegador e percentis medidos após deploy em produção. Nenhuma mudança de schema ou de permissão foi aplicada.

## Decisões pendentes

Percentis de produção exigem coleta agregada por rota; a medição local atual não representa p75/p95 de usuários reais. A definição de um destino persistente para métricas deve ser aprovada pela operação antes de armazenar telemetria.
