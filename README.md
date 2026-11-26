# Plataforma de pedidos de bombeio | Enpulse

Aplicação Next.js com acesso individual para clientes e integrantes Enpulse. O cliente consulta a programação e solicita bombeio; a operação acompanha pedidos, dados, decisões, devolutivas e relatórios. O domínio usa o schema Supabase `enpulse_bombeio`.

O formulário público antigo e suas rotas de escrita foram retirados do código local. A entrada `/` direciona ao novo acesso quando há Supabase configurado; no desenvolvimento sem conexão, abre `/demo`, identificada como simulação. Em produção sem conexão, a plataforma apresenta configuração pendente. **Não há fallback para envio anônimo.** Nenhuma tabela ou pedido remoto foi apagado por essa mudança.

## Executar localmente

```powershell
pnpm install
pnpm test
pnpm exec next dev -p 3100
```

Abra [http://localhost:3100](http://localhost:3100). Para usar o portal real, configure `.env.local` com a URL e a publishable key do projeto Supabase de destino conforme [ativação](docs/plataforma/ATIVACAO.md). A demonstração funciona sem credenciais e não grava pedidos reais.

## Publicação

Antes de publicar uma versão sem o formulário antigo, confirme o projeto Supabase de destino, aplique e verifique as migrações, teste login e pedidos reais, e reconcilie qualquer histórico ainda recebido pelo sistema antigo. A remoção do endpoint no código não migra nem exclui dados do banco. Siga [o runbook de ativação](docs/plataforma/ATIVACAO.md) e [o runbook de histórico](docs/plataforma/CORTE_LEGADO.md). O deploy da Vercel está descrito em [DEPLOY_VERCEL.md](docs/DEPLOY_VERCEL.md).

## Documentação

- [Plano mestre de produção](docs/plataforma/PLANO_PRODUCAO_2026-11-26.md)
- [Harness SDD e verificações](docs/sdd/README.md)
- [Design system](docs/plataforma/DESIGN_SYSTEM.md)
