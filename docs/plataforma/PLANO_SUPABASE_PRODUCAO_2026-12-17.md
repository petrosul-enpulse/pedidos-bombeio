# Plano de ativação da plataforma Enpulse com dados reais

**Data:** 17/12/2026

**Estado:** plano para implementação e implantação; nenhuma migração ou conta remota foi criada por este documento.

**Destino:** projeto `pedidos-bombeio` (`ggnninmbkhswqhxdtkow`) da organização Petrosul Enpulse; schema de negócio `enpulse_bombeio`.
**Resultado:** clientes autenticados enviam pedidos persistidos; integrantes Enpulse autenticados acompanham e decidem sobre os mesmos pedidos na Central de Operações.

## 1. Diagnóstico verificado

| Parte | Estado em 17/12/2026 | Consequência |
| --- | --- | --- |
| Vercel | `/` redireciona para `/demo`; `GET /api/v2/pedidos` responde `503` com “Plataforma ainda não configurada”. | O deploy atual não salva pedidos reais. |
| Demonstração | `/demo` usa `MockPlatformGateway` em memória. | Dados e ações fictícios desaparecem ao recarregar. |
| Banco local | Há 13 migrações versionadas em `supabase/migrations/`, com RLS e funções para o schema `enpulse_bombeio`. | Existe base técnica, mas testes locais não comprovam implantação remota. |
| Portais reais | `/acesso`, `/cliente`, `/operacao`, APIs e administração já contêm fluxos Supabase. | É preciso ativar, revisar e testar esses fluxos com identidades e dados reais. |
| Credenciamento | A administração já cadastra cliente e convida usuários por e-mail; o convidado define a própria senha. | O fluxo pedido de senha temporária entregue pela Enpulse requer uma mudança controlada. |
| Conexão Supabase | A conexão customizada desta sessão recusou leitura de URL, tabelas e migrações. | O project ref e o estado remoto continuam não verificados; não aplicar SQL por suposição. |

`supabase/schema.sql` descreve o MVP legado em `public`; **não** é a fonte para instalar a plataforma nova. A fonte de DDL são as 13 migrações em `supabase/migrations/`. O código e os runbooks atuais não contêm o código interno `123456`.

## 2. Arquitetura e fonte de verdade

```mermaid
flowchart LR
  C[Cliente autenticado] --> N[Next.js na Vercel]
  E[Integrante Enpulse autenticado] --> N
  N --> A[Supabase Auth: senha, sessão, recuperação, MFA]
  N --> D[Supabase Data API com JWT do usuário]
  D --> R[RLS e funções transacionais]
  R --> B[(enpulse_bombeio)]
  N --> P[Auth Admin no servidor: provisionamento]
  B --> O[Outbox de notificações]
  O --> M[Trabalhador de e-mail]
```

