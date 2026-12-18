# Acesso direto da equipe e troca da própria senha

**Estado:** em validação
**Responsável pela decisão de negócio:** responsável pela plataforma Enpulse
**Dependências:** acesso direto do cliente (15) e credenciamento administrativo (06)

## Objetivo e atores

Um integrante Enpulse ativo entra com e-mail e senha e abre o portal interno. Um usuário de cliente entra da mesma forma e abre somente o portal de cliente. O administrador gerencia ambos os grupos; cada pessoa pode trocar a própria senha.

## Cenários de aceite

1. Dado o primeiro administrador ativo e uma sessão Auth por senha, quando ele entra, então abre `/operacao` sem código compartilhado nem TOTP.
2. Dado um integrante ativo limitado à Base Paulínia, quando entra, então vê somente as bases autorizadas e não administra usuários sem o papel de administrador.
3. Dado um usuário de cliente ativo, quando entra, então abre `/cliente`, pode enviar pedido conforme janela publicada e não lê pedidos de outra distribuidora.
4. Dado uma senha atual correta, quando o usuário a troca, então a senha anterior deixa de autenticar e a nova autentica.
5. Dado uma conta suspensa, vínculo simultâneo interno/cliente, sessão revogada ou login que não seja por senha, quando tenta acessar os dados, então o banco e a aplicação negam acesso.
6. Dado um visitante, quando tenta cadastrar contas ou enviar pedidos por API, então recebe 401 ou 403 sem criar dados.

## Invariantes

- Nenhum CNPJ, domínio de e-mail ou metadado editável concede papel.
- A senha fica no Supabase Auth como hash; não aparece em tabela de negócio, migração, log ou Git.
- O código antigo fica desativado e sem permissão de execução para usuários autenticados.
- Uma identidade interna ativa nunca usa o ramo de autorização de cliente.
- Reset administrativo revoga sessões anteriores; a nova sessão por senha é necessária.

## Contratos

- Supabase Auth é o único verificador de e-mail e senha. O usuário só nasce por ação administrativa com e-mail marcado como confirmado, sem envio de mensagem.
- `usuarios_enpulse`, `acessos_base`, `usuarios_cliente` e `clientes_bases` definem papel e escopo.
- `acesso_interno_liberado()` verifica vínculo ativo, ausência de vínculo de cliente, sessão Auth vigente e método password. `admin_autorizado()` e `papel_na_base()` dependem dele.
- A troca de senha pede senha atual, nova senha e confirmação; reautentica no Auth e encerra a sessão após salvar.
- O código inicial de acesso é desativado por migração incremental. O valor da senha inicial do primeiro administrador é configurado no Auth fora do repositório.

## Dados e autorização

Migração `acesso_direto_senha` remove o predicado de código e MFA dos papéis e RLS, preservando políticas por cliente/base. Anônimo não lê dados; cliente A não lê B nem administração; operador não gerencia contas; administrador ativo com sessão por senha gerencia contas.

## Experiência

O login único informa que o portal será escolhido pelo acesso individual. A navegação autenticada mostra “Minha conta”. Erros de senha não revelam se um e-mail existe; mensagens de troca não exibem credenciais. Formulários funcionam com teclado e rótulos explícitos.

## Observabilidade e reversão

Falhas Auth aparecem como erro genérico para o usuário; resultados de testes não registram senhas. Em reversão, o código anterior precisa de uma migração restauradora e versão de aplicação correspondente; a migração de acesso direto não elimina pedidos ou vínculos.

## Evidências

- PGlite: admin sem código/MFA entra com sessão por senha; cliente e sessão revogada não ganham papel interno.
- `pnpm build` e CI do commit `6b9ff5f` passaram.
- Supabase remoto: código desativado, zero políticas de código, RPC antigo revogado.
- Supabase Auth: mínimo reduzido de 12 para oito caracteres, sem exigência de classes de caracteres, conforme decisão do responsável.
- Primeiro administrador: senha inicial atualizada no Supabase Auth e login por senha validado; `acesso_interno_liberado()` retornou verdadeiro na sessão Auth e ela foi encerrada após o teste.
- Produção: administrador abriu `/operacao` e `/operacao/administracao` sem código e sem TOTP; a tela exibiu um administrador ativo e zero clientes.
- Pendente: teste completo de cadastro → pedido → fila com um cliente real ou teste identificado. Nenhum pedido sintético foi gravado em produção.

## Decisões pendentes

- O responsável decidiu usar somente o comprimento mínimo de oito caracteres nesta fase. A senha inicial solicitada não será persistida no repositório.
