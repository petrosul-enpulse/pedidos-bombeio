# Ativação da plataforma Enpulse

**Estado local em 26/11/2026:** código e migrações preparados; formulário anônimo e rotas antigas retirados da aplicação. A remoção no repositório não altera tabelas nem pedidos remotos e não comprova que uma versão antiga implantada deixou de receber envios. Identifique e verifique o projeto Supabase de produção e o backup antes de aplicar migrações ou publicar a nova entrada. Não há fallback de escrita no código atual.

## 1. Criar o projeto e aplicar o banco

1. Confirmar o projeto Supabase de produção na organização Enpulse ou criá-lo caso ainda não exista. Guardar a **project ref** exibida na URL do dashboard, a **Project URL** e a **publishable key**. A project ref entra apenas nos comandos de implantação; a aplicação usa URL e publishable key por ambiente.
2. No diretório do repositório, inicializar e autenticar a [Supabase CLI](https://supabase.com/docs/guides/local-development/database-migrations). O login deve ser feito no terminal seguro, sem enviar PAT pelo chat ou registrar a chave em arquivos versionados.
3. Vincular o projeto de destino confirmado e aplicar as migrações em ordem:

```powershell
supabase init
supabase login
supabase link --project-ref <PROJECT_REF_DA_ENPULSE>
supabase db push --remote
```

A ordem é a sequência dos nomes dos arquivos: `20261118000001`–`20261118000006` e, em seguida, `20261126000001` (credenciamento), `00002` (programações), `00003` (pedidos programados), `00004` (operação e marcos), `00005` (relatórios), `00006` (suporte à importação legada) e `00007` (produtos por cliente). A `20261126000006` prepara a importação, mas não transfere dados. Nenhuma dessas migrações altera a tabela legada em `public`. Antes de `supabase db push --remote`, confirme que a project ref aponta ao destino correto, que o backup foi testado e revise a lista de alterações da CLI. `pnpm test` executa verificações com dados sintéticos; não comprova o estado do projeto remoto.

## 2. Habilitar a Data API e o acesso por e-mail

No projeto Supabase, incluir `enpulse_bombeio` em **API Settings → Exposed schemas**, conforme a [documentação de schemas personalizados](https://supabase.com/docs/guides/api/using-custom-schemas). Os grants e as políticas RLS ficam nas migrações; `anon` não recebe acesso ao schema. Validar com JWTs de cliente A, cliente B, leitura e gestor antes de liberar usuários reais.

Em **Authentication**, configurar entrada por e-mail e senha, confirmação de e-mail, convite, recuperação de senha, Site URL e URLs de retorno, SMTP próprio e limites de envio/tentativa. Desabilitar cadastro público; o aplicativo usa `signInWithPassword` e os acessos são criados por convite administrativo. Administradores devem configurar TOTP para ações sensíveis. Os detalhes de bootstrap e dos templates de convite estão em [CREDENCIAMENTO_PRODUCAO.md](CREDENCIAMENTO_PRODUCAO.md).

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
| `RESEND_API_KEY` | Chave do provedor de e-mail [Resend](https://resend.com/docs/api-reference/emails/send-email) |
| `ENPULSE_EMAIL_FROM` | Remetente de domínio verificado no provedor |
| `PLATFORM_PUBLIC_URL` | URL HTTPS pública do portal, usada nos links do e-mail |

Sem as duas variáveis públicas do projeto novo, `/acesso`, `/cliente` e `/operacao` exibem a tela de configuração pendente; `/` abre a demonstração isolada em qualquer ambiente. `/demo` continua acessível quando o portal real for ativado e exibe aviso permanente de dados fictícios. A ausência de configuração não habilita envio anônimo. O módulo administrativo também exige `SUPABASE_PLATFORM_SERVICE_ROLE_KEY` para enviar convites após confirmar administrador e MFA. Os pedidos cotidianos usam a sessão do usuário e as funções/RLS; não recebem service role.

Executar `pnpm test` e `pnpm run build`, testar as jornadas no projeto novo e só então configurar as variáveis no Vercel e liberar a branch para produção. A branch `main` pode acionar deploy automático.

O trabalhador `POST /api/internal/notificacoes` é separado das rotas de usuário e exige `Authorization: Bearer <NOTIFICATION_WORKER_TOKEN>`. Um agendador confiável deve chamá-lo na frequência operacional escolhida; a rotina reserva até 10 mensagens por chamada, usa chave de idempotência no Resend e agenda nova tentativa em falhas. Após 10 tentativas, a mensagem permanece em `falha` para investigação e reprocessamento controlado. O [Cron da Vercel no plano Hobby](https://vercel.com/i/event-driven-architecture) tem frequência diária, insuficiente para avisos próximos da confirmação. Escolher um agendador com frequência adequada antes de depender dos e-mails; a consulta no portal não depende deles.

## 4. Gates antes do corte

- Confirmar no banco todas as migrações até `20261126000007`, RLS de todas as tabelas, grants e schema exposto.
- Entrar como dois clientes distintos: cada um vê somente seus pedidos. Repetir pedido com a mesma chave e reenviar intencionalmente.
- Entrar como leitura, operador e gestor: verificar fila, recusa de ação sem papel, conflito de versão, confirmação com ajuste e motivo público.
- Validar visualmente desktop e celular, confirmação do pedido no portal do cliente e comunicação operacional.
- Definir método final de entrada interno, regra de aprovação de ajuste e reenvio após análise. A implementação local assume OTP individual, confirmação direta pelo gestor com motivo e reenvio no mesmo dia até conclusão.
- Configurar o provedor e o agendador, validar entrega real, falha e nova tentativa do trabalhador; localmente a reserva da outbox é testada, mas nenhum e-mail real foi enviado.
- Validar exportação CSV com dados reais e limite de 1000 pedidos por data/base. Cada exportação é auditada no banco.
- Identificar o projeto Supabase acessível, origem, destino, backup restaurável e responsável pelo corte. Seguir [CORTE_LEGADO.md](CORTE_LEGADO.md): exportar, validar clientes, importar em lotes e reconciliar contagens/volumes/status com a origem. Se uma implantação anterior ainda recebe pedidos pela rota pública, congele essa escrita e reconcilie o delta final **antes de publicar** este código sem fallback.
- Revogar o PAT antigo que apareceu na saída do helper local e cadastrar um novo pelo fluxo seguro antes de voltar a usar a conexão customizada.

O novo portal não é publicado automaticamente pela existência das migrações. Seu destino é configurável e a ativação exige projeto Supabase, usuários reais e validação em ambiente alvo.
