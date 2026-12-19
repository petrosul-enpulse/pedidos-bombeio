# Gestão simples dos usuários do cliente

**Estado:** implementado; validação final em andamento

## Objetivo

O administrador Enpulse encontra e gerencia pessoas de uma distribuidora em tabela simples. Toda pessoa vinculada é solicitante. A senha atual nunca é recuperada; uma nova senha pode ser gerada ou definida e exibida uma vez após a criação ou troca.

## Cenários de aceite

1. Administrador consulta e busca pessoas por e-mail, vê situação e suspende ou reativa sem escolher papel.
2. Administrador cria pessoa com senha gerada ou informada; o vínculo é solicitante e a senha nova aparece em painel temporário para cópia.
3. Administrador troca senha de pessoa ativa; a tentativa é auditada antes do Auth, a senha é alterada no Auth e o resultado é auditado. Se a auditoria final falhar, a resposta informa que a senha mudou e sinaliza a pendência.
4. Usuário com vínculo de leitura é convertido para solicitante por migração. Novos vínculos de leitura são rejeitados pelo banco.
5. Solicitante de uma distribuidora não vê pedidos nem dados de outra sem vínculo. Integrante sem papel de administrador não gerencia contas.

## Contratos e invariantes

- `POST /api/v1/admin/clientes/:id/usuarios` recebe e-mail, senha opcional e modo avançado opcional; nenhum papel é aceito. Cria sempre solicitante.
- `PATCH /api/v1/admin/clientes/:id/usuarios/:userId` aceita estado ativo e não aceita papel; mantém solicitante.
- `POST /api/v1/admin/clientes/:id/usuarios/:userId/reemitir` recebe senha opcional; valida vínculo, conta ativa, origem e administrador. A resposta contém nova senha apenas se Auth confirmar a alteração, com `no-store`.
- Um usuário vinculado a várias distribuidoras tem uma senha de Auth compartilhada. A troca não modifica vínculos.
- Nenhuma senha em texto é gravada no schema, eventos ou logs. O banco registra tentativa e resultado, sem valor de senha.

## Dados, segurança e reversão

`20261219203645_client_users_simplified` converte leitura para solicitante, cria restrição de papel único e registra origem de migração. `20261219204012_client_password_attempt` registra tentativa antes da chamada ao Auth. Reversão de interface mantém os dados já convertidos; reabrir leitura exigiria migração explícita. Senhas trocadas não são revertidas.

## Evidências

- Pré-migração remota: 6 solicitantes, 0 vínculos de leitura. Pós-migração: 6 solicitantes; evento de conversão registra 0 alterações.
- PGlite: conversão de leitura, restrição contra novo papel leitura, autorização da tentativa de troca, ciclo diário e envio passaram.
- TypeScript e build de produção passaram localmente. Publicação e revisão visual ainda pendentes.
