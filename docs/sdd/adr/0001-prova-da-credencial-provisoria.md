# ADR 0001 — Comprovar a senha provisória antes de liberar o cliente

**Data:** 17/12/2026
**Estado:** adotada na implementação local; validar com Supabase Auth real antes do piloto.

## Contexto

O administrador da Enpulse cria um acesso de cliente com uma senha provisória aleatória e entrega essa senha separadamente do link enviado ao e-mail. A verificação do link pode criar uma sessão Auth. Quem obtém apenas essa sessão consegue chamar a API pública do Auth para trocar a senha. Conferir somente a senha *atual* no Auth, portanto, não comprova que a pessoa recebeu a senha provisória da Enpulse.

## Decisão

A aplicação gera uma senha provisória com 240 bits de entropia. Além do hash de senha gerido pelo Supabase Auth, grava no schema `enpulse_bombeio` somente um comprovante SHA-256 dessa senha, em tabela sem leitura da coluna para `authenticated`. A rota de primeira troca exige a sessão da própria pessoa e a senha provisória, confere o comprovante por RPC restrita ao servidor, atualiza o Auth e conclui o estado no banco usando o mesmo comprovante. A conclusão apaga o comprovante. Falha de envio, vencimento e reemissão também o invalidam. Uma sessão anterior à troca não pode consultar dados de negócio; a pessoa precisa entrar novamente com a senha definitiva.

## Consequências

- O link de e-mail sozinho não libera pedidos, mesmo que abra uma sessão no Auth.
- O banco armazena temporariamente um verificador adicional de uma senha aleatória de uso único. Ele não contém a senha em claro nem o hash da senha definitiva.
- Auth e banco não compartilham transação; a troca permanece bloqueada se uma etapa falhar. A operação deve ser repetível e reconciliável pelo administrador.
- O teste local cobre grants/RLS e estados. O gate de homologação precisa exercer link real, sessão antiga, atualização direta no Auth, reemissão e expiração.
