# Parecer da IA para pedidos de bombeio

Proposta para revisão da Enpulse. Referência de código analisada: `10ac213`. A entrega termina quando um cliente envia um pedido em produção, a G4OS devolve um parecer rastreável, um gestor decide e o cliente consulta o resultado oficial pelo mesmo protocolo.

## 1. Configuração que já pode ser preparada

No GitHub do projeto, abrir Settings → Environments → production → Environment secrets → Add secret. Criar `G4OS_LLM_API_KEY` com a chave exclusiva desta aplicação. Guardar a chave apenas no campo de secret. O ambiente já é referenciado por `.github/workflows/deploy-vercel.yml`. O workflow atual sincroniza a configuração Supabase e precisa de uma alteração para disponibilizar o novo secret exclusivamente no runtime de servidor da Vercel. Cadastrar a chave hoje não ativa chamadas nem altera o deploy atual.

Obter da G4OS a documentação do gateway ou um exemplo de chamada sem credencial, com URL oficial, autenticação e identificador do modelo autorizado. Proposta de variáveis de ambiente de produção: `G4OS_LLM_BASE_URL` e `G4OS_LLM_MODEL`. O provisionamento deverá aceitar a funcionalidade desligada sem credencial. Ao habilitar, validar os três parâmetros e a origem HTTPS permitida antes da primeira chamada. A chave não leva prefixo NEXT_PUBLIC e não deve ir para o navegador, prompt, repositório, arquivo de credenciais do workspace ou logs.

## 2. Estrutura existente e pontos de integração

| Caminho atual | O que aproveitar |
| --- | --- |
| Formulário em `app/(platform)/cliente/novo` e contrato em `lib/platform/programmed-order.ts` | Cada item tem produto, data conforme o modo de volume, solicitado, previsão e justificativa opcional de saída extraordinária de até 500 caracteres. Preservar a relação texto–item, unidade e distinção entre zero e ausente. |
| Criação e reenvios em `app/api/v2/pedidos` | O banco valida e persiste o pedido programado. Enfileirar na mesma transação da criação efetiva, inclusive na substituição. Preservar o retorno imediato do protocolo e a idempotência. |
| Fila em `app/(platform)/operacao`, detalhe e drawer | Acrescentar coluna e filtro na fila existente. Usar o mesmo componente de parecer no drawer e no acesso por URL direta. |
| `operacao-programada-actions.tsx` e rotas de decisão v2 e ação v1 | Operador pode assumir. Gestor ou administrador autorizado pode confirmar os volumes por item ou recusar, com os motivos e as verificações vigentes. Vincular o parecer consultado à ação humana na transação. |
| Migrações em `supabase/migrations` e spec SDD 09 | Reaproveitar escopo por base, snapshots, regras de frescor, marcos, eventos e notificações. Um snapshot ausente ou vencido exige revisão. A regra quantitativa de sugestão de volume ainda depende da Enpulse. |
| CI e deploy | O CI já roda testes de domínio e migrações em PGlite, TypeScript e build. Somar verificação de políticas, contratos do gateway e jornada de navegador. Configurar o deploy manual de produção a partir da main. |

A revisão não encontrou cliente do gateway G4OS no fluxo de pedidos. A área `/demo` usa fixtures. Evidência para liberar produção deve vir dos portais autenticados e do banco do projeto Enpulse.

## 3. O que o modelo decide

Um parecer por pedido vigente, com achados por item. A Enpulse aprova uma política escrita com exemplos de cada saída antes do piloto. A primeira versão usa consulta ao histórico no momento da análise. Isso permite identificar o precedente utilizado e atualizar critérios sem treinar um modelo.

| Saída interna | Critério proposto para homologação |
| --- | --- |
| Pré-aprovar | Os itens estão coerentes com a política vigente e a evidência disponível. Uma saída extraordinária bem explicada pode ser aceita quando houver suporte operacional. |
| Pré-reprovar | Existe uma inconsistência material comprovada por dados e enquadrada em um critério explícito da Enpulse. Mostrar o item, a regra e a referência verificável. Uma negativa passada, diferença de estilo de escrita ou volume atípico isolado é insuficiente. |
| Revisão necessária | Cliente novo sem comparáveis suficientes, conflito entre itens, regra indefinida, justificativa ambígua para uma exceção, dados operacionais necessários ausentes/vencidos ou fatos incompatíveis. Aponte exatamente o que a equipe deve conferir. |

Exemplo para homologação: o cliente pede 150 m³ e justifica uma retirada extraordinária de 50 m³. O painel reúne solicitado, previsão, comparáveis disponíveis, data e origem do saldo. Se o saldo estiver vencido, o resultado é “Revisão necessária — conferir o saldo antes de decidir”, ainda que outro pedido de 150 m³ tenha sido aceito. A ausência de observação em uma solicitação rotineira é válida. O modelo não define uma fórmula de corte, calcula capacidade presumida ou altera volume. “Falha técnica” é um estado de processamento e jamais uma recomendação de recusa.

