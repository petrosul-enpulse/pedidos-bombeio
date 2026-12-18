# Plano — janela automática de pedidos e navegação lateral

**Estado:** aprovado e implementado · 18/12/2026
**Escopo:** portal do cliente e portal interno Enpulse.
**Decisão de produto:** por padrão, cada pedido novo pertence à data local atual da base. Após o fechamento, o dia fica encerrado e a interface mostra o próximo dia de calendário. A própria janela define se o próximo dia abre no horário configurado dele ou imediatamente após o corte anterior; o padrão é abrir no próprio dia. A Base Paulínia começa com 08h–12h. Abertura, fechamento e política de passagem são editáveis com vigência futura.

## 1. Situação encontrada

A tela interna `/operacao/programacao` mistura publicação manual do ciclo (dia, datas atendidas, modo de volume e quantidade de bombeios) com o ajuste da janela. Sem programação publicada, o portal do cliente mostra “não há programação” e bloqueia pedidos. O banco exige um registro em `programacoes` para receber o pedido. A navegação principal hoje usa links no cabeçalho e botões em cada página.

## 2. Resultado esperado

- A operação vê **Janela de envio** como única configuração temporal. Um administrador escolhe base, horário de abertura, horário de fechamento, data futura de vigência e **quando liberar o próximo dia** (`no horário de abertura do próprio dia` ou `imediatamente após o fechamento anterior`); um gestor pode consultar a regra. No modo imediato, a tela explica que a abertura do próximo ciclo é o corte anterior e não usa o campo de abertura diária. Não há botão “Publicar programação”, seleção de datas, modo de volume nem número de bombeios na interface nova.
- Para cada base e data local existe um ciclo diário automático. O cliente envia volumes para **a data operacional exibida como hoje**, sem precisar que alguém publique o dia. A data alvo é a própria data operacional; produtos continuam com suas unidades e valores atuais.
- No horário exato de abertura o envio é permitido. No horário exato de fechamento o dia é encerrado. Com a política padrão, a tela mostra a próxima data e aguarda a abertura dela. Se o administrador ativar a liberação imediata, o formulário aceita pedidos para o dia seguinte após o corte e **exibe explicitamente essa data futura**, sem chamá-la de “hoje”. A transição sexta→sábado e domingo→segunda segue o calendário, sem exceção implícita.
- A hora oficial, o fuso da base, a regra aplicada e a data operacional são decididos pelo banco. O cliente pode começar um rascunho antes do corte, mas o envio após o corte recebe erro claro e mantém os campos para correção no próximo dia.
- O ciclo e a regra aplicados ficam gravados no pedido. Pedidos e programações existentes permanecem legíveis e imutáveis para auditoria.

### Máquina de estados da janela

| Estado | Condição no fuso da base | Portal do cliente | Operação |
| --- | --- | --- | --- |
| Aguardando abertura | Agora < abertura do ciclo correspondente | Próxima abertura e data; envio bloqueado | Mostra regra vigente e próximo horário |
| Aberta | Abertura ≤ agora < fechamento | Formulário e revisão disponíveis | Mostra corte e pedidos do dia |
| Encerrada | Agora ≥ fechamento de hoje | Pedido de hoje bloqueado; mostra próxima data | Fila de hoje continua consultável |
| Próximo dia liberado | Corte de hoje ocorreu e a política de passagem é imediata | Formulário identifica a data de amanhã antes da revisão | Fila de hoje permanece consultável; novos pedidos entram no próximo dia |
| Indisponível | Sem regra válida, base inativa ou erro de banco | Erro específico; nenhum envio | Alerta e diagnóstico sem publicação manual |

O padrão “pedido de hoje” não antecipa amanhã. A opção explícita de abertura imediata permite a mudança solicitada na própria Janela de envio; a data futura deve aparecer no formulário, confirmação, protocolo e histórico.

## 3. Contrato técnico

1. Criar migração incremental no schema `enpulse_bombeio` para distinguir ciclos `manual` e `automatico`, permitir criação sem um publicador humano e preservar os snapshots atuais. Guardar abertura e fechamento como instantes com fuso no ciclo automático, pois a abertura antecipada pode ocorrer na véspera da data operacional. A regra vigente de cada base permanece historizada por `vigencia_desde`; alterações não reescrevem ciclos nem pedidos anteriores. Adaptar o campo de bombeios para não atribuir uma quantidade operacional fictícia ao ciclo automático.
2. Uma função SQL transacional obtém ou cria de forma idempotente o ciclo da data local da base (`unique(base_id, data_envio, origem)`) a partir da regra vigente. Ela valida sessão e acesso à base antes de devolver dados. A criação pode ocorrer na primeira leitura ou envio do dia; não depende de cron, do navegador nem de publicação humana. Ciclos manuais anteriores continuam consultáveis, inclusive quando têm a mesma data de um ciclo automático.
3. O contrato de leitura devolve `dataOperacional`, `situacao`, `abreEm`, `fechaEm`, `proximaData`, `proximaAbertura`, `fuso`, `regraAplicada` e a política de passagem. As páginas inicial e de novo pedido usam o mesmo contrato. A API de envio valida novamente o ciclo e `clock_timestamp()` dentro da transação, independentemente do estado mostrado no navegador. A validação atual que exige `data_envio = data local de agora` deve ser substituída por comparação com os instantes congelados do ciclo, para permitir a abertura na véspera quando configurada.
4. O pedido automático grava `programacao_id`, `data_operacional`, horário de corte, fuso e regra aplicada. A unicidade de um pedido vigente por cliente e dia/base, reenvio intencional e chave de idempotência continuam valendo. O histórico diferencia um pedido automático de um manual sem alterar protocolos antigos.
5. A rota de ajuste da janela mantém autenticação, autorização de administrador, auditoria e vigência futura. Gestores consultam a regra; clientes apenas consultam a janela das bases permitidas. RLS e funções verificam cliente/base no banco. A rota antiga de publicação manual deixa de ser usada pelo produto e só perde `EXECUTE` após o corte seguro.
6. A fila interna usa por padrão a data operacional do ciclo aberto. Se o próximo dia abrir logo após o corte, seus novos pedidos aparecem imediatamente nessa fila; o dia anterior continua acessível pelo filtro. Cliente, relatórios e CSV mostram a mesma data operacional. A interface atualiza a situação no instante do corte e confirma o estado no servidor antes de enviar, sem depender de recarregar a página.

