# 06 — Credenciamento administrativo de integrantes e distribuidoras

**Estado:** implementação local, validação remota pendente.

**Responsável pela decisão de negócio:** gestão/TI Enpulse.

**Dependências:** [plano de produção](../../plataforma/PLANO_PRODUCAO_2026-11-26.md), [acesso por senha](05-acesso-por-senha.md), projeto Supabase de destino identificado e SMTP de convites.

## Objetivo e atores

Um administrador individual Enpulse cadastra distribuidoras e concede, altera ou revoga acessos de integrantes e usuários do cliente sem editar SQL em cada operação. O integrante e o solicitante recebem convite pessoal, definem a própria senha e chegam apenas ao portal autorizado. O primeiro administrador é bootstrap controlado, nunca uma senha padrão embutida no sistema.

## Cenários de aceite

1. Dado um administrador ativo com sessão `aal2`, quando cadastra distribuidora com CNPJ válido e base autorizada, então a empresa aparece na administração e a criação fica auditada.
2. Dado um CNPJ já cadastrado, quando o mesmo pedido é repetido, então não surge outra empresa; dados conflitantes exigem revisão.
3. Dado convite para integrante novo, quando a pessoa define senha e entra, então chega ao portal Enpulse com papel e bases atribuídos; domínio de e-mail sem vínculo não concede acesso.
4. Dado convite para solicitante novo, quando aceita e entra, então vê apenas sua distribuidora. O administrador pode vincular explicitamente uma conta já verificada a uma segunda distribuidora.
5. Dado um cliente ou integrante sem privilégio, quando chama API ou RPC administrativa diretamente, então recebe acesso negado e nenhum cadastro/evento muda. Admin em `aal1` também é negado.
6. Dado o último administrador ativo, quando tenta suspender-se ou ser rebaixado, então a transação é recusada. Um segundo administrador pode ser criado antes dessa mudança.
7. Dado integrante/solicitante suspenso com sessão ainda aberta, quando acessa pedido ou ação, então o vínculo atualizado o bloqueia imediatamente.
8. Dado usuário de cliente com papel `leitura`, quando tenta enviar ou reenviar pedido por API/RPC, então a transação falha sem criar protocolo.
9. Dado falha após envio de convite e antes do vínculo, a conta não recebe autorização por estar sem vínculo; o administrador repete o convite se o endereço ainda não foi confirmado ou usa a opção explícita de vincular conta existente verificada depois da confirmação, sem exibir segredo.
10. Dado e-mail já confirmado no Auth, quando o administrador tenta convidá-lo como pessoa nova, então recebe conflito e deve escolher explicitamente o fluxo de vinculação existente, sem associação silenciosa.
11. Dado administrador ativo em `aal2`, quando abre a administração, então vê os últimos 50 eventos administrativos em ordem decrescente, com tipo legível, ator, pessoa/cliente afetado quando houver e horário; `antes`/`depois` e segredos nunca são devolvidos pela API. Outro perfil não lê essa trilha por URL direta nem por consulta ao banco.

## Invariantes

- Senha, token e link de convite nunca são persistidos em `enpulse_bombeio`, log ou Git. Auth é dono da credencial; domínio é dono do vínculo e papel.
- `auth.uid()` identifica o ator. O papel interno vem de `usuarios_enpulse` ativo; o cliente vem de `usuarios_cliente` ativo mais `clientes` ativo e base autorizada. `@enpulse.com`, CNPJ digitado ou metadados editáveis não concedem papel.
- Uma pessoa não mantém vínculo interno e cliente ativos ao mesmo tempo na primeira versão. Vários vínculos de cliente são permitidos com escolha explícita de contexto.
- Suspender não apaga histórico de pedidos, eventos e exportações. O registro da pessoa permanece para auditoria.
- Mudança administrativa é atômica no banco, com antes/depois, ator e horário. Invites do Auth são operação externa: falha entre Auth e banco recebe compensação segura e nunca concede acesso por acidente.

## Contratos