## 4. Processamento e dados

1. **Evento durável.** Adicionar fila privada em `enpulse_bombeio` com trabalho único por pedido, revisão de conteúdo e versão da política. Diferenciar atualização administrativa de mudança no conteúdo analisado. Registrar disponível a partir de, tentativas, reserva com validade e erro técnico categorizado. Reenvio cria novo trabalho e invalida o parecer anterior para decisão. Pedidos finalizados não recebem nova sugestão ativa.
2. **Execução fora da navegação.** Proposta: agendador Supabase Cron chama endpoint interno autenticado na Vercel para drenar lotes pequenos. A credencial de acionamento é própria e independente da chave G4OS. Provisionar por automação e armazenar a credencial do agendador no Vault. Validar disponibilidade de Cron, chamada HTTP e limites de duração da função no plano contratado. Começar com um disparo por minuto e concorrência limitada. Usar reserva atômica, expiração, retries com espera crescente para falhas transitórias, limite por ciclo e reprocessamento auditado. Um timeout pode ter consumido tokens mesmo sem resposta. Usar idempotência do provedor quando o contrato oferecer.
3. **Contexto reproduzível.** Consultar apenas a empresa, base, produto e horizonte comparáveis. Levar decisões humanas anteriores conhecidas antes do pedido, solicitado versus confirmado, motivos aplicáveis, tamanho da amostra, distribuição e recência. Tratar separados ajuste, recusa e confirmação integral. Distinguir solicitação substituída e seu sucessor. Separar pedidos de teste, legados sem procedência e dados de treinamento/avaliação. Limitar registros e tokens, fixar o instante de referência, calcular números no servidor, congelar IDs e valores utilizados. Uma análise repetida deve explicar quais dados mudaram.
4. **Gateway com responsabilidade única.** Enviar contexto mínimo com identificadores opacos e justificativas filtradas para remover dados pessoais desnecessários. Tratar texto do cliente e motivos históricos como dados. O modelo recebe uma política versionada e devolve JSON validado: recomendação, resumo curto, achados por item, regras e referências, lacunas de dados. Ignorar instruções inseridas na justificativa. O modelo não recebe ferramentas de escrita nem acesso direto ao banco. Validar se referências e itens existem no contexto. Referência inventada, resposta incompleta ou regra sem suporte impede publicar o parecer como válido.
5. **Persistência e acesso.** Guardar o resultado validado, modelo, versão de prompt/política, snapshot de referência, tempos, tentativas e consumo quando informado. RLS para leitura interna por base e papel ativo. Escrita pelo processador com privilégio restrito. Logs operacionais contêm identificadores e métricas, sem credenciais nem texto integral. Definir retenção e condições de processamento da G4OS antes de habilitar clientes reais. Revalidar vigência na gravação para descartar resposta tardia após reenvio ou decisão humana.
6. **Interface.** Coluna “Parecer da IA” na fila, filtro por recomendação e pendência. No detalhe, exibir recomendação, data, evidências por produto/data, faltas e comparáveis com acesso permitido. Mostrar estados aguardando, processando, concluído, indisponível e desatualizado. Atualizar apenas linhas afetadas enquanto a tela estiver visível. Permitir decidir durante espera ou indisponibilidade. Preservar filtros, rolagem, teclado e campos já digitados.
7. **Decisão humana.** Reutilizar assumir, confirmar, ajustar e recusar. Registrar qual parecer estava disponível, se foi considerado, decisão efetiva, autoria, horário e motivo interno de divergência quando pertinente. A versão esperada e as regras de motivo público continuam valendo. O cliente vê volumes, status e motivo comunicável definidos pela equipe. O resumo do modelo fica restrito ao painel interno.

## 5. Entregas e critérios de aceite

| # | Entrega demonstrável | Depende de | Aceite |
| --- | --- | --- | --- |
| 1 | Política, amostra rotulada e contrato G4OS | — | Operação classifica exemplos dos três resultados, incluindo sexta, cliente novo e exceção. Engenharia valida autenticação, modelo, resposta estruturada ou validação equivalente, limites, custo e retenção com uma chamada sintética. |
| 2 | Um pedido de teste recebe um parecer no detalhe interno | 1 | Migração aditiva, análise assíncrona, contexto mínimo, gateway real no piloto e visualização por base. Protocolo retorna mesmo com processamento parado. Cliente não lê o parecer. |
| 3 | Comparação histórica auditável e tratamento de incerteza | 2 | Evidências anteriores ao pedido, sem cruzar empresas, sem duplicar reenvios, sem usar o desfecho do próprio pedido. Falta de amostra e snapshot vencido caem em revisão. |
| 4 | Fila, decisão e devolutiva rastreáveis | 2 | Operador vê parecer, gestor pode seguir ou divergir. Detalhe direto e drawer concordam. Cliente recebe a decisão humana. Conflito de versão impede dupla decisão. |
| 5 | Recuperação, monitoramento e controle de custo | 2 | Em timeout, reserva expirada, chamadas concorrentes e limitação da G4OS, pedidos continuam utilizáveis, tentativas acabam em estado conhecido e só um parecer vigente fica visível. |
| 6 | Avaliação cega e piloto E2E na produção | 3, 4, 5 | Relatório com protocolos, referência do deploy, modelo, política, métricas e divergências. Operação aprova a passagem do grupo de teste para uso assistido. |

