# 15 — Acesso direto com e-mail e senha

**Estado:** implementação local; migração `20261217000004_acesso_direto.sql` pendente de aplicação no projeto de produção.

## Decisão de produto

Nesta etapa, a Central cria a conta com e-mail e senha. Não há convite, confirmação, recuperação ou aviso por e-mail. A senha é gerada pelo servidor, aparece uma vez ao administrador e deve ser entregue à pessoa fora da plataforma. O Supabase Auth guarda o hash da senha; nenhuma tabela de negócio grava a senha legível.

## Regras

1. O acesso interno exige vínculo ativo em `usuarios_enpulse`, código da Central por sessão e TOTP para administradores.
2. O acesso do cliente exige vínculo ativo em `usuarios_cliente`, cliente ativo e sessão do Supabase Auth criada por senha. A função `credencial_cliente_liberada()` deixa de consultar `credenciais_cliente`.
3. Uma identidade com vínculos internos e de cliente ativos não recebe nenhum dos portais.
4. Somente administrador interno pode criar contas e redefinir senhas. As operações confirmam o e-mail no Auth administrativamente, sem disparar mensagem.
5. A redefinição registra evento administrativo sem o valor da senha e revoga sessões antigas do usuário. Para integrante, também revoga a verificação anterior do código da Central.
6. Cadastro órfão deve ser conciliado explicitamente; nunca compartilhar o mesmo endereço entre duas identidades Auth.

## Verificação

- Login por senha de dois clientes distintos, cada um isolado por RLS e escopo cliente/base.
- Login por link ou sessão inexistente negado ao portal do cliente.
- Suspensão de usuário ou cliente bloqueia acesso com sessão aberta.
- Redefinição revoga sessões anteriores e exige nova entrada com a senha entregue.
- Cliente e integrante não conseguem executar RPCs administrativos; administrador sem código ou TOTP também não.

O fluxo de senha provisória e e-mail descrito na [spec 14](14-credencial-provisoria.md) fica suspenso nesta etapa.