## 4. Navegação por sidebar

```text
Enpulse Energia
├─ Fila de pedidos                todos os integrantes
├─ Janela de envio                gestor e administrador
├─ Relatórios                     integrantes autorizados
├─ Acessos e clientes             administrador
└─ Minha conta                    todos

Portal do cliente
├─ Meus pedidos                   usuário do cliente
├─ Novo pedido                    solicitante; estado da janela visível
└─ Minha conta                    usuário do cliente
```

- Desktop: sidebar fixa de aproximadamente 232 px, marca no topo, item ativo claro, base/escopo e conta na parte inferior. A fila mantém o painel contextual de pedido. Ações específicas da página (atualizar, exportar, salvar) permanecem no conteúdo.
- Tablet: sidebar recolhível com rótulo acessível; conteúdo ocupa a largura disponível. Celular: botão “Abrir menu”, painel sobreposto, foco contido, Escape e fechamento ao navegar; sem rolagem horizontal.
- O layout autenticado preserva a sidebar entre rotas e usa links com prefetch e feedback visual existentes. O cabeçalho vira uma barra compacta com título/contexto e conta; não repete a navegação lateral. O login mantém layout próprio.
- Itens são montados no servidor a partir da identidade e papel efetivos. Esconder um item não concede nem substitui autorização: cada página e API continua verificando acesso. “Novo pedido” pode permanecer visível quando a janela estiver fechada, abrindo uma explicação clara sem permitir envio.
- Componentes e tokens seguem `DESIGN_SYSTEM.md`: verde Enpulse para ação/seleção, contraste AA, ícones acompanhados de texto, estados com rótulo e `aria-current=page`.

## 5. Entregas verificáveis (tickets locais após aprovação)

| Nº | Título | Bloqueado por | Resultado demonstrável |
| --- | --- | --- | --- |
| 01 | Sidebar interna por papel | Nenhum | Integrante navega entre fila, janela, relatórios, acessos e conta com menu responsivo, sem perder o contexto da fila e sem ver áreas não autorizadas. |
| 02 | Sidebar do cliente | 01 | Solicitante acessa pedidos, novo pedido e conta pelo mesmo padrão, com seleção de empresa preservada. |
| 03 | Ciclo diário automático | Nenhum | Cliente e operação consultam a janela e o próximo dia sem publicação manual; banco cria/snapshot do ciclo uma vez por base/data, inclusive abertura na véspera quando configurada. |
| 04 | Envio no ciclo vigente | 03 | Solicitante envia ou reenvia dentro da janela para a data operacional exibida, recebe protocolo e vê histórico; corte exato, concorrência, isolamento e idempotência são testados. |
| 05 | Configuração única da janela | 03, 04 | Administrador edita abertura/fechamento com vigência futura; gestor consulta; publicação manual e opções de datas/bombeios saem da interface. |
| 06 | Corte e aceite em produção | 01–05 | Migração aplicada, bases ativadas sem colisões, perfis e horários extremos testados, monitoramento e reversão documentados. |

Os tickets aprovados estão em `.scratch/janela-automatica-sidebar/issues/`, um por entrega. Nenhum ticket foi publicado em rastreador externo.

## 6. Verificação e publicação

- Testar em `America/Sao_Paulo` e outro fuso: 07:59:59, 08:00:00, 11:59:59, 12:00:00, virada do dia, sexta→sábado e domingo→segunda. Repetir com cada política de passagem, regra futura e base sem regra; conferir que a abertura antecipada identifica amanhã e não altera o pedido de hoje.
- Testar pedido iniciado antes do corte e confirmado depois; duas abas; repetição da mesma chave; reenvio; cliente A/B; anônimo; operador, gestor e administrador. Conferir que pedidos antigos mantêm data, modo e janela originais.
- Testar sidebar por teclado e leitor de tela, 390 px e desktop, URLs diretas, Voltar do navegador, permissão negada, menu móvel e desempenho das transições frequentes.
- Aplicar migração aditiva primeiro em ambiente de validação; comparar contagem de ciclos manuais futuros e escolher uma data de ativação sem conflito por base. Publicar código compatível com os dois formatos antes de ativar o automático. Não apagar tabelas nem pedidos históricos.
- Após o corte, monitorar ausência de ciclo, erro de autorização, pedidos rejeitados no horário de fronteira e pedidos duplicados. Reversão desativa novos ciclos automáticos por base e mantém os já gravados para leitura; nenhuma reversão apaga pedidos.

## 7. Fora do primeiro corte

Exceções por feriado, fechamento extraordinário e múltiplas datas de atendimento exigem decisão de produto própria. O modelo preserva os dados antigos para que essas regras possam ser redesenhadas depois sem perda de histórico.
