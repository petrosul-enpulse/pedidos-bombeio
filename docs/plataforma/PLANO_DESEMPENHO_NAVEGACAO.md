# Plano de desempenho e navegação da plataforma

**Estado:** aprovado; implementação em andamento · 18/12/2026.
**Escopo:** acesso, portal do cliente, fila da operação, detalhe, programação, relatórios e administração.
**Destino:** cada clique responde imediatamente e os dados úteis chegam com menos viagens entre navegador, Vercel e Supabase, mantendo autorização e horário oficial no servidor.

## 1. Evidência atual

- Após mover as funções da Vercel para `sfo1`, a navegação fila → programação medida pelo navegador caiu de aproximadamente 5,9 s para 2,3 s. Outras transições medidas ficaram entre 1,8 s e 4,4 s. O relatório levou aproximadamente 3,1 s para ficar utilizável. São amostras manuais, não percentis de produção.
- O login faz `signInWithPassword`, consulta vínculos pelo navegador e depois executa `router.replace` e `router.refresh`. A próxima página verifica a identidade novamente. Esse caminho merece medição por etapa antes de remover qualquer verificação.
- A identidade é resolvida por consultas a vínculos em paralelo, seguidas por chamadas de liberação e, para cliente, pela consulta a empresas ativas. A cache do React vale só para uma renderização; novas navegações repetem as verificações.
- Relatórios, administração e programação carregam parte essencial dos dados em `useEffect`, após a hidratação. O relatório limpa os resultados anteriores enquanto consulta os novos filtros. Ações de pedidos salvam via API e chamam `router.refresh`, que reconstrói o detalhe inteiro.
- Há apenas seis pedidos e cinco clientes de teste no banco. Em `pg_stat_statements`, as consultas frequentes observadas têm médias na casa de milissegundos ou dezenas de milissegundos, com alguns picos próximos de 300 ms. Isso não explica sozinho uma espera de vários segundos; precisamos medir a cadeia completa.
- O linter do Supabase aponta três políticas RLS que recalculam funções por linha, seis casos de políticas permissivas múltiplas e chaves estrangeiras sem índice. A correção deve ser guiada por `EXPLAIN (ANALYZE, BUFFERS)` e por testes de isolamento.

## 2. Metas e medição

Medir em produção com contas sintéticas, desktop e celular, redes normal e 4G, navegação fria e repetida. Guardar somente rota parametrizada, duração, tipo de ação, região e identificador aleatório da medição; não guardar e-mail, CNPJ, token, volumes ou conteúdo do pedido.

| Indicador | Meta inicial | Como verificar |
| --- | --- | --- |
| Clique → resposta visual | p95 até 100 ms | marca no clique e primeira atualização visível |
| Navegação frequente → conteúdo utilizável | p75 até 1,5 s; p95 até 3 s | fila ↔ detalhe, cliente → novo pedido, fila → programação |
| Filtro de fila/relatório | p75 até 1 s; p95 até 2,5 s | mudança de filtro até lista coerente com a URL |
| Acesso → portal utilizável | redução de pelo menos 40% frente à linha de base | senha aceita até tela e papel corretos |
| Salvar → confirmação oficial | resposta pendente até 100 ms; p95 até 3 s para resultado | pedido, análise, decisão e administração |
| Segurança | zero regressões de isolamento e estado obsoleto | anônimo, cliente A/B, operador, gestor, admin, sessão revogada |

A primeira entrega fixa a linha de base e confirma ou ajusta os limites acima. Medir separadamente tempo de rede, autenticação, resolução de identidade, consultas, renderização RSC, hidratação e carregamento de dados no cliente. Alertar quando p95 piorar mais de 20% após uma publicação.

## 3. Arquitetura de navegação

