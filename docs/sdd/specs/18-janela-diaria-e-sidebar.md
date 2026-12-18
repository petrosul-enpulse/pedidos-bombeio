# Janela diária automática e navegação lateral

**Estado:** implementado; validação de publicação em andamento
**Responsável pela decisão de negócio:** operação Enpulse
**Dependências:** identidade, pedido programado, regras da base e design system

## Objetivo e atores

O cliente solicita o pedido do ciclo vigente sem publicação manual. O administrador configura abertura, fechamento e passagem para o próximo dia. Gestor consulta a janela. Integrantes e clientes navegam por sidebar segundo seu papel.

## Cenários de aceite

1. Dada base ativa com regra, a primeira consulta autorizada cria exatamente um ciclo automático para a data operacional; consultas concorrentes devolvem o mesmo ciclo.
2. Dado ciclo de hoje, o envio é permitido a partir da abertura inclusive e bloqueado no fechamento inclusive, usando `clock_timestamp()` e o fuso da base.
3. Dada a política padrão, depois do fechamento o pedido de hoje encerra e a próxima janela abre no horário diário de amanhã.
4. Dada a política de liberação imediata, depois do fechamento o ciclo de amanhã abre e o formulário identifica a data futura antes do envio.
5. Dado pedido iniciado antes do corte e enviado depois, o banco rejeita o envio e o formulário conserva os campos para o próximo ciclo.
6. Dado ciclo manual antigo, ele permanece consultável com seus pedidos; novo ciclo automático na mesma data tem ID próprio.
7. Dado usuário sem vínculo com a base, consulta e envio são negados; gestor não altera regra; administrador cria regra apenas para vigência futura.
8. Dado integrante ou cliente autenticado, a sidebar contém apenas rotas pertinentes ao papel; URL direta continua sujeita às verificações do servidor.

## Invariantes

- Ciclo, data operacional, fuso, regra e instantes aplicados são snapshots. Alteração futura não reescreve pedidos.
- Um pedido vigente por cliente e ciclo; reenvio intencional e chave de idempotência preservados.
- A hora do navegador não decide a aceitação. A política de acesso vem da identidade e do banco.
- O ciclo manual não recebe novos pedidos após a ativação automática, mas seu histórico continua legível.

## Contratos

`programacao_atual(base)` devolve ciclo automático, estado, data operacional, abertura, fechamento, próxima data/abertura e política de passagem. `criar_pedido_programado` valida a janela congelada na transação e mantém o contrato do comprovante. `admin_configurar_janela_diaria` recebe base, vigência futura, abertura, fechamento e liberação imediata booleana; repetição idêntica devolve a mesma regra, conflito devolve erro. A publicação manual responde 410 na API e perde execução para `authenticated` no banco.

## Dados e autorização

Migração aditiva `automatic_daily_window`: regra recebe política de passagem; ciclo recebe origem e instantes; índices distinguem manual de automático; quantidade de bombeios fica nula no ciclo automático. Anônimo não executa RPC; cliente lê somente base vinculada e envia como solicitante; integrante lê conforme base; administrador altera janela. As funções `security definer` fixam `search_path` e revalidam `auth.uid()`.

## Experiência

Sidebar persistente no desktop, menu acessível no celular, item ativo e teclado/Escape. Página interna mostra somente Janela de envio e ciclo vigente. Cliente vê data operacional, abertura, fechamento e próxima janela; se a política abrir amanhã antes da meia-noite, “amanhã” aparece sem ambiguidade. Mensagens de erro preservam o rascunho.

## Observabilidade e reversão

Regras futuras geram evento administrativo. Monitorar erro de ciclo, rejeição na fronteira e duplicidade. Reversão do código mantém ciclos/pedidos e suas relações; desativar criação de novos ciclos exige migração de contenção, sem apagar histórico.

## Evidências

- `node scripts/verify-daily-window.mjs`: ciclo único, cliente não autorizado, coexistência manual, regra futura e envio idempotente passaram localmente.
- `pnpm test` e `pnpm exec tsc --noEmit`: passaram localmente em 18/12/2026.
- Migração `20261218200737_automatic_daily_window` aplicada ao projeto Supabase `ggnninmbkhswqhxdtkow` no schema `enpulse_bombeio`; leitura autenticada da Base Paulínia confirmou o ciclo automático e a próxima abertura.
- Navegação interna e menu móvel conferidos no navegador local, inclusive foco inicial e Escape. A conta de cliente não foi usada para teste visual neste corte.
- `pnpm test`, `pnpm exec tsc --noEmit` e `pnpm build` passaram; aplicação local reiniciada na porta 3100.
- Pendente: publicação na main e verificação da versão da Vercel.

## Decisões pendentes

Feriados, exceções extraordinárias e múltiplas datas não entram nesta fatia. O padrão de Paulínia permanece 08h–12h com abertura no próprio dia; a opção de liberar amanhã imediatamente fica disponível ao administrador.
