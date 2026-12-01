# Frontend de validação da plataforma

O frontend aprovado está disponível localmente em `/demo`. Ele usa uma persona de cliente e outra de integrante Enpulse, pedidos e saldos fictícios e um relógio de cenário fixo. Nada nesta área acessa o Supabase ou envia mensagens. Recarregar a página restaura os dados iniciais.

## Acesso

1. Na raiz do repositório, execute `pnpm dev` (ou `npm run dev` se npm estiver instalado).
2. Abra `http://localhost:3000/demo`. Se o servidor usar outra porta, substitua `3000`.
3. Escolha **Portal do cliente** ou **Central de operações**. A operação abre diretamente na fila de pedidos. Use o seletor no topo para alternar entre dia útil, sexta-feira e janela encerrada.

A demonstração também pode ser acessada em `/demo` no deploy de produção. Ela usa apenas dados fictícios e não exige segredos.

## Jornadas para validar

- Cliente: pedido D+1, previsão ausente versus `0 m³`, exceção, revisão, protocolo, histórico e retorno.
- Sexta: na Administração do cenário, escolha sábado, domingo ou segunda, distribua 1–3 bombeios entre as datas e selecione volume por data ou total do período. O formulário muda entre matriz e total sem inventar alocação.
- Operação: fila filtrável por cliente, protocolo e situação. A abertura de cada pedido permite conferir dados e decisão simulada.
- Marcos externos: registro manual da ação no Canal Cliente até 15h, confirmação da base até 15h30 e resultado.
- Relatório: exportação CSV exclusivamente de dados fictícios.

## Limite da primeira entrega

`/demo` permanece isolado das rotas reais e usa `MockPlatformGateway`. A implementação local da plataforma real evoluiu em módulos separados de programação, pedido, análise e relatório; esta demonstração não confirma a aplicação dessas migrações no Supabase remoto nem dados dinâmicos de produção. Consulte [o plano aprovado](REVISAO_REUNIAO_E_PLANO_FRONTEND.md) e [a especificação SDD](../sdd/specs/04-frontend-demonstracao.md) para decisões abertas e critérios.