1. **Contexto de navegação leve.** Um provedor no shell mantém apenas destino, instante do clique, operação pendente e estado visual. O papel e as permissões continuam vindos do servidor e da RLS. A URL guarda base, data, filtros, página e seleção compartilhável; o contexto guarda apenas estado transitório.
2. **Resposta imediata.** Links e botões mostram estado pressionado no clique. Depois de 150–250 ms, barra de progresso discreta e mensagem acessível; a região alterada mostra skeleton contextual, enquanto cabeçalho, filtros e lista atual permanecem visíveis. Ações impedem duplo envio e preservam entradas em erro.
3. **Detalhe contextual.** Na fila, abrir pedido mostra um painel lateral ou modal por rota interceptada, mantendo a fila, posição de rolagem e filtros. URL direta e atualização do navegador mostram a página completa. Fechar volta ao contexto anterior. O mesmo contrato de autorização protege modal e página completa.
4. **Prefetch com intenção.** Prefetch da rota completa apenas em navegações frequentes e quando o usuário demonstra intenção, por foco ou aproximação do cursor. Evitar prefetch indiscriminado de dezenas de pedidos. Após mutações, invalidar dados dependentes; resultado de decisão nunca é inferido de conteúdo pré-carregado.
5. **Dados por seção.** Renderizar o conteúdo inicial necessário no servidor e usar `Suspense` para seções mais lentas. Relatórios, administração e programação não devem esperar hidratação para iniciar a primeira consulta. Cargas seguintes usam chave por usuário, base e filtros, cancelamento de requisição anterior e manutenção dos dados anteriores com sinal claro de atualização.
6. **Atualização localizada.** A API de cada ação devolve o estado confirmado pelo banco. Atualizar a linha, detalhe ou resumo afetado e revalidar em segundo plano. Pedido enviado, recusa e volume confirmado só recebem estado final após resposta oficial. Em erro ou conflito de versão, restaurar o estado anterior e mostrar ação de tentar novamente.
7. **Acesso eficiente.** Medir login, sessão e liberação. Remover navegação e atualização duplicadas somente depois de comprovar que os cookies renovados chegam às páginas. Se a resolução de identidade dominar a latência, consolidar as leituras em uma função autenticada com grants mínimos, sem transferir autorização para o Context ou confiar em metadados editáveis.

## 4. Trabalho em fatias verificáveis

| Ticket | Bloqueado por | Entrega observável |
| --- | --- | --- |
| **01. Medir cada clique de ponta a ponta** | Nenhum | Linha de base reproduzível e painel simples por rota/ação, com p50/p75/p95 e separação entre rede, servidor e hidratação. |
| **02. Resposta visual e contexto persistente** | 01 | Menu, filtros e conteúdo atual permanecem estáveis; clique recebe feedback em até 100 ms, com carregamento e erro acessíveis. |
| **03. Acesso e saída sem trabalho duplicado** | 01, 02 | Cliente e integrante entram no portal correto com uma transição; saída limpa dados locais; sessão revogada não conserva tela protegida. |
| **04. Fila e detalhe em painel contextual** | 02 | Operador abre, analisa e volta ao mesmo filtro/posição; link direto abre página completa; atualização de status é localizada e auditável. |
| **05. Pedido do cliente e reenvio fluídos** | 02 | Cliente abre formulário com contexto e programação já disponíveis, preserva rascunho durante a navegação e recebe protocolo oficial sem duplo envio. |
| **06. Relatórios sem espera após hidratação** | 01, 02 | Primeiro resumo chega no fluxo da página; filtros mantêm resultado anterior até o novo chegar; exportação conserva filtros e autorização. |
| **07. Administração e programação progressivas** | 01, 02 | Listas iniciais e regras chegam por seções; alterações mostram estado pendente local e resultado persistido sem recarregar toda a tela. |
| **08. Consultas e RLS orientadas por medição** | 01 e a rota afetada entre 03–07 | Migração incremental apenas para consulta ou política comprovadamente lenta; `EXPLAIN`, comparação de tempos e matriz de RLS antes/depois. |
| **09. Aceite em produção** | 03–08 | Metas medidas em desktop/celular, fluxos E2E, acessibilidade e segurança aprovados; publicação gradual e reversão preparada. |

Cada ticket atravessa interface, servidor, banco quando necessário e verificação do comportamento. O ticket 08 pode ser encerrado sem migração se a medição mostrar que as políticas e consultas não causam a latência observada.

## 5. Critérios de segurança e publicação

- Autorizações, prazo de bombeio, confirmação e idempotência continuam decididos no banco. Nenhuma cache compartilhada entre usuários; limpar dados privados ao sair ou trocar contexto; usar cache de curta duração somente para leitura com escopo explícito.
- Modal de detalhe respeita URL, botão Voltar, foco, Escape, leitor de tela e acesso direto. Skeleton preserva dimensões e não causa salto de layout. O andamento é informado por texto e `aria-live`, não apenas por cor.
- Antes/depois de cada fatia: conferir pedido, reenvio, decisão, filtros, CSV, login, sessão expirada e acesso negado. Medir com o mesmo cenário, dispositivo e rede. Publicar em etapas e reverter a fatia se houver regressão de permissão, perda de dados ou piora sustentada de p95.

## Referências técnicas

- [Next.js 15: prefetch de rotas dinâmicas](https://nextjs.org/docs/15/app/api-reference/components/link)
- [Next.js: loading e streaming](https://nextjs.org/docs/app/api-reference/file-conventions/loading)
- [Next.js: rotas interceptadas para modais](https://nextjs.org/docs/app/api-reference/file-conventions/intercepting-routes)
- [Supabase: autenticação SSR e `getClaims`](https://supabase.com/docs/guides/auth/server-side/creating-a-client?framework=nextjs&queryGroups=framework&router=app)
- [Supabase: otimização de função de Auth em RLS](https://supabase.com/docs/guides/database/database-linter?lint=0003_auth_rls_initplan)