`GET /api/v1/admin/overview` devolve integrantes, clientes, usuários, bases e até 50 eventos administrativos recentes somente ao administrador em `aal2`. Os eventos incluem apenas id, tipo, horário, rótulo de ator/alvo/cliente; a consulta não seleciona as colunas JSON `antes` e `depois`. `POST/PATCH /api/v1/admin/integrantes` convida/atualiza papel, bases e estado. `POST/PATCH /api/v1/admin/clientes` cadastra/atualiza empresa, bases e estado. `POST/PATCH /api/v1/admin/clientes/{id}/usuarios` convida, vincula conta já verificada com confirmação explícita, muda papel ou suspende. Entradas têm e-mail normalizado, UUID/base válidos e CNPJ validado no servidor; o banco valida novamente. Respostas não devolvem token, senha nem link de convite.

Erros: `401` sem sessão, `403` sem admin/MFA/origem, `404` alvo não visível, `409` duplicidade ou estado conflitante, `422` entrada inválida, `503` indisponibilidade de Auth/DB/SMTP. `POST` de convite a e-mail existente não cria novo usuário. A operação de banco usa RPC `security definer` com `search_path` fixo, checagem de `aal2` e papel; Auth Admin com chave privada fica apenas no servidor após essa checagem.

## Dados e autorização

Migração incremental `20261126000001_credenciamento.sql`: e-mail normalizado e papel do cliente nos vínculos, status de convites, eventos administrativos, políticas RLS de leitura para admin e RPCs de cadastro/alteração. O bootstrap inicial é manual e auditado por runbook porque ainda não existe administrador que possa chamar as RPCs.

| Perfil | Ver cadastro completo | Alterar cadastro | Ver próprio vínculo | Enviar pedido |
| --- | --- | --- | --- | --- |
| Anônimo | Não | Não | Não | Não |
| Cliente A/B | Não | Não | Sim, próprio | Só `solicitante`, própria empresa/base |
| Enpulse leitura/operador/gestor | Não | Não | Sim, próprio | Não |
| Admin `aal1` | Não via admin | Não | Sim, próprio | Não |
| Admin `aal2` | Sim | Sim | Sim | Conforme contrato operacional |

## Experiência

`/operacao/administracao` mostra indicadores de acessos, convites internos, papéis/bases, empresas, usuários de cada empresa, status e uma lista legível dos eventos recentes. Operações sensíveis têm texto de consequência e confirmação; erro preserva contexto sem simular sucesso. Estado de carregamento e vazio diferem. Navegação, formulário, histórico e aviso funcionam por teclado e leitor de tela, em desktop e celular. A pessoa convidada usa `/acesso/ativar` e `/acesso/definir-senha`; administradores configuram TOTP em `/acesso/mfa`.

## Observabilidade e reversão

Eventos administrativos registram concessão, alteração e suspensão. Falhas de convite/DB são monitoradas por categoria e identificador de requisição, sem endereço completo em logs de erro. Reversão de UI/API deixa vínculos intactos; revogação de acesso é operação de domínio. Migração aditiva não é apagada em produção sem plano de dados. O endpoint legado anônimo continua fora desta fatia e será desligado no corte aprovado.

## Evidências

- Migrações e políticas: `pnpm test` com PGlite e perfis anônimo, clientes A/B, gestor e admin com/sem MFA.
- Código: `pnpm exec tsc --noEmit` e `pnpm run build`.
- Pendente: teste de convite/reset com SMTP e Auth reais, JWT `aal2`, isolamento entre clientes e revisão visual em homologação. Nenhum teste local de PGlite substitui essas evidências.

## Decisões pendentes

- Endereço e responsável individual pelo primeiro administrador; o e-mail indicado na conversa é apenas teste e a senha enviada no chat não pode ser usada. Dono: TI/direção Enpulse, antes do bootstrap.
- Política de e-mail corporativo para integrantes e exceções autorizadas. Dono: TI Enpulse, antes do piloto.
- Provedor SMTP, URL pública e redirect allow list de convite/recuperação. Dono: TI Enpulse, antes de convidar clientes reais.
- Método de reenvio de convite expirado e suporte para e-mail informado incorretamente. Dono: TI/operação, antes do go-live amplo.
