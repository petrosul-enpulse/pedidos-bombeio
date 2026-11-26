# 05 — Acesso individual por senha

**Estado:** implementação local; integração com Auth e vínculos reais ainda depende do projeto Supabase de destino.

**Origem:** decisão posterior às reuniões, aprovada no [plano de produção](../../plataforma/PLANO_PRODUCAO_2026-11-26.md). Substitui a premissa de OTP na [especificação inicial](01-identidade-e-acesso.md).

**Atores:** solicitante do cliente, integrante Enpulse e administrador.

## Resultado

Pessoa previamente convidada entra com e-mail e senha. O vínculo ativo no banco determina o portal; o domínio do e-mail e o parâmetro de URL não concedem acesso. Administrador completa MFA TOTP antes de usar ações administrativas. Um convite ou link de recuperação permite definir uma senha própria sem que a Enpulse a conheça.

## Cenários observáveis

1. Dado cliente A ativo com senha válida, ao entrar, abre `/cliente`; não vê pedidos de B nem consegue usar a rota interna.
2. Dado integrante Enpulse ativo, ao entrar, abre `/operacao` mesmo se chegar à página por `/acesso?destino=cliente`.
3. Dado administrador ativo, o login inicial o leva a `/acesso/mfa`. Sem fator verificado, cadastra TOTP e confirma o código; em sessões futuras confirma o fator existente. Apenas `aal2` libera administração.
4. Dado e-mail sem vínculo, vínculo revogado, cliente inativo ou vínculo simultâneo cliente/interno, nenhum portal é aberto. O login sem vínculo encerra a sessão e orienta contato com a Enpulse.
5. Dado senha errada, a mensagem não confirma se a conta existe. O fluxo de recuperação também responde genericamente, independentemente do cadastro.
6. Dado link de convite ou reset válido, a sessão é estabelecida em cookie, a pessoa escolhe senha nova e entra novamente. Link expirado ou já usado oferece recuperação, sem expor token.
7. Dado administrador em `aal1`, uma chamada direta à API de gestão recebe `403`; esconder a navegação não conta como proteção.

## Contratos e invariantes

- Supabase Auth é responsável pela senha, confirmação de e-mail, recuperação, sessão e MFA. A aplicação nunca armazena ou registra senha/token. Cadastro público não é utilizado.
- `resolveIdentity` consulta `usuarios_enpulse`, `usuarios_cliente` e clientes ativos com a sessão da pessoa. Erro de consulta falha fechado. Conflito de vínculo entre os dois portais não escolhe um deles automaticamente.
- Convite administrativo usa `redirectTo=/acesso/ativar`; a rota troca código PKCE ou token hash de convite/recuperação por sessão e redireciona à definição de senha. Não aceita destino externo fornecido por query.
- Após definir senha e após login normal, o cliente chama `registrar_aceite_convite()` com a sessão do usuário. Erro no registro após salvar senha não desfaz a troca: a tela orienta novo login, que tenta novamente.
- Reset envia mensagem genérica. A configuração de redirect URLs, SMTP, políticas de senha, limites e bloqueios precisa ser verificada no Supabase antes do uso real.
- `middleware.ts` mantém cookies SSR e impede cache compartilhado. Uma sessão autenticada sem vínculo não autoriza consulta nem mutação.

## Estados visuais

Login: carregando, credencial inválida, vínculo inexistente/conflitante e falha de consulta. Recuperação: entrada, solicitação processada e link expirado. Definição: conferindo sessão, formulário, divergência de senha e erro. MFA: carregando, configurar QR/segredo, verificar fator existente e falha.

## Verificação local e pendências

- `pnpm exec tsc --noEmit` passou após a implementação da interface e do roteamento.
- Falta teste de ponta a ponta com Auth real e perfis cliente A/B, integrante e administrador; a conexão remota Supabase não pôde ser lida nesta sessão.
- A pessoa vinculada a **mais de um cliente** escolhe explicitamente a distribuidora antes de consultar histórico ou abrir um pedido. Cadastro e revogação administrativa são cobertos pela [especificação 06](06-credenciamento-administrativo.md).
- O endereço do administrador inicial, SMTP e política de credenciais do ambiente de destino devem ser confirmados sem registrar a senha fornecida em conversa.
