# 13 — Código de acesso da Central de Operações

**Estado:** implementação local; validação com JWT real e bootstrap privado pendentes do projeto Supabase Enpulse.

**Atores:** integrante Enpulse ativo, administrador, usuário do cliente.
**Dependências:** Auth individual, vínculos `usuarios_enpulse`, schema exposto apenas após teste de RLS.

## Resultado

Depois de e-mail e senha individuais, cada sessão Auth de integrante Enpulse valida um código operacional de seis dígitos antes de acessar a Central. Administradores concluem TOTP depois do código. O valor inicial `123456` é definido na migração para o piloto; o banco guarda apenas hash bcrypt e versão. O código pode ser girado pelo script privado, sem nova migração. Ele não concede papel nem substitui a conta pessoal.

## Cenários de aceite

1. Integrante ativo com sessão nova entra por `/acesso/codigo-interno`; antes da validação, página, API, Data API e RPC de pedidos não retornam dados internos.
2. Código correto libera somente o `session_id` do JWT da pessoa. Renovar o JWT da mesma sessão mantém acesso; outra sessão pede o código.
3. Após cinco códigos errados pelo mesmo usuário, tentativas corretas também falham durante 15 minutos, inclusive em outra sessão Auth. A auditoria guarda resultado, usuário, sessão e hora, nunca o código.
4. Logout revoga a verificação dessa sessão. Suspensão do vínculo, expiração de 12 horas ou rotação da versão revogam o acesso na consulta seguinte.
5. Cliente não pode validar o código nem receber papel interno. Seu acesso permanece determinado por vínculo e senha própria.
6. Admin com código validado e `aal1` ainda não administra; com `aal2` pode executar sua função, conforme bases e papel.

## Contratos e permissão

- `configurar_codigo_interno(text)` é invocável somente pelo papel `service_role` ou operador do banco. O valor não aparece em migração, bundle, log ou tabela de evento.
- `verificar_codigo_interno(text)` recebe apenas o código; deriva usuário e `session_id` do JWT validado. Retorna `verified`, `invalid`, `locked`, `forbidden` ou `unavailable`.
- `codigo_interno_verificado()` retorna booleano por sessão. `admin_autorizado` e `papel_na_base` dependem dela. A própria linha ativa de `usuarios_enpulse` continua legível para `resolveIdentity` orientar a entrada.
- Políticas restritivas de leitura cobrem todas as tabelas de negócio quando existe vínculo interno ativo, inclusive identidade com vínculo conflitante de cliente. A exportação legada exige o código antes de criar registro de auditoria, mesmo quando a base do filtro é nula.
- A rota POST de verificação exige sessão e mesma origem, não armazena código e não usa cache.

## Reversão e evidência

Reverter o código aplicativo anterior não desfaz tabelas nem eventos. Em falha de ativação, suspender entrada de novos clientes, corrigir o ambiente e preservar pedidos já criados. Testar SQL com perfis anônimo, cliente, integrante sem código, integrante validado, administrador `aal1`/`aal2`, sessão alterada e vínculo suspenso; testar HTTP com JWT real antes de expor o schema em produção.