- `auth.users` guarda a identidade e o hash da senha definitiva; o schema de negócio guarda **vínculos, papéis, pedidos e auditoria**, nunca senhas em claro ou tokens. A credencial provisória exige um comprovante SHA-256 da senha aleatória, protegido por grants/RLS e apagado após uso, falha ou vencimento. Isso impede que apenas o link de e-mail libere o portal por troca direta de senha no Auth.
- `usuarios_enpulse` e `acessos_base` definem o papel interno e as bases autorizadas; `usuarios_cliente`, `clientes_bases` e `clientes_produtos` definem o escopo do cliente. Domínio de e-mail, CNPJ digitado e parâmetro de URL não concedem acesso.
- `programacoes`, `programacao_datas` e `regras_operacionais` definem a janela e as datas. `pedidos`, itens e eventos representam o registro único visto pelos dois portais. O volume solicitado permanece preservado quando a Enpulse decide outro volume.
- Escritas do negócio usam sessão do usuário e RPC com autorização no banco. `service_role` fica apenas no servidor para Auth Admin e trabalhador de notificações. Grants e RLS limitam acesso por papel e cliente. [Referência Supabase para grants e RLS](https://supabase.com/docs/guides/api/securing-your-api).

## 3. Acesso à Central de Operações

### 3.1 Identidade individual e administrador inicial

1. Criar o primeiro administrador com **e-mail individual real** no Supabase Auth, vincular seu UUID em `usuarios_enpulse` como `administrador` e registrar o evento de bootstrap. Não usar `email@enpulse.com` nem a senha de teste da conversa em produção. O procedimento atual em `CREDENCIAMENTO_PRODUCAO.md` já exige checagem de UUID/e-mail e impede repetir o bootstrap.
2. O administrador entra por e-mail e senha próprios. A aplicação resolve o vínculo no banco; sem vínculo ativo ou com vínculo conflitante, encerra a sessão e não abre portal.
3. Ações de administração exigem TOTP individual (`aal2`) além da sessão. O primeiro administrador cadastra um **segundo administrador individual** antes de convidar clientes; o último administrador ativo não pode ser suspenso.
4. Administradores cadastram integrantes com papel `leitura`, `operador`, `gestor` ou `administrador` e escopo por base. Suspensão bloqueia o acesso mesmo com sessão já aberta. [MFA do Supabase](https://supabase.com/docs/guides/auth/auth-mfa).

### 3.2 Código inicial `123456`

Para atender ao código solicitado, a Central terá **e-mail e senha individuais seguidos do código interno** na primeira entrada de cada sessão Auth. O valor inicial será `123456`, configurado no banco Supabase por um procedimento privado de bootstrap e armazenado **somente como hash**. O repositório conterá a lógica de leitura e validação, mas **não** o valor literal em código executável ou migração versionada: colocá-lo no Git ou no bundle o tornaria público. Ele não cria conta, papel ou vínculo e não substitui o TOTP administrativo.

- Nova migração aditiva cria `configuracao_acesso_interno` (hash, versão, estado, datas e autoria), `sessoes_codigo_interno` (usuário, `session_id` do JWT verificado, versão e validade) e eventos de tentativa sem o valor digitado. `anon` e `authenticated` não recebem escrita direta nessas tabelas; a RPC `security definer` com `search_path` fixo deriva usuário e sessão do JWT, nunca de campos enviados pelo navegador.
- Após `signInWithPassword`, uma identidade Enpulse ativa vai a `/acesso/codigo-interno`. A verificação ocorre no servidor, com padrão inicial de **5 tentativas em 15 minutos** e bloqueio temporário. Cada sessão precisa validar o código; logout revoga a verificação antes de encerrar Auth, e expiração, suspensão, troca da versão ou nova sessão a invalidam. Testes cobrem replay, troca de sessão e renovação do JWT da mesma sessão. O [JWT do Supabase inclui `session_id`](https://supabase.com/docs/guides/auth/jwt-fields).
- A autorização da Central deve conferir a verificação **também nas políticas e funções do banco**, inclusive para chamadas diretas à Data API. Revisar todas as tabelas/RPCs expostas e os guards de API `requireAdministrator`/`requireOperacao`, pois ações com `service_role` não são protegidas por RLS. Antes de ligar essa exigência, migrar e testar a matriz completa de leitura/escrita; manter apenas leitura mínima do próprio vínculo para `resolveIdentity` orientar o login. Funções de cliente não devem passar a exigir código.
- O administrador segue ao TOTP depois do código; outros integrantes seguem à fila. Uma futura tela de troca de código pode alterar o hash, incrementar a versão e invalidar sessões anteriores, sem mudar o modelo de acesso.

**Limite de segurança:** `123456` é compartilhado e já foi divulgado nesta conversa. Deve ser tratado como etapa operacional transitória no piloto, nunca como credencial única ou fator forte. O controle real continua nas contas individuais, nos vínculos/RLS e no TOTP dos administradores. Antes da ampliação a todos os clientes, girar o código e registrar a nova versão; se a intenção for abrir a Central somente com `123456`, essa alternativa não atende ao critério de produção deste plano.

## 4. Cadastro e acesso do cliente

1. Na administração, o Enpulse cadastra a empresa com CNPJ e razão social, base, produtos permitidos e status. A plataforma impede duplicidade e registra quem criou/alterou.
2. O administrador cadastra uma pessoa com e-mail individual e papel `solicitante` ou `leitura`. Depois da checagem de `administrador`, `aal2` e código interno, o servidor gera uma **senha temporária aleatória**, exclusiva, com pelo menos 20 caracteres. Ela aparece **uma única vez**, em resposta sem cache, **somente depois** da criação Auth, do vínculo e do envio do link terem sucesso. A Enpulse a entrega ao titular por canal seguro aprovado, separado do e-mail; o domínio guarda estado, data de emissão, expiração, autoria e um comprovante de uso único da senha provisória. O comprovante não é selecionável por usuários da Data API e é removido após a troca, falha ou expiração.
3. **Protocolo único de criação e prova do e-mail:** usar Auth Admin `generateLink({ type: 'signup', email, password: senhaTemporaria })` no servidor para criar a identidade e obter o link de verificação; não chamar `createUser` e `inviteUserByEmail` para o mesmo e-mail. Após receber o UUID, vincular a pessoa ao cliente por RPC auditada e enviar o link ao e-mail cadastrado pelo provedor transacional da aplicação. Adaptar `/acesso/ativar` para token `signup` e colocar seu `redirectTo` na allowlist do Auth. O link confirma o e-mail e encerra a sessão criada pela verificação; então a pessoa entra com e-mail e senha temporária. O link/token não vai a logs nem à tela do administrador. O [Auth Admin documenta o link de cadastro com senha](https://supabase.com/docs/reference/javascript/auth-admin-generatelink). **Gate de E4:** ensaiar esse protocolo em homologação com cadastro público fechado, provedor de e-mail ativo e resposta real do Auth; uma incompatibilidade exige revisão da estratégia de senha temporária, não confirmação artificial de e-mail.
4. A aplicação conduz o primeiro login à troca de senha. O marcador `troca_senha_pendente` fica em tabela por `user_id` e bloqueia **RLS, RPCs, páginas e APIs de pedidos**, permitindo apenas ler o próprio vínculo mínimo e concluir a troca. `resolveIdentity` reconhece esse estado antes de consultar dados do cliente e encaminha a `/acesso/definir-senha`. O servidor confere o comprovante da senha provisória apresentada, altera a senha no Auth e conclui o estado por RPC restrita ao servidor, apagando o comprovante. Se a conclusão ficar ambígua, consulta o estado do banco; quando não houver confirmação, bloqueia a conta e exige reemissão administrativa, sem restaurar uma senha provisória que poderia liberar dados. Após sucesso, uma nova sessão por senha é obrigatória. A credencial provisória vence para primeiro uso em **24 horas**: o banco bloqueia imediatamente, e o trabalhador invalida a senha Auth com um valor aleatório não entregue; uma nova emissão depende do administrador.
5. Auth Admin e banco não compartilham transação: se criar a identidade e falhar o vínculo ou envio do link, registrar estado `pendente`, manter a conta sem acesso e permitir reconciliação/reenvio idempotente pelo administrador. Se o e-mail falhar antes da entrega da senha, descartar a senha gerada e emitir uma nova no Auth ao retomar. Nunca apagar silenciosamente usuário ou duplicar vínculos. Recuperação por e-mail, e-mail duplicado, troca de responsável e suspensão têm estados explícitos. Cliente com vínculo a duas empresas escolhe o contexto sem poder consultar uma terceira.

O administrador nunca precisa saber a senha definitiva. Se a entrega manual da senha temporária não tiver um canal adequado, o convite existente permite que o próprio cliente defina a senha sem alterar o objetivo de entrada por e-mail e senha.

## 5. Jornadas reais do pedido

| Jornada | Dado persistido e regra | Critério observável |
| --- | --- | --- |
| Programação | Enpulse publica base, data de envio, janela inicial **08h–12h** parametrizável, datas alvo e modo da sexta (`por_data` ou `total_periodo`). | Cliente vê a programação publicada; o banco aplica fuso e horário oficiais. |
| Pedido do cliente | Solicitante informa volumes por produto/data e previsão opcional, revisa e confirma. RPC grava pedido, itens, protocolo, autor e evento na mesma transação. | Após atualizar o navegador, pedido continua visível ao cliente e à fila Enpulse; repetição da mesma tentativa devolve o mesmo protocolo. |
| Reenvio | Uma nova versão referencia a anterior sem sobrescrever o volume solicitado original. | Histórico mostra as versões e a fila mostra a vigente. |
| Fila e decisão | Equipe vê apenas bases autorizadas, filtra pedidos; operador assume, gestor confirma/recusa com versão esperada e motivo obrigatório para ajuste. | Cliente vê estado, solicitado, confirmado e motivo público; conflito de edição não sobrescreve outra decisão. |
| Dados operacionais | Saldo/saída entram como snapshot **manual ou importado** com origem, horário e qualidade. Sem contrato de ERP, não presumir ingestão automática. | A análise sinaliza dado ausente ou vencido; nenhuma fórmula não aprovada aparece como decisão oficial. |
| Comunicação | Decisão cria evento/outbox; trabalhador entrega e registra tentativas; o portal continua fonte de consulta quando o e-mail falha. Checkpoints externos são registrados manualmente. | Enpulse acompanha envio, falha e reprocessamento sem duplicar decisão. |
| Relatórios | Consultas e CSV usam o mesmo escopo de acesso e auditam exportação. | Total solicitado e confirmado permanecem separados; cliente A não exporta B. |

## 6. Ativação do Supabase, por ambiente

1. **Inventário:** confirmar organização, project ref, URL, versão, região, schemas, migrações, Auth, usuários, volume de dados e eventuais objetos `public` legados. A conexão customizada precisa voltar a permitir leitura; até lá, usar acesso administrativo verificado sem copiar chaves para chat. Se não existir projeto Enpulse, criar um dedicado e registrar o responsável.
2. **Homologação:** usar projeto isolado ou stack local com dados sintéticos. Aplicar as 13 migrações na ordem dos nomes, depois as migrações novas de código interno e senha temporária. `schema.sql` legado não entra nessa sequência. Criar identidades sintéticas para exercitar E1/E2 antes do bootstrap do primeiro administrador real em E3.
3. **Produção:** se houver estado remoto, conferir backup e restauração antes de migrar; em projeto novo e vazio, registrar que a restauração de dados preexistentes não se aplica e testar o procedimento de backup após o primeiro dado piloto. Comparar histórico remoto de migrações com os arquivos locais e aplicar **somente as ausentes**. Não editar migração já aplicada. Executar consultas de verificação de tabelas, constraints, funções, grants, RLS, policies e seeds da Base Paulínia/produtos.
4. **Sequência de exposição:** antes de expor o schema, testar grants/RLS por SQL com papéis e claims simulados; em homologação, adicionar `enpulse_bombeio` a **Data API → Exposed schemas** e testar chamadas HTTP com JWTs reais, incluindo negação cruzada. Repetir em produção em rollout controlado: expor, executar imediatamente smoke positivo/negativo com contas piloto e só então abrir aos demais usuários. Revisar matriz de cada tabela/RPC, inclusive políticas que não passam por `papel_na_base`, como catálogo de produtos. [Schemas personalizados](https://supabase.com/docs/guides/api/using-custom-schemas) e [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).
5. Configurar Auth: e-mail/senha, cadastro público fechado, confirmação de e-mail, Site URL, redirects de convite/reset, templates, **SMTP do Supabase Auth**, limites de envio/tentativa e TOTP. Testar convite interno e recuperação reais antes de cadastrar clientes. O envio do link de cadastro com senha temporária e a outbox de pedidos usam o provedor transacional configurado para a aplicação; são fluxos de e-mail distintos do SMTP Auth. [SMTP de produção](https://supabase.com/docs/guides/auth/auth-smtp).
6. Criar o primeiro administrador, o segundo administrador e dois clientes piloto. Fazer teste negativo direto na Data API/RPC com anônimo, cliente A, cliente B, integrante sem base, suspenso e admin sem `aal2`.
7. Caso exista histórico em `public.pedidos_bombeio`, seguir `CORTE_LEGADO.md`: congelar escrita antiga, importar em lotes idempotentes, reconciliar contagens/volumes/status e conferir delta final. Se a origem não tiver dados, registrar a verificação e iniciar vazio. Não apagar tabelas legadas como parte do corte.

## 7. Vercel, e-mail e publicação

| Configuração | Finalidade |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Conectar navegador/servidor ao **mesmo** projeto Supabase do ambiente. |
| `SUPABASE_PLATFORM_SERVICE_ROLE_KEY` | Auth Admin e trabalhador no servidor; jamais `NEXT_PUBLIC_`. |
| `PLATFORM_PUBLIC_URL` | Origem HTTPS dos links de convite, reset e notificações. |
| `NOTIFICATION_WORKER_TOKEN`, `RESEND_API_KEY`, `ENPULSE_EMAIL_FROM` | Processar outbox, enviar devolutivas reais e o link de verificação da credencial temporária; remetente precisa estar habilitado no provedor. |

- Preview/homologação e produção usam projetos/credenciais distintos; não apontar Preview para dados reais. Configurar as variáveis no projeto Vercel e fazer novo deploy. O vínculo GitHub–Vercel publica código, mas não instala migrações nem configura Auth.
- Revisar middleware/cookies para `/api/v2` além de `/api/v1`; validar sessão renovada, resposta `401` sem sessão, `403` sem papel e nenhuma chave privada no cliente.
- Escolher **um** mecanismo de publicação. A integração Git já faz deploy automático da `main`; o workflow Vercel manual existente deve ficar como recuperação controlada ou ser removido para evitar publicação duplicada. Exigir CI verde antes de merge na `main` e verificar o commit publicado.
- Configurar agendador com frequência apropriada para chamar o trabalhador de outbox; sem isso, pedidos e decisões continuam no banco, mas e-mails não têm entrega confiável. Definir monitoramento de falhas, reprocessamento e responsável operacional.
- Quando a conexão real estiver ativa, `/` abrirá `/acesso`; manter `/demo` identificada como fictícia e fora da navegação de clientes, ou restringi-la após a apresentação.

## 8. Entregas verticais e dependências

Cada entrega atravessa schema, autorização, API, interface e verificação. Os itens abaixo são um mapa de implementação local, **não** tickets publicados.

| Entrega | Bloqueada por | Resultado demonstrável |
| --- | --- | --- |
| **E1. Projeto e esquema verificáveis** | Nenhuma | Projeto Enpulse confirmado, backup do estado existente ensaiado quando aplicável, migrações em homologação, RLS testada por SQL e Data API testada com JWTs sintéticos depois da exposição. |
| **E2. Login individual e rota correta** | E1 | Identidades de teste entram por e-mail/senha; vínculo leva a `/cliente` ou `/operacao`; sem vínculo, suspensa ou conflitante não acessa dados. Inclui revisão de `/api/v2`. |
| **E3. Código interno e primeiro administrador** | E2 | Código inicial `123456` configurado como hash, verificado por sessão e exigido também pelo banco; admin conclui TOTP, segundo admin é criado, tentativas e revogação são auditáveis. |
| **E4. Cadastro e credencial provisória do cliente** | E2, E3 | Auth Admin gera link de cadastro com senha provisória em homologação; admin cadastra empresa/escopo e titular; titular verifica e-mail, recebe a credencial por canal seguro, troca a senha e só então vê a própria empresa. Falha entre Auth, vínculo e e-mail fica reconciliável. |
| **E5. Programação e pedido persistido** | E1, E4 | Enpulse publica janela/datas; cliente envia pedido e obtém protocolo persistente; dupla submissão não duplica. |
| **E6. Reenvio e sexta configurável** | E5 | Reenvio preserva histórico; programação de sexta aplica modo escolhido, datas e bombeios explícitos. |
| **E7. Fila e decisão real** | E3, E5 | Enpulse vê pedido enviado pelo cliente, assume e decide; cliente vê retorno; RLS e conflito de versão são verificados. |
| **E8. Dados operacionais e comunicação** | E7 | Snapshot com fonte/frescor, devolutiva na outbox, entrega/repetição de e-mail e checkpoints externos manuais. |
| **E9. Relatórios e histórico** | E5, E7, E8 | Relatório/CSV escopado e auditado; se houver legado, importação e reconciliação completas. |
| **E10. Publicação e piloto** | E1–E9 | Vercel conectada, Auth/SMTP/agendador ativos, CI e smoke aprovados, dois clientes e dois integrantes piloto usando dados persistidos, monitoramento e reversão documentados. Antes de ampliar o acesso, girar o código inicial. |

## 9. Gate de produção e reversão

- **Identidade:** login, código interno, TOTP administrativo, recuperação, primeira troca de senha e suspensão funcionam em navegador novo e sessão antiga. `123456` sozinho não abre nenhuma rota de dados; cliente com troca pendente não acessa pedidos nem por chamada direta à Data API. Os guards com `service_role` exigem código, papel e TOTP quando cabível.
- **Isolamento:** cliente A não lê/escreve B pela UI, API ou Data API; integrante sem base não vê o pedido; operador não administra; admin em `aal1` não executa RPC administrativa. Testar também acesso direto a endpoints e URLs.
- **Persistência:** pedido permanece após refresh e novo login, tem autor/protocolo/evento; idempotência e reenvio têm resultados distintos; ajuste mantém solicitado e confirmado; operação e cliente observam o mesmo ID.
- **Operação:** programação 08h–12h e sexta testadas nas bordas do horário oficial; notificações entregues ou marcadas para repetição; CSV correto; logs correlacionáveis sem senhas, código, token ou payload sensível.
- **Publicação:** migrações e projeto certos, backup restaurável, URLs Auth e variáveis por ambiente, CI verde, commit Vercel conferido, monitoramento e responsável de suporte. Ativação começa com piloto; ampliar acesso após verificação da Enpulse.
- **Reversão:** reverter tráfego/código e bloquear novas contas se ocorrer incidente, preservando pedidos e eventos já criados. Migrações aditivas não são revertidas por `DROP SCHEMA`; uma eventual volta ao fluxo antigo exige reconciliação de pedidos gerados durante o intervalo.

## 10. Decisões que exigem confirmação antes do go-live

| Decisão | Padrão proposto neste plano | Dono |
| --- | --- | --- |
| Projeto Supabase e conta responsável | Projeto dedicado Enpulse; estado remoto verificado antes de migrar. | TI/administrador Supabase |
| Primeiro administrador | Pessoa com e-mail individual real; `email@enpulse.com` é somente exemplo. | Direção/TI Enpulse |
| Código `123456` | Exigido após senha individual a cada sessão; provisionamento privado do hash no banco; sem conceder papel; giro antes da expansão após o piloto. | Enpulse + segurança |
| Entrega da senha temporária | Gerada pelo servidor, exibida uma vez e passada por canal seguro separado do e-mail; troca obrigatória. | Operação/TI Enpulse |
| Exceções de prazo e ajuste de volume | Janela 08h–12h; ajuste com motivo e decisão humana. Casos excepcionais exigem regra aprovada. | Operação Enpulse |
| Fonte de saldo/saída e canal da devolutiva | Lançamento manual auditado até haver contrato de integração; e-mail transacional com outbox. | Operação/TI Enpulse |
| Histórico legado | Importar apenas se houver fonte real, com reconciliação antes do corte. | Responsável de dados |

**Próximo passo executável:** recuperar permissão de leitura da conexão Supabase Enpulse ou confirmar o project ref por canal administrativo; auditar o remoto e iniciar E1 em homologação. Este plano não presume que o projeto remoto esteja vazio.
