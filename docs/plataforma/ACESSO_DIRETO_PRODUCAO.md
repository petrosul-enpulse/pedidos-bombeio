# Ativação de produção — acesso direto com e-mail e senha

Este é o runbook vigente da primeira etapa. O administrador da Enpulse cria contas individuais e entrega cada senha inicial diretamente à pessoa. Não há envio de e-mail, convite, link de verificação ou recuperação automática nesta etapa.

## Estado confirmado em 17/12/2026

| Componente | Estado |
| --- | --- |
| Supabase | Projeto `pedidos-bombeio` (`ggnninmbkhswqhxdtkow`) da organização Petrosul Enpulse, plano Free. |
| Banco | 17 migrações registradas, até `20261217000004_acesso_direto.sql`; schema `enpulse_bombeio` exposto na Data API, tabelas de negócio com RLS. A Data API nega leitura anônima do schema. |
| Auth | Cadastro público desabilitado; confirmação de e-mail desabilitada (`mailer_autoconfirm=true`); Site URL `https://pedidos-bombeio.vercel.app`; senha mínima de 12 caracteres; TOTP disponível. |
| Dados reais | Um usuário Auth (`lucas.reis@g4educacao.com`), um vínculo interno de administrador e um evento de bootstrap; zero vínculos de cliente e zero pedidos. A senha inicial está protegida por DPAPI no perfil Windows que executou o bootstrap. |
| Vercel | [Production](https://pedidos-bombeio.vercel.app/acesso) publicada no commit `989d66c` pelo [workflow de deploy](https://github.com/petrosul-enpulse/pedidos-bombeio/actions/runs/50189601603). `/` redireciona para `/acesso`; APIs reais sem sessão retornam `401`. O [PR #2](https://github.com/petrosul-enpulse/pedidos-bombeio/pull/2) está integrado à `main`. |

Os templates de convite e recuperação não foram publicados: o Supabase Free recusou a personalização com o provedor de e-mail padrão. Eles não são usados neste fluxo direto. Não configure SMTP ou Resend para ativar esta etapa.

## 1. Confirmar banco e código

No diretório do repositório, confirme que a CLI está autenticada e vinculada ao projeto `ggnninmbkhswqhxdtkow`. `pnpm dlx supabase db push --remote --dry-run` deve listar **nenhuma** migração pendente. Não reaplique versões já registradas. Execute `pnpm test`, `pnpm exec tsc --noEmit` e `pnpm run build` antes de publicar o código.

A migração de acesso direto mantém a função `credencial_cliente_liberada()` por compatibilidade com as políticas RLS, mas agora ela exige vínculo de cliente ativo, sessão existente em `auth.sessions` e método de autenticação `password` no JWT. Ela não consulta `credenciais_cliente`. Os RPCs antigos de provisionamento por link perderam permissão de execução para `authenticated`.

## 2. Criar o primeiro administrador

O endereço inicial indicado é `lucas.reis@g4educacao.com`. `email@enpulse.com` e a senha informada no chat eram exemplos e não devem ser usados em produção.

**Concluído neste projeto em 17/12/2026.** O script foi executado com `-GuardarSenhaProtegida` e criou o usuário Auth `0ebe8a25-f099-47ff-8ca5-5b4052a78db8`. O vínculo interno e o evento de auditoria abaixo também foram gravados e conferidos. Não repita o bootstrap.

Para obter a senha inicial, abra um terminal privado **com o mesmo usuário Windows** e execute `powershell -ExecutionPolicy Bypass -File .\scripts\revelar-senha-primeiro-admin.ps1`. Guarde-a em um gerenciador de senhas. Depois use `-ApagarAposExibir` para remover a cópia local protegida; não envie a senha por chat, Git ou chamados.

O procedimento reproduzível para um **novo projeto vazio** é:

1. Com `pnpm` e CLI autenticada, execute `powershell -ExecutionPolicy Bypass -File .\scripts\bootstrap-primeiro-admin.ps1 -GuardarSenhaProtegida -Email lucas.reis@g4educacao.com`. O script confere o projeto, cria a identidade no Supabase Auth com e-mail confirmado administrativamente e gera uma senha aleatória protegida por DPAPI para o usuário Windows atual.
2. No SQL Editor do **mesmo projeto**, substitua `UUID_DO_AUTH` pelo UUID mostrado e execute o bloco abaixo uma única vez. Ele confere o e-mail, recusa um segundo administrador inicial e registra auditoria.

```sql
begin;
do $$
declare
  v_user uuid := 'UUID_DO_AUTH'::uuid;
  v_email text := 'lucas.reis@g4educacao.com';
begin
  if exists (
    select 1 from enpulse_bombeio.usuarios_enpulse
    where papel = 'administrador' and ativo
  ) then
    raise exception 'Ja existe administrador ativo';
  end if;
  if not exists (
    select 1 from auth.users
    where id = v_user and lower(btrim(email)) = v_email
      and email_confirmed_at is not null
      and raw_app_meta_data ->> 'enpulse_bombeio' = 'true'
  ) then
    raise exception 'UUID, email ou confirmacao Auth nao conferem';
  end if;
  insert into enpulse_bombeio.usuarios_enpulse(user_id, email, papel, ativo)
    values (v_user, v_email, 'administrador', true);
  insert into enpulse_bombeio.eventos_administrativos
    (tipo, origem, ator_id, alvo_user_id, depois)
    values ('bootstrap_administrador', 'bootstrap', null, v_user,
      jsonb_build_object('papel', 'administrador', 'metodo', 'auth_admin'));
end;
$$;
commit;
```

3. Confira que existe um vínculo ativo e um evento `bootstrap_administrador`. Se o script criar o usuário Auth mas o SQL falhar, **concilie esse UUID**; não execute o script novamente para o mesmo e-mail.

Na primeira entrada, o administrador usa a senha individual, o código inicial da Central `123456` e configura TOTP. O banco armazena somente o hash bcrypt do código. Depois do piloto, gire o código com [configurar-codigo-interno.ps1](../../scripts/configurar-codigo-interno.ps1); a rotação revoga validações anteriores.

## 3. Conectar a aplicação na Vercel

As três variáveis abaixo foram cadastradas como **GitHub Actions secrets** no repositório `petrosul-enpulse/pedidos-bombeio`, sem publicar valores no código. O workflow manual `deploy-vercel.yml` as sincroniza para o projeto Vercel `pedidos-bombeio` em **Production** antes de iniciar o deploy. Ele usa os segredos `VERCEL_TOKEN`, `VERCEL_ORG_ID` e `VERCEL_PROJECT_ID` já existentes. A primeira execução foi concluída em 17/12/2026, no commit `989d66c`.

| Variável | Valor / origem |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://ggnninmbkhswqhxdtkow.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key do mesmo projeto, em Supabase → Settings → API Keys. |
| `SUPABASE_PLATFORM_SERVICE_ROLE_KEY` | Secret key `sb_secret_...` do mesmo projeto, somente no servidor; necessária para criar e redefinir contas pelo Auth Admin. |

A chave secreta **não** pode ter prefixo `NEXT_PUBLIC_`, aparecer no repositório nem ser enviada no chat. Mantenha Preview sem apontar para o banco de produção enquanto não houver projeto separado de homologação. O workflow é a fonte da configuração: ao girar uma chave, atualize o respectivo GitHub Actions secret e execute novamente o deploy manual. [A Vercel só aplica variáveis alteradas a novos deployments](https://vercel.com/docs/environment-variables/managing-environment-variables).

`RESEND_API_KEY`, `ENPULSE_EMAIL_FROM`, `PLATFORM_PUBLIC_URL`, `NOTIFICATION_WORKER_TOKEN` e `CREDENTIAL_WORKER_TOKEN` não são necessários para login, cadastro direto ou pedidos nesta fase. Mantenha `ENPULSE_WORKERS_ENABLED` desligado no GitHub. Os endpoints legados de notificação permanecem sem operação e nenhum aviso por e-mail é enviado.

## 4. Criar acessos pela Central

Depois do deploy, entre em `/acesso` com o administrador inicial. O sistema pede o código da Central por sessão e TOTP para administração.

1. Em **Operação → Administração**, use **Cadastrar distribuidora** para informar CNPJ, razão social e bases. Revise os produtos permitidos antes de criar solicitantes.
2. Em **Usuários do cliente → Criar acesso do cliente**, informe o e-mail individual e o papel `solicitante` ou `leitura`. O servidor cria a identidade no Auth, confirma o e-mail administrativamente, grava o vínculo com a distribuidora e mostra a senha aleatória **uma única vez**. Entregue e-mail e senha à pessoa por um canal controlado. `solicitante` pode enviar pedidos; `leitura` só acompanha.
3. Em **Integrantes Enpulse → Criar acesso interno**, escolha o papel `leitura`, `operador`, `gestor` ou `administrador` e as bases autorizadas. A senha também aparece uma única vez. Cada integrante usa uma conta própria; o domínio do e-mail, sozinho, não concede acesso.
4. Se a pessoa perder a senha, o administrador usa **Redefinir senha** ou **Gerar nova senha** na conta correspondente. A operação gera novo segredo, registra evento sem a senha e revoga sessões antigas. Suspender usuário, distribuidora ou vínculo bloqueia o acesso com a sessão aberta.

Se a criação no Auth funcionar e o vínculo falhar, use a opção de **Recuperar cadastro** após conferir identidade e projeto. Não crie outra identidade com o mesmo e-mail. Vincular uma conta já existente a outra distribuidora exige conferência explícita, pois a senha e a identidade serão compartilhadas entre seus vínculos autorizados.

## 5. Entrar e pedir bombeio

- O cliente entra com e-mail e senha em `/acesso`, é direcionado a `/cliente`, escolhe a programação disponível e envia o pedido. Pedidos, itens e eventos são persistidos em `enpulse_bombeio` e aparecem na fila da Central.
- O integrante entra com e-mail e senha, confirma o código da Central e acessa `/operacao` conforme papel e bases. Administradores concluem TOTP para ações administrativas.
- Uma sessão criada por link ou sem registro em `auth.sessions` não libera o portal do cliente. O usuário não pode consultar dados de outra distribuidora pela interface, API ou Data API direta.

## 6. Validar antes de liberar o piloto

- Já conferidos: build e testes da `main`, login real do administrador no Supabase Auth, isolamento do código por sessão, redirecionamento da produção para login, e respostas `401` das APIs reais sem sessão. Após login de senha, a produção redireciona a Central para o código; a rota administrativa exige TOTP (`mfa_required`).
- Ainda depende de ação individual: abrir a senha inicial protegida no Windows, configurar TOTP no primeiro acesso e criar clientes reais para o teste completo de pedidos. Não cadastre cliente fictício na base de produção para simular o piloto.
- Confirmar as 17 migrações no Supabase, todas as tabelas de negócio com RLS e nenhum dado legado inesperado.
- Entrar como administrador, concluir código e TOTP, criar duas distribuidoras e dois usuários de cliente distintos. Enviar um pedido real controlado com o primeiro e confirmar que aparece na fila interna e no histórico desse cliente, mas não no segundo.
- Testar `leitura` sem permissão de enviar pedido, operador sem administração, gestor com escopo de base e administrador sem TOTP ou sem código bloqueado.
- Redefinir a senha de um cliente e de um integrante; JWTs e sessões anteriores devem perder acesso, e a nova senha deve exigir novo login. Suspender uma conta com sessão aberta e comprovar bloqueio.
- Conferir logs e respostas: senha, chave privada e tokens não podem aparecer. Revisar os avisos do linter relativos a RPCs `SECURITY DEFINER` intencionalmente expostos a `authenticated`; cada função administrativa deve validar `admin_autorizado()` ou papel/base internamente. Também acompanhar os avisos de desempenho RLS no crescimento dos pedidos.
- Verificar a URL de Production depois do deploy: `/` deve abrir `/acesso` e a API real não deve mais responder `503` por falta de configuração.

## Limites desta etapa

Não há e-mail, convite, verificação por link, aviso de pedido ou recuperação de senha pela própria pessoa. Redefinição é feita pela Central. O código compartilhado inicial `123456` é provisório e deve ser girado antes de ampliar o uso. Preview não é ambiente de teste com dados reais até existir um Supabase de homologação separado.
