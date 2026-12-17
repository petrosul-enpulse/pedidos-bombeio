# Ativação do credenciamento em homologação e produção

> **Documento histórico, superado em 17/12/2026.** A ativação atual usa e-mail e senha criados pela Central, sem envio de mensagem ou link. Siga [acesso direto em produção](ACESSO_DIRETO_PRODUCAO.md); não execute o credenciamento por convite descrito abaixo.

**Estado:** atualizado em 17/12/2026 para o fluxo de credencial provisória; ainda não executado remotamente.

**Escopo:** primeiro administrador, código da Central, equipe interna e credencial provisória do cliente, conforme o [plano de ativação](PLANO_SUPABASE_PRODUCAO_2026-12-17.md). Pedidos e operação exigem os gates completos antes do corte público.

## 1. Pré-condições e responsáveis

1. Usar o projeto Supabase `pedidos-bombeio` (`ggnninmbkhswqhxdtkow`) da organização Petrosul Enpulse. A conexão oficial confirmou zero migrações, zero usuários e nenhuma tabela de negócio na auditoria inicial. Registrar executor e data em registro privado de implantação, sem chaves no Git/chat.
2. Validar as migrações com o harness PGlite e aplicar apenas as versões ausentes ao projeto confirmado com a CLI autenticada. Não editar nem reaplicar migrations já registradas. Conferir novamente o estado remoto no momento do corte.
3. Habilitar `enpulse_bombeio` na Data API somente depois de conferir grants/RLS e testes negativos com JWTs reais. A migration de credenciamento exige as seis migrations anteriores. Ver [schemas personalizados](https://supabase.com/docs/guides/api/using-custom-schemas) e [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).
4. Confirmar no projeto Supabase Auth: provedor e-mail/senha, confirmação de e-mail, cadastro público fechado, TOTP habilitado para administradores, URL pública do site, limites de envio/tentativa e SMTP próprio. Configurar também o provedor transacional da aplicação para o link de verificação do cliente e a outbox, com `RESEND_API_KEY` e `ENPULSE_EMAIL_FROM`. O SMTP padrão serve apenas para teste e pode recusar endereços fora da equipe do projeto. Ver [convites](https://supabase.com/docs/guides/auth/users), [SMTP](https://supabase.com/docs/guides/auth/auth-smtp) e [MFA](https://supabase.com/docs/guides/auth/auth-mfa).
5. Conferir no Vercel por ambiente, sem copiar valores para o repositório: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_PLATFORM_SERVICE_ROLE_KEY` (servidor apenas) e `PLATFORM_PUBLIC_URL`. Preview/homologação não podem apontar para o projeto de produção. A conexão ao Supabase não surge automaticamente só por vincular GitHub à Vercel.

## 2. Links de convite e recuperação

Autorizar `https://<dominio-da-plataforma>/acesso/ativar` na lista de Redirect URLs do Supabase; repetir para a URL de homologação no projeto de homologação. Configurar Site URL para a origem HTTPS desse mesmo ambiente. O `redirectTo` enviado pela API precisa estar na allow list; se não estiver, Supabase pode redirecionar para o Site URL sem sinalizar erro.

Em ambiente SSR, os templates de **Invite user** (equipe interna) e **Reset password** devem enviar `token_hash` à rota da aplicação, conforme a [documentação de templates](https://supabase.com/docs/guides/auth/auth-email-templates):

```text
Convite:      {{ .SiteURL }}/acesso/ativar?token_hash={{ .TokenHash }}&type=invite
Recuperação:  {{ .SiteURL }}/acesso/ativar?token_hash={{ .TokenHash }}&type=recovery
```

O Site URL deve ser a origem, sem barra final no template. Personalizar assunto e corpo sem incluir dados sensíveis. Testar o link real em homologação: abrir, estabelecer sessão, definir senha e acessar o portal. Um link vencido deve levar à mensagem de recuperação. Se o provedor de e-mail reescrever links, desabilitar rastreamento nos e-mails Auth e repetir o teste.

O cadastro **novo de cliente** usa `generateLink(signup)` no servidor e envia pela aplicação um link com `token_hash` a `/acesso/ativar?type=signup&fluxo=cliente`. A senha provisória aleatória é exibida uma vez ao administrador após o envio e entregue à pessoa por outro canal. O cliente confirma o e-mail, entra com senha provisória e troca a senha antes de consultar pedidos. Um comprovante SHA-256 de uso único, inacessível por SELECT ao cliente, exige essa senha provisória mesmo se o link criar uma sessão Auth; o comprovante é apagado na troca, falha ou expiração. Ensaie essa sequência em homologação com cadastro público fechado; não presuma que um link de convite interno prova o fluxo do cliente. Reemissões usam o caminho administrativo próprio, sem repetir cegamente um `signup` para o mesmo e-mail.

## 3. Bootstrap do primeiro administrador

`email@enpulse.com` foi informado como exemplo e não deve ser cadastrado. O endereço inicial indicado para o administrador foi `lucas.reis@g4educacao.com`; o convite deve ir a essa pessoa, com senha exclusiva criada por ela. A senha informada no chat não entra neste procedimento. Se foi usada em qualquer sistema, substituí-la.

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

3. Verifique que há **um** vínculo admin e **um** evento `bootstrap_administrador`; registre o executor, data, projeto e evidência em local privado de mudanças. A migração do código interno grava o hash bcrypt do valor inicial `123456`. O convidado abre o link, define senha exclusiva, entra, confirma esse código e configura TOTP em `/acesso/mfa`. Teste `/operacao/administracao` com `aal2` e recusa sem o código ou com `aal1`. Depois do piloto, gire o código com [configurar-codigo-interno.ps1](../../scripts/configurar-codigo-interno.ps1).
4. Pelo módulo, convide **um segundo administrador individual**, conclua senha/MFA e teste ambos. O banco impede suspender/rebaixar o último administrador ativo. Depois, cadastre integrantes e distribuidoras piloto.

Não inserir usuário no Auth diretamente por SQL. Não guardar senha inicial no SQL Editor ou em variáveis de ambiente. Se o convite do primeiro admin falhar, corrija Auth/SMTP antes de repetir; não crie um segundo UUID sem reconciliar o primeiro.

## 4. Verificações do piloto

- Entrar como dois clientes de CNPJs distintos; cada um consulta somente seu cliente por UI e API. Tentar consultar o ID do outro deve falhar por RLS.
- Convidar solicitante e usuário `leitura`; `leitura` não envia nem reenvia por API/RPC. Suspender a pessoa com sessão aberta e comprovar bloqueio imediato.
- Convidar integrante `operador` e `gestor` com base específica; nenhum deles vê ou altera administração. Conta com e-mail do domínio interno mas sem vínculo não ganha acesso.
- Tentar suspender o último admin; banco recusa. Alterar base/papel do segundo admin e conferir evento antes/depois.
- Testar CNPJ inválido/duplicado, e-mail já existente, convite vencido, recuperação e falha SMTP. Vincular conta existente a uma segunda distribuidora só após confirmação explícita da identidade.
- Simular falha entre criação Auth, vínculo e envio do e-mail: a pessoa fica sem acesso; reemitir pelo fluxo administrativo do cliente com nova senha provisória e link, sem reutilizar a senha descartada. Conta existente verificada pode ser vinculada a outro cliente somente após conferir identidade e papel. Conferir eventos administrativos e a visibilidade correta após a reconciliação.
- Com e-mail de verificação em mãos, mas sem a senha provisória, tentar acessar pedidos ou concluir a troca por API deve falhar. Repetir com a senha atual válida e conferir que o marcador de troca só sai após Auth e banco confirmarem a operação. Vencer uma credencial em homologação e verificar bloqueio imediato no banco, seguido da invalidação no Auth pelo trabalhador.
- Verificar que logs, resposta da API e build não contêm senha, token, chave privada ou link de convite. O `service_role`/secret só é acessível no servidor.

## 5. Reversão e limites

Se a ativação falhar, retirar o acesso de UI/API por deploy anterior ou flag de tráfego, preservando os dados criados. Suspender vínculos comprometidos; não apagar usuário com autoria histórica. Migrações aditivas não devem ser revertidas por `DROP SCHEMA` em produção. O formulário anônimo já saiu do código atual; verifique se uma implantação anterior ainda recebe pedidos e faça a reconciliação prevista em [CORTE_LEGADO.md](CORTE_LEGADO.md) antes de considerar o corte concluído.