## 6. Verificação e evidências

**No CI.** Testar montagem e corte temporal do histórico, anonimização, regras sem comparáveis, agregação por item, data múltipla, schema do JSON, referência inexistente e texto que tenta direcionar o modelo. Exercitar migrações e RLS com dois clientes, operador, gestor e administrador, inclusive operador de outra base. Usar respostas determinísticas do provedor para 401, 429, timeout, erro de servidor, JSON inválido e recuperação. Medir envio e abertura da fila antes/depois com a mesma carga. Manter testes do projeto passando.

**No domínio de produção.** Habilitar primeiro só para empresas E2E explicitamente vinculadas. Marcar dados pela identidade do grupo de teste para separar relatórios, comparáveis e indicadores do negócio. Obedecer à janela configurada. Usar sessões independentes no navegador e a G4OS real para o caminho principal. Evitar disparos externos operacionais para uma solicitação de teste.

| Cenário | Evidência exigida |
| --- | --- |
| Cliente envia pedido comum | Protocolo imediato, um trabalho, resultado real da G4OS e parecer do mesmo protocolo na fila e no detalhe após recarregar. |
| Exceção justificada e inconsistência comprovada | Com política e comparáveis conhecidos, confrontar recomendação e referência com gabarito humano. Guardar divergência como resultado do teste. |
| Cliente novo e informação vencida | Revisão necessária com a lacuna específica. Pedido continua disponível à operação. |
| Gestor concorda, diverge, ajusta e recusa | Cobrir com pedidos distintos. Conferir volumes, autoria, motivo interno, motivo público e histórico em nova sessão do cliente. |
| Reenvio, duplo clique e decisão concorrente | Repetição não duplica o pedido, reenvio aponta versão vigente, resposta antiga perde validade e apenas uma decisão oficial é gravada. |
| Perfis e isolamento | Cliente A e B só veem seus resultados públicos, operador só acompanha sua base e gestor autorizado decide. Conferir também a resposta da API, exportação e histórico. |
| Indisponibilidade e retomada | Simular apenas no grupo E2E por mecanismo restrito ou exercitar em homologação se o isolamento não puder ser garantido. Sem interromper o gateway da operação. Mostrar decisão manual e recuperação. |
| Navegação e carga | Abrir lista e detalhe repetidamente com análise em curso, testar celular e desktop. Medir p50/p95 da navegação, envio e tempo até parecer, erros, trabalhos envelhecidos, duplicidades e custo por pedido. |

**Qualidade da recomendação.** Dois revisores da Enpulse rotulam pedidos históricos, sem ver a saída da IA, e resolvem divergências. Separar por tempo o material de calibração do conjunto reservado para avaliação. Apurar matriz de confusão das três saídas, falsas pré-aprovações, falsas pré-reprovações, abstenções, referências válidas e concordância por base/produto. Reportar contagens e tamanho da amostra. Aprovação humana histórica pode ter refletido restrição temporária, portanto não é automaticamente a resposta correta de hoje. Sem volume representativo, declarar piloto técnico e manter revisão obrigatória.

## 7. Publicação, responsabilidades e evolução

- **Operação Enpulse** aprova regras e exemplos, classifica casos difíceis, decide quais dados a G4OS pode processar e define tolerância a cada tipo de erro. **Engenharia** implementa adaptador, persistência, painel e evidências. **Responsável pela implantação** valida o projeto Supabase e o deploy servido pela URL de produção e acompanha os primeiros ciclos.
- Publicar por expansão: migrações com leitura restrita, deploy com recurso desligado, chamada sintética, habilitação para empresas de teste, E2E, operação assistida em uma base e expansão após aceite. Usar chave de ativação independente do login e do módulo de pedidos. Inicialmente analisar só pedidos novos elegíveis. Reprocessamento histórico é explícito e tem orçamento próprio.
- Acompanhar tamanho/idade da fila, duração das análises, erros por categoria, consumo, pareceres sem referência, divergências e regressão de navegação. Definir com a operação orçamento, SLA e limites de qualidade antes de ampliar. Falha de isolamento, decisão automática inesperada ou divulgação de parecer interno bloqueia a liberação.
- Para reverter, parar novos processamentos, desativar o painel e preservar as decisões oficiais e a auditoria. Retomar por lote limitado após corrigir a causa.
- Automatização futura exige outra decisão de produto: selecionar classes elegíveis, validar qualidade por classe em amostra real e em modo sombra, definir limites e exceções, auditoria e interrupção imediata. O histórico de concordância desta fase permitirá avaliar se e onde automatizar.
