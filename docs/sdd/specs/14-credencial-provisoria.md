# 14 — Credencial provisória do cliente

> **Histórico:** este fluxo foi suspenso pela decisão de acesso direto, sem e-mail, descrita na [spec 15](15-acesso-direto.md). A migração `20261217000004_acesso_direto.sql` substitui o gate de acesso; as tabelas anteriores permanecem para auditoria.

**Estado:** implementação local; validação com Auth, e-mail e Data API reais pendente.

**Atores:** administrador Enpulse com sessão individual, código interno validado e TOTP; titular do cliente; trabalhador de vencimento.

## Objetivo

O administrador cria a conta do cliente, envia a verificação de e-mail e recebe uma senha aleatória exibida uma única vez. O titular recebe a senha por canal separado, confirma o e-mail, entra e troca a senha antes de consultar ou enviar pedidos. Conta incompleta ou vencida não acessa dados de negócio por UI, API ou Data API.

## Cenários de aceite

1. Um administrador autorizado cadastra a empresa e cria um usuário com e-mail individual. O servidor gera senha provisória de 240 bits e pede ao Auth o link de confirmação; o banco registra vínculo, estado e expiração. A senha só aparece após vínculo e envio confirmados.
2. Antes da troca, o titular lê apenas o próprio vínculo mínimo e estado de credencial; catálogo, cliente, pedido, programação, relatório e RPC de envio ficam bloqueados por RLS e autorização de banco.
3. O titular confirma o e-mail pelo link, entra com a senha entregue separadamente e informa essa senha na troca. O servidor verifica a prova SHA-256 protegida e a senha atual no Auth, troca via Auth Admin, conclui o marcador no banco e encerra a sessão. Uma nova sessão posterior à troca libera o portal.
4. Uma pessoa com somente o link de e-mail consegue criar sessão Auth, mas não consegue concluir a troca sem a senha provisória; mesmo que altere a senha pelo Auth diretamente, a prova não confere. Sessões Auth criadas antes da troca continuam sem acesso ao domínio.
5. Se o envio falhar, o servidor substitui a senha por outra não entregue, registra falha e bloqueia o vínculo. O administrador reemite explicitamente; uma reserva impede duas reemissões simultâneas.
6. Se Auth criar a identidade e o vínculo falhar, ela permanece sem acesso. A opção de recuperar cadastro órfão exige que não haja vínculo interno ou de cliente. Vincular conta existente só é permitido quando já representa outro cliente ativo.
7. Se a preparação ficar interrompida, após cinco minutos a administração pode reconciliar e invalidar a senha Auth antiga antes de reemitir. O trabalhador faz a mesma recuperação quando configurado.
8. Após 24 horas sem troca, o banco nega o acesso imediatamente. O trabalhador invalida a senha Auth e registra a conclusão; falhas de invalidação são repetidas sem liberar a conta.
9. Um cliente já com senha própria pode ser vinculado explicitamente a segunda empresa sem nova senha provisória. Suspensão de uma empresa ou pessoa não apaga histórico.

## Contratos

- `POST /api/v1/admin/clientes/{id}/usuarios`: cria conta nova com `generateLink(signup)` ou recupera órfã explicitamente, sempre após verificar admin, código interno e `aal2`. Retorna `senhaTemporaria` somente em resposta sem cache após entrega do e-mail e estado `pendente` no banco. `vincularExistente` não gera senha e exige vínculo ativo anterior.
- `POST /api/v1/admin/clientes/{id}/usuarios/{userId}/reemitir`: recupera estados `falha`, `vencida` ou `preparando` abandonado; invalida a credencial Auth anterior, faz reserva, envia e exibe nova senha uma vez.
- `GET /acesso/ativar?token_hash=…&type=signup|magiclink&fluxo=cliente`: abre uma tela de confirmação sem consumir o token. Somente o botão envia `POST /acesso/ativar`, que verifica o e-mail no Auth, encerra a sessão do link e encaminha ao login. Filtros de e-mail que pré-carregam GET não gastam o link. Token não é registrado nem retornado à administração.
- `POST /api/v1/acesso/trocar-senha`: exige sessão válida, senha provisória atual e nova senha distinta. Prova e Auth são conferidos antes da mudança; conclusão do banco apaga a prova. Se a resposta do banco se perder após o commit, o servidor confere o estado; se não concluiu, bloqueia a conta e invalida a senha Auth para reemissão. A senha provisória nunca é restaurada após uma conclusão ambígua.
- `POST /api/internal/credenciais`: protegido por `CREDENTIAL_WORKER_TOKEN` de pelo menos 32 caracteres; invalida senhas vencidas no Auth e confirma no banco, retornando HTTP de falha se algum item não for concluído.

## Dados e invariantes

- `auth.users` guarda a senha; `enpulse_bombeio.credenciais_cliente` guarda estado, prazo, autoria, reserva e SHA-256 **apenas da senha temporária aleatória**. Essa prova não é concedida a `authenticated` e é apagada na conclusão, falha ou vencimento. A senha definitiva jamais é guardada no domínio.
- O link e a senha são enviados por canais separados. Nenhum deles é escrito em logs, eventos ou migrações.
- `cliente_autorizado()` falha enquanto o marcador não estiver concluído. Políticas restritivas cobrem consultas diretas a todas as tabelas de negócio. O marcador concluído ainda exige `session_id` existente em `auth.sessions` criado depois de `trocada_em` **e** método `password` no `amr` do JWT. Um magic link emitido depois da troca não substitui o login por senha.
- O banco é fonte da autorização e do prazo; o trabalhador apenas invalida a senha Auth. A ausência ou atraso do trabalhador não abre pedidos.
- Auth e banco não compartilham transação. Reservas, estados `preparando/falha/vencida` e reemissão explícita permitem reconciliar a falha sem aceitar uma senha não entregue.

## Evidências exigidas antes do piloto

- PGlite: cliente provisório não lê catálogo/pedidos nem chama RPC de pedido; prova errada e chamada direta da conclusão são negadas; sessão anterior à troca permanece sem acesso; nova sessão obtém acesso; vencimento apaga prova.
- Homologação Supabase real: `generateLink(signup)` com cadastro público fechado, link `token_hash`, confirmação, e-mail transacional, `auth.sessions` e Data API com JWTs reais. Testar falha/reemissão e dois administradores simultâneos.
- Produção: `CREDENTIAL_WORKER_TOKEN` configurado e agendador ativo, remetente habilitado, contas piloto A/B, código interno e MFA, smoke positivo e negativo antes de convidar clientes reais.
