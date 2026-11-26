# Ativação do credenciamento em homologação e produção

**Estado:** runbook preparado em 26/11/2026; ainda não executado remotamente.

**Escopo:** somente F1–F3 do [plano aprovado](PLANO_PRODUCAO_2026-11-26.md). O pedido D+1, sexta e análise exigem as próximas fatias antes do corte público.

## 1. Pré-condições e responsáveis

1. TI Enpulse confirma a **project ref** do Supabase de destino e lê schemas, migrações, Auth, usuários e tabelas atuais. A conexão customizada recusou leitura na sessão de planejamento; não presumir destino vazio. Registrar ambiente, referência e responsável em registro privado de implantação, sem chaves no Git/chat.
2. Aplicar as migrações locais em **homologação isolada** e validar o harness. Em produção, aplicar apenas migrações ausentes por procedimento controlado; não editar nem reaplicar migrations já registradas. Revisar `public` legado e contar pedidos antes de qualquer corte.
3. Habilitar `enpulse_bombeio` na Data API somente depois de conferir grants/RLS e testes negativos com JWTs reais. A migration de credenciamento exige as seis migrations anteriores. Ver [schemas personalizados](https://supabase.com/docs/guides/api/using-custom-schemas) e [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).
4. Confirmar no projeto Supabase Auth: provedor e-mail/senha, confirmação de e-mail, cadastro público fechado, TOTP habilitado para administradores, URL pública do site, limites de envio/tentativa e SMTP próprio. O SMTP padrão serve apenas para teste e pode recusar endereços fora da equipe do projeto. Ver [convites](https://supabase.com/docs/guides/auth/users), [SMTP](https://supabase.com/docs/guides/auth/auth-smtp) e [MFA](https://supabase.com/docs/guides/auth/auth-mfa).
5. Conferir no Vercel por ambiente, sem copiar valores para o repositório: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_PLATFORM_SERVICE_ROLE_KEY` (servidor apenas) e `PLATFORM_PUBLIC_URL`. Preview/homologação não podem apontar para o projeto de produção. A conexão ao Supabase não surge automaticamente só por vincular GitHub à Vercel.

## 2. Links de convite e recuperação

Autorizar `https://<dominio-da-plataforma>/acesso/ativar` na lista de Redirect URLs do Supabase; repetir para a URL de homologação no projeto de homologação. Configurar Site URL para a origem HTTPS desse mesmo ambiente. O `redirectTo` enviado pela API precisa estar na allow list; se não estiver, Supabase pode redirecionar para o Site URL sem sinalizar erro.

Em ambiente SSR, os templates de **Invite user** e **Reset password** devem enviar `token_hash` à rota da aplicação, conforme a [documentação de templates](https://supabase.com/docs/guides/auth/auth-email-templates):

```text
Convite:      {{ .SiteURL }}/acesso/ativar?token_hash={{ .TokenHash }}&type=invite
Recuperação:  {{ .SiteURL }}/acesso/ativar?token_hash={{ .TokenHash }}&type=recovery
```

O Site URL deve ser a origem, sem barra final no template. Personalizar assunto e corpo sem incluir dados sensíveis. Testar o link real em homologação: abrir, estabelecer sessão, definir senha e acessar o portal. Um link vencido deve levar à mensagem de recuperação. Se o provedor de e-mail reescrever links, desabilitar rastreamento nos e-mails Auth e repetir o teste.

## 3. Bootstrap do primeiro administrador

O e-mail mencionado na conversa é **somente de teste**. O endereço real do primeiro administrador precisa ser confirmado como **individual e pertencente a pessoa responsável**. A senha informada no chat não entra neste procedimento. Se foi usada em qualquer sistema, substituí-la.

1. No dashboard Supabase do projeto correto, **Authentication → Users → Invite user**, envie convite ao endereço confirmado. Não marque e-mail como confirmado artificialmente e não defina senha por terceiro. Copie o UUID gerado em canal privado; confira endereço e UUID antes da etapa SQL.
2. Após aplicar a migration de credenciamento, execute **uma vez** no SQL Editor do projeto correto, com `UUID_DO_AUTH` e `EMAIL_INDIVIDUAL` substituídos por valores conferidos. O bloco falha se já houver administrador ativo ou se o UUID/e-mail não forem a mesma identidade.

```sql
begin;
do $$
declare
  v_user uuid := 'UUID_DO_AUTH'::uuid;
  v_email text := lower(btrim('EMAIL_INDIVIDUAL'));
begin
  if exists (
    select 1 from enpulse_bombeio.usuarios_enpulse
    where papel = 'administrador' and ativo
  ) then
    raise exception 'Já existe administrador ativo; use o módulo da plataforma';
  end if;
  if not exists (
    select 1 from auth.users where id = v_user and lower(btrim(email)) = v_email
  ) then
    raise exception 'UUID e e-mail do Auth não conferem';
  end if;
  insert into enpulse_bombeio.usuarios_enpulse(user_id, email, papel, ativo)
  values (v_user, v_email, 'administrador', true);
  insert into enpulse_bombeio.eventos_administrativos
    (tipo, origem, ator_id, alvo_user_id, depois)
  values ('bootstrap_administrador', 'bootstrap', null, v_user,
    jsonb_build_object('papel', 'administrador', 'metodo', 'convite_auth_dashboard'));
end;
$$;
commit;
```

3. Verifique que há **um** vínculo admin e **um** evento `bootstrap_administrador`; registre o executor, data, projeto e evidência em local privado de mudanças. O convidado abre o link, define senha exclusiva, entra e configura TOTP em `/acesso/mfa`. Teste `/operacao/administracao` com `aal2` e recusa com `aal1`.
4. Pelo módulo, convide **um segundo administrador individual**, conclua senha/MFA e teste ambos. O banco impede suspender/rebaixar o último administrador ativo. Depois, cadastre integrantes e distribuidoras piloto.

Não inserir usuário no Auth diretamente por SQL. Não guardar senha inicial no SQL Editor ou em variáveis de ambiente. Se o convite do primeiro admin falhar, corrija Auth/SMTP antes de repetir; não crie um segundo UUID sem reconciliar o primeiro.

## 4. Verificações do piloto

- Entrar como dois clientes de CNPJs distintos; cada um consulta somente seu cliente por UI e API. Tentar consultar o ID do outro deve falhar por RLS.
- Convidar solicitante e usuário `leitura`; `leitura` não envia nem reenvia por API/RPC. Suspender a pessoa com sessão aberta e comprovar bloqueio imediato.
- Convidar integrante `operador` e `gestor` com base específica; nenhum deles vê ou altera administração. Conta com e-mail do domínio interno mas sem vínculo não ganha acesso.
- Tentar suspender o último admin; banco recusa. Alterar base/papel do segundo admin e conferir evento antes/depois.
- Testar CNPJ inválido/duplicado, e-mail já existente, convite vencido, recuperação e falha SMTP. Vincular conta existente a uma segunda distribuidora só após confirmação explícita da identidade.
- Simular falha entre o convite Auth e o vínculo de domínio: a pessoa fica sem acesso. Se o e-mail ainda não foi confirmado, repetir o convite. Se já foi confirmado, selecionar **Vincular conta existente verificada** no cadastro da equipe ou do cliente, com confirmação da identidade e do papel pretendido. Conferir o evento administrativo e a visibilidade correta após a reconciliação.
- Verificar que logs, resposta da API e build não contêm senha, token, chave privada ou link de convite. O `service_role`/secret só é acessível no servidor.

## 5. Reversão e limites

Se a ativação falhar, retirar o acesso de UI/API por deploy anterior ou flag de tráfego, preservando os dados criados. Suspender vínculos comprometidos; não apagar usuário com autoria histórica. Migrações aditivas não devem ser revertidas por `DROP SCHEMA` em produção. O formulário legado em `/` **continua ativo** até o corte posterior do pedido e deve ser tratado separadamente; o credenciamento novo sozinho não o torna seguro para produção.
