# Ativação da plataforma Enpulse

> **Documento histórico, superado em 17/12/2026.** Este procedimento descreve convites, senha provisória e e-mail. O fluxo vigente é [acesso direto em produção](ACESSO_DIRETO_PRODUCAO.md). Não execute os passos abaixo para a etapa atual.

O [plano de ativação com dados reais e credenciamento por senha temporária](PLANO_SUPABASE_PRODUCAO_2026-12-17.md) organiza as entregas e dependências propostas em 17/12/2026. Este runbook registra a sequência de implantação e seus critérios de validação.

**Estado em 17/12/2026:** a aplicação publicada ainda abre `/demo` e a API de pedidos reais responde `503`. O projeto Supabase de destino foi confirmado como `pedidos-bombeio` (`ggnninmbkhswqhxdtkow`) na organização Petrosul Enpulse; ele está vazio, sem migrações ou usuários. As migrações e os fluxos novos deste repositório são preparação local até que esse projeto seja migrado e conectado ao ambiente Vercel. Não há fallback de escrita no código atual.

## 1. Aplicar o banco no projeto confirmado

1. Usar somente o projeto Supabase `pedidos-bombeio` (`ggnninmbkhswqhxdtkow`). A aplicação usa a Project URL e a publishable key por ambiente.
2. No diretório do repositório, autenticar a [Supabase CLI](https://supabase.com/docs/guides/local-development/database-migrations). O login da CLI é separado da conexão Supabase do Codex; conclua o fluxo no navegador em terminal privado, sem enviar PAT pelo chat ou registrar a chave em arquivos versionados.
3. Vincular o projeto confirmado e aplicar as migrações em ordem:

```powershell
pnpm dlx supabase login
pnpm dlx supabase link --project-ref ggnninmbkhswqhxdtkow
pnpm dlx supabase db push --remote --dry-run
pnpm dlx supabase db push --remote
```

A ordem é a sequência dos nomes dos arquivos: `20261118000001`–`20261118000006`, `20261126000001`–`20261126000007` e `20261217000001`–`20261217000003` (código da Central, credencial provisória e grants de função pública). A `20261126000006` prepara a importação, mas não transfere dados. A última migração apenas revoga execução pública de `public.rls_auto_enable()` quando a função existe; nenhuma migração altera dados da tabela legada em `public`. Antes de `supabase db push --remote`, confirme que a project ref aponta ao destino correto, que o backup foi testado e revise a lista de alterações da CLI. `pnpm test` executa verificações com dados sintéticos; não comprova o estado do projeto remoto.

A migração `20261217000001` grava apenas um hash bcrypt do código inicial `123456`, conforme solicitado para o piloto. Depois de testar o acesso com JWT real, use [configurar-codigo-interno.ps1](../../scripts/configurar-codigo-interno.ps1) para girar o código em um terminal privado, com `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_PLATFORM_SERVICE_ROLE_KEY` e `ENPULSE_SUPABASE_PROJECT_REF` apontando ao **mesmo projeto confirmado**. O script confere a project ref no host, solicita o novo código oculto e mostra somente a versão gravada. Não registre a chave privada ou novos códigos no Git, em logs ou no chat. A rotação revoga as sessões anteriores da Central.

## 2. Habilitar a Data API e o acesso por e-mail

No projeto Supabase, incluir `enpulse_bombeio` em **API Settings → Exposed schemas**, conforme a [documentação de schemas personalizados](https://supabase.com/docs/guides/api/using-custom-schemas). Os grants e as políticas RLS ficam nas migrações; `anon` não recebe acesso ao schema. Validar com JWTs de cliente A, cliente B, leitura e gestor antes de liberar usuários reais.

Em **Authentication**, configurar entrada por e-mail e senha, confirmação de e-mail, convite, recuperação de senha, Site URL e URLs de retorno, SMTP próprio e limites de envio/tentativa. Desabilitar cadastro público; o aplicativo usa `signInWithPassword` e os acessos são criados por convite administrativo. Administradores devem configurar TOTP para ações sensíveis. Os detalhes de bootstrap e dos templates de convite estão em [CREDENCIAMENTO_PRODUCAO.md](CREDENCIAMENTO_PRODUCAO.md).

O arquivo `supabase/config.jsonc` descreve o ambiente **local** e contém `http://localhost:3100` como Site URL. Não executar `supabase config push` em produção com esse arquivo; registrar antes a URL pública, os redirects e as configurações Auth de produção. A CLI de migrações acima aplica somente o banco.

Depois de criar os usuários no Auth, cadastrar os vínculos com UUIDs reais. O primeiro administrador segue o bootstrap documentado; os demais integrantes e clientes são convidados pelo módulo administrativo. Exemplo de vínculo manual para ensaio controlado de um cliente piloto:

```sql
insert into enpulse_bombeio.clientes (cnpj, razao_social)
values ('<CNPJ_NORMALIZADO>', '<RAZAO_SOCIAL>')
returning id;

insert into enpulse_bombeio.clientes_bases (cliente_id, base_id)
select '<CLIENTE_UUID>'::uuid, id from enpulse_bombeio.bases where codigo = 'PAULINIA';

insert into enpulse_bombeio.usuarios_cliente (user_id, cliente_id)
values ('<AUTH_USER_UUID>'::uuid, '<CLIENTE_UUID>'::uuid);
```

Para um integrante Enpulse, vincular `auth.users.id` em `usuarios_enpulse` com papel `leitura`, `operador`, `gestor` ou `administrador`. Para os três primeiros, vincular as bases em `acessos_base`; o administrador tem escopo global. Cada pessoa deve usar uma identidade própria. Os valores de exemplo acima são placeholders para ensaio, não um caminho alternativo ao credenciamento de produção.

## 3. Conectar a aplicação

Preencher `.env.local` no desenvolvimento e as variáveis de ambiente do projeto Vercel no ambiente correspondente:

| Variável | Uso |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL do projeto novo |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key do mesmo projeto |
| `SUPABASE_PLATFORM_SERVICE_ROLE_KEY` | Chave privada do projeto novo, somente no servidor para convites Auth Admin e trabalhador de notificações |
| `NOTIFICATION_WORKER_TOKEN` | Segredo aleatório com pelo menos 32 caracteres para chamar o trabalhador |
| `CREDENTIAL_WORKER_TOKEN` | Segredo aleatório distinto, com pelo menos 32 caracteres, para vencer credenciais provisórias no Auth |
| `RESEND_API_KEY` | Chave do provedor de e-mail [Resend](https://resend.com/docs/api-reference/emails/send-email) |
| `ENPULSE_EMAIL_FROM` | Remetente de domínio verificado no provedor |
| `PLATFORM_PUBLIC_URL` | URL HTTPS pública do portal, usada nos links do e-mail |

Sem as duas variáveis públicas do projeto novo, `/acesso`, `/cliente` e `/operacao` exibem a tela de configuração pendente e `/` abre a demonstração isolada. Com as variáveis, `/` direciona para `/acesso`. `/demo` continua acessível quando o portal real for ativado e exibe aviso permanente de dados fictícios. A ausência de configuração não habilita envio anônimo. O módulo administrativo também exige `SUPABASE_PLATFORM_SERVICE_ROLE_KEY` para provisionar usuários após confirmar administrador, código interno e MFA. Os pedidos cotidianos usam a sessão do usuário e as funções/RLS; não recebem service role.

Executar `pnpm test` e `pnpm run build`, testar as jornadas no projeto novo e só então configurar as variáveis no Vercel e liberar a branch para produção. A branch `main` pode acionar deploy automático.

O trabalhador `POST /api/internal/notificacoes` é separado das rotas de usuário e exige `Authorization: Bearer <NOTIFICATION_WORKER_TOKEN>`. Um agendador confiável deve chamá-lo na frequência operacional escolhida; a rotina reserva até 10 mensagens por chamada, usa chave de idempotência no Resend e agenda nova tentativa em falhas. Após 10 tentativas, a mensagem permanece em `falha` para investigação e reprocessamento controlado. O [Cron da Vercel no plano Hobby](https://vercel.com/i/event-driven-architecture) tem frequência diária, insuficiente para avisos próximos da confirmação. Escolher um agendador com frequência adequada antes de depender dos e-mails; a consulta no portal não depende deles.

O workflow [trabalhadores-plataforma.yml](../../.github/workflows/trabalhadores-plataforma.yml) agenda chamadas à fila de notificações e ao vencimento de credenciais provisórias em dias úteis a cada 15 minutos durante o expediente estendido, com uma verificação diária adicional. Ele permanece inativo até definir `ENPULSE_WORKERS_ENABLED=true` nas variables **do repositório** GitHub e cadastrar `NOTIFICATION_WORKER_TOKEN` e `CREDENTIAL_WORKER_TOKEN` nos secrets **do repositório** com os mesmos valores configurados na Vercel. Use **Actions → Processar filas da plataforma → Run workflow** na `main` para conferir as duas rotas antes de habilitar o agendamento. A agenda do GitHub é de melhor esforço; acompanhe falhas e atraso na outbox. A verificação de vencimento do acesso é aplicada pelo banco mesmo se o trabalhador atrasar. [Limite mínimo e comportamento do agendamento](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule). Em repositórios privados no GitHub Free, os secrets de ambiente não estão disponíveis; por isso o workflow usa secrets do repositório. [Disponibilidade dos secrets de ambiente](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments#environment-secrets). Monitore a franquia mensal de Actions da organização ao ativar a agenda. [Uso incluído no plano](https://docs.github.com/en/billing/concepts/product-billing/github-actions#free-use-of-github-actions).

## 4. Gates antes do corte

- Confirmar no banco todas as migrações até `20261217000003`, RLS de todas as tabelas, grants e schema exposto.
- Entrar como dois clientes distintos: cada um vê somente seus pedidos. Repetir pedido com a mesma chave e reenviar intencionalmente.
- Entrar como leitura, operador e gestor: verificar fila, recusa de ação sem papel, conflito de versão, confirmação com ajuste e motivo público.
- Validar visualmente desktop e celular, confirmação do pedido no portal do cliente e comunicação operacional.
- Definir método final de entrada interno, regra de aprovação de ajuste e reenvio após análise. A implementação local assume OTP individual, confirmação direta pelo gestor com motivo e reenvio no mesmo dia até conclusão.
- Configurar o provedor e o agendador, validar entrega real, falha e nova tentativa do trabalhador; localmente a reserva da outbox é testada, mas nenhum e-mail real foi enviado.
- Validar exportação CSV com dados reais e limite de 1000 pedidos por data/base. Cada exportação é auditada no banco.
- Caso apareça uma origem legada antes do corte, seguir [CORTE_LEGADO.md](CORTE_LEGADO.md): exportar, validar clientes, importar em lotes e reconciliar contagens/volumes/status com a origem. A auditoria inicial do projeto de destino encontrou zero tabelas de negócio, zero usuários e zero migrações.
- Revogar o PAT antigo que apareceu na saída do helper local e cadastrar um novo pelo fluxo seguro antes de voltar a usar a conexão customizada.

O novo portal não é publicado automaticamente pela existência das migrações. Seu destino é configurável e a ativação exige projeto Supabase, usuários reais e validação em ambiente alvo.
