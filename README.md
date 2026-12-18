# Plataforma de pedidos de bombeio | Enpulse

Aplicação Next.js com acesso individual para clientes e integrantes Enpulse. O cliente consulta a programação e solicita bombeio; a operação acompanha pedidos, dados, decisões, devolutivas e relatórios. O domínio usa o schema Supabase `enpulse_bombeio`.

O formulário público antigo e suas rotas de escrita foram retirados do código local. A entrada `/` direciona ao novo acesso quando há Supabase configurado; sem conexão, abre `/demo`, identificada como simulação em qualquer ambiente. A demonstração usa somente dados fictícios e não grava pedidos. **Não há fallback para envio anônimo.** Nenhuma tabela ou pedido remoto foi apagado por essa mudança.

## Executar localmente

```powershell
pnpm install
pnpm test
pnpm exec next dev -p 3100
```

Abra [http://localhost:3100](http://localhost:3100). Para usar o portal real, configure `.env.local` com as três variáveis de [.env.example](.env.example) conforme o [runbook vigente](docs/plataforma/ACESSO_DIRETO_PRODUCAO.md). A demonstração funciona sem credenciais e não grava pedidos reais.

## Publicação

O portal real está em [pedidos-bombeio.vercel.app/acesso](https://pedidos-bombeio.vercel.app/acesso), conectado ao projeto Supabase `ggnninmbkhswqhxdtkow`. O acesso é por e-mail e senha criados pela administração, sem envio de e-mail nesta etapa. O [runbook de acesso direto](docs/plataforma/ACESSO_DIRETO_PRODUCAO.md) registra o estado implantado e o piloto ainda necessário. O [histórico legado](docs/plataforma/CORTE_LEGADO.md) permanece separado. O deploy da Vercel está descrito em [DEPLOY_VERCEL.md](docs/DEPLOY_VERCEL.md).

## Documentação

- [Plano mestre de produção](docs/plataforma/PLANO_PRODUCAO_2026-11-26.md)
- [Harness SDD e verificações](docs/sdd/README.md)
- [Design system](docs/plataforma/DESIGN_SYSTEM.md)
