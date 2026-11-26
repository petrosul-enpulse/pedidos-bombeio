# Plano mestre de produção — pedidos de bombeio Enpulse

**Data do levantamento:** 26/11/2026

**Estado:** plano aprovado para implementação; ativação remota ainda pendente.

**Destino:** substituir a coleta dispersa por WhatsApp/e-mail/Excel por uma plataforma com acesso individual de clientes e integrantes Enpulse, pedido rastreável, análise humana apoiada por dados e devolutiva auditável.

**Primeiro lançamento de negócio:** Base Paulínia; Gasolina A, S10 A e S500 A; pedidos, análise e devolutiva. Integrações Petrobras, D3 e alimentação automática do Petrol/Flux ficam depois, conforme a reunião.

## 1. Evidências, situação real e limites do levantamento

Fontes de negócio: [priorização de 10/11/2026](https://docs.google.com/document/d/16SjAFbwbsR9mfTQPbS883SkKHX4WOI0X2JCPQNmqYgI/edit) e [reunião de bombeio de 17/11/2026](https://docs.google.com/document/d/1D7Y7LAJoVii6NzR6YowkFJbHaNoMRBqy1QWk03JxSp0/edit), lidas diretamente. A [revisão anterior](REVISAO_REUNIAO_E_PLANO_FRONTEND.md), o [plano de arquitetura](PLANO.md), o [design system](DESIGN_SYSTEM.md), o [glossário](../../GLOSSARY.md) e as [especificações SDD](../sdd/README.md) dão o contexto do protótipo e da implementação local. A transcrição é automática; números e nomes precisam de validação operacional. O volume citado varia entre cerca de 25 e 30 distribuidoras nas duas reuniões.

No commit `7d8959c` da `main`, existem `/demo` navegável com dados simulados, portais reais `/acesso`, `/cliente` e `/operacao`, seis migrações locais do schema `enpulse_bombeio` e rotas de pedido/operação. O login real usa código por e-mail (OTP). Não há módulo real de administração de clientes ou usuários, convite, senha, recuperação, bootstrap de administrador ou MFA. O formulário legado em `/` ainda recebe CNPJ e escreve em `public` por rota privilegiada. O código real de pedido ainda trata o dia do envio como data operacional, aceita envio tardio e converte previsão vazia em zero; a reunião pede D+1, fechamento da janela e diferença entre previsão ausente e zero. A demonstração de sexta, análise e devolutiva **não constitui backend de produção**.

As migrações locais foram testadas com PGlite, mas isso não prova o estado remoto. Nesta sessão a conexão customizada Supabase Enpulse recusou leituras e a conexão global não listou projetos. A documentação de 18/11 diz que não havia projeto, enquanto o histórico da conversa registra a criação posterior de um projeto e a reversão do schema. **Antes de executar qualquer migração, é obrigatório identificar o projeto de destino e ler seu estado atual.** Não presumir que o schema existe ou está vazio.

### Resultado mensurável do primeiro lançamento

1. Um administrador individual Enpulse cadastra integrantes e distribuidoras, envia convites e revoga acessos sem editar SQL manualmente.
2. Um solicitante autorizado entra com e-mail e senha, vê somente sua distribuidora/base e envia pedido para a programação aberta; recebe protocolo e acompanha retorno.
3. A operação vê pedidos recebidos e ausentes, analisa cada cliente/produto com dados de origem explícita, registra decisão humana e devolve o volume ao cliente.
4. Toda ação crítica preserva autoria, horário oficial, versão, motivo e histórico; falha de comunicação não apaga pedido ou decisão.
5. O fluxo diário e a programação de sexta são demonstrados e aprovados com casos reais anonimizados antes do corte.

## 2. Escopo e fronteiras

| No primeiro lançamento | Preparar contrato, sem prometer automação no lançamento |
| --- | --- |
| Cadastro e credenciamento individual de clientes e equipe Enpulse; senha, recuperação e MFA administrativo. | SSO corporativo, se a TI optar por ele depois. |
| Janela de envio e programação de segunda a sexta, incluindo horizonte de sábado, domingo e segunda na sexta. | Feriados e outras bases, via regras versionadas quando aprovadas. |
| Pedido, reenvio controlado, protocolo, fila, análise, decisão humana, devolutiva e histórico. | Envio automático ao Canal Cliente Petrobras, D3, crédito/cota e ordem no Petrol/Flux. |
| Snapshot de saldo/saída com origem, hora e qualidade; carga manual ou importação controlada se não houver integração autorizada. | Conector Petrol/Flux com contrato de dados e credenciais aprovados. |
| Recomendação explicável **somente após aprovação da fórmula**; antes disso, decisão manual com métricas e sem sugestão fictícia. | Decisão automática sem revisão humana. |
| Registro manual dos marcos externos até 15h e 15h30, para acompanhamento. | Confirmação automática da Petrobras ou da base. |

O cadastro de acesso não é um cadastro público. A Enpulse autoriza cada distribuidora e cada pessoa. CNPJ identifica a empresa, nunca autentica o usuário. O domínio do e-mail, por si só, também não concede papel interno.

## 3. Atores, identidade e credenciamento

### 3.1 Entrada única, destino correto

- `/acesso` passa a oferecer **e-mail e senha** para clientes e integrantes. O login usa Supabase Auth; nenhum hash ou senha é armazenado em tabelas de negócio. Recuperação de senha e primeiro acesso são fluxos completos, com confirmação de e-mail e retorno seguro ao portal.
- Após autenticar, o servidor lê vínculos ativos no schema de domínio. `usuarios_enpulse` ativo leva a `/operacao`; um vínculo ativo de `usuarios_cliente` leva a `/cliente`; mais de uma distribuidora autorizada exige escolha explícita; nenhum vínculo leva a uma tela de acesso pendente sem dados de negócio. Um usuário com vínculos internos **e** de cliente não recebe destino automático: no primeiro lançamento, esse caso é bloqueado para revisão administrativa. Uma futura troca explícita de contexto pode ser projetada se houver necessidade real.
- A escolha de portal, URL digitada, CNPJ enviado e `user_metadata` não definem papel. Cada rota/API e política RLS verifica o vínculo e o escopo atuais; sessão antiga não mantém autorização após revogação.
- Cadastro aberto (`signUp`) permanece desabilitado para o público. Respostas de login/recuperação não revelam se um e-mail está cadastrado. Aplicar limites de tentativa e proteção contra abuso, sem registrar senha ou token em logs.

### 3.2 Administrador inicial e contas internas

O endereço indicado neste pedido foi esclarecido em 26/11 como **apenas um e-mail de teste**, não como administrador real de produção; o endereço efetivo deve pertencer a uma pessoa responsável e não ser publicado no repositório. A senha informada nesta conversa deve ser considerada **exposta**: não reutilizar, semear, versionar ou configurar como senha de produção. Se já estiver ativa em outro sistema, substituí-la. O primeiro administrador será criado por procedimento único e auditado no Auth, convidado a definir uma senha nova em canal privado, vinculado ao papel `administrador` no banco e obrigado a configurar MFA antes de ações administrativas. Não haverá login compartilhado entre integrantes. Antes do lançamento, cadastrar ao menos um segundo administrador individual para recuperação operacional e testar revogação/recuperação.

**Módulo `Administração → Acessos internos`:** lista pesquisável por nome/e-mail/papel/base/status e último acesso; convite individual; troca de papel e bases; suspensão, reativação e reenvio de convite; visualização de eventos de acesso; indicação de MFA; remoção de acesso sem apagar autoria histórica. Administrador não vê nem define senha de outra pessoa. Alterações privilegiadas pedem sessão `aal2` (MFA), confirmação clara e trilha de auditoria. Não permitir que o último administrador ativo se desative ou remova seu próprio privilégio. Um administrador não pode obter privilégio adicional mudando o próprio cadastro sem controle equivalente.

**Papéis internos previstos:** `leitura` consulta apenas bases autorizadas; `operador` assume/anota/análisa; `gestor` decide/confirma/recusa e supervisiona a devolutiva; `administrador` gerencia cadastros, permissões e regras, além da operação quando autorizado. Validar com Caio/Rodrigo se William, analistas e substitutos precisam de escopos diferentes. O mesmo indivíduo pode ter papel e bases ajustados, sempre com vigência e autor da mudança.

### 3.3 Distribuidoras e solicitantes

**Módulo `Administração → Clientes`:** cadastrar CNPJ normalizado, razão social/nome de exibição, bases e produtos permitidos, contatos operacionais e status; validar duplicidade antes de criar; manter histórico de alteração; suspender sem excluir pedidos. O administrador cadastra uma ou mais pessoas por distribuidora, com nome, e-mail individual, papel `solicitante` ou `leitura`, base/escopo e status. A primeira pessoa recebe convite; confirma seu e-mail e **define a própria senha**. O sistema vincula o UUID de `auth.users` à distribuidora somente pelo fluxo administrativo; um e-mail já existente exige reconciliação explícita, nunca vínculo silencioso. Convite expirado pode ser reenviado de forma idempotente. Cliente pode recuperar senha sem alterar vínculo.

**Casos obrigatórios:** distribuidora com vários solicitantes; pessoa removida durante uma sessão; e-mail duplicado; convite enviado ao endereço errado; cliente suspenso; pessoa com duas distribuidoras; titular que saiu da empresa; troca de e-mail; primeiro administrador indisponível. Suspensão impede novos pedidos imediatamente, preservando histórico e protocolos. Não apagar pedido por exclusão de usuário.

| Ação | Cliente leitura | Cliente solicitante | Enpulse leitura | Operador | Gestor | Administrador |
| --- | --- | --- | --- | --- | --- | --- |
| Consultar pedido | Só sua empresa | Só sua empresa | Bases concedidas | Bases concedidas | Bases concedidas | Escopo autorizado |
| Enviar/reenvio | — | Só sua empresa, janela válida | — | — | — | — |
| Ver dados de estoque/análise interna | — | — | Sim | Sim | Sim | Sim |
| Assumir e registrar análise | — | — | — | Sim | Sim | Sim |
| Decidir volume/recusar | — | — | — | — | Sim | Sim |
| Gerir clientes, convites e papéis | — | — | — | — | — | Sim |
| Alterar regra operacional | — | — | — | — | Conforme política aprovada | Sim |

O cliente vê o volume solicitado, a decisão e o motivo comunicável; não vê dados comerciais ou de estoque de outras distribuidoras nem notas internas. A exportação segue o mesmo escopo e é auditada.

## 4. Fluxo de negócio de ponta a ponta

```mermaid
flowchart LR
  A[Administrador credencia distribuidora e pessoas] --> B[Cliente entra por e-mail e senha]
  B --> C[Programação aberta e datas alvo]
  C --> D[Cliente revisa e envia pedido]
  D --> E[Protocolo e histórico]
  E --> F[Operação coleta saldo e saída]
  F --> G[Recomendação explicável ou revisão manual]
  G --> H[Gestor decide e justifica]
  H --> I[Devolutiva auditada ao cliente]
  I --> J[Cliente usa Canal Petrobras até 15h]
  J --> K[Base confirma até 15h30]
  K --> L[Marcos externos registrados manualmente]
```

### 4.1 Programação e janela

Uma `programacao` pertence a base, dia de envio, janela com fuso e versão da regra. Uma ou mais `datas_alvo` pertencem a ela. No ciclo comum, a data alvo é D+1. Na sexta, a programação pode abranger sábado, domingo e segunda, com 1 a 3 bombeios escolhidos pela operação. **Decisão do solicitante em 26/11:** a Enpulse escolherá na própria plataforma o modo `por_data` ou `total_periodo` por programação; o modo aplicado fica congelado no pedido. A quantidade/distribuição dos 1–3 bombeios também deve ser parametrizada explicitamente, sem inferência escondida. A janela inicial da Base Paulínia será **8h–12h**, editável por administrador para vigência futura; horários antigos permanecem nos pedidos já enviados. Homologar feriados e exceções antes de ativar bloqueio definitivo. Hora oficial vem do banco/servidor no fuso da base; a interface só a apresenta.

### 4.2 Pedido do cliente

O cliente vê a distribuidora já vinculada, base, datas atendidas, produtos e prazo. Para cada data/produto informa `volume_solicitado_m3` e `previsao_saida_m3` opcional. `NULL` significa não informada; `0` significa zero declarado. Justificativa de saída extraordinária é campo próprio, sem substituir quantidade. Revisão mostra datas, unidades, totais, janela e efeito do envio; confirmação cria protocolo em operação idempotente. Duplo clique ou repetição de rede devolve o mesmo protocolo; reenvio consciente cria nova versão vinculada à anterior e preserva o pedido original. Após o corte, o padrão seguro é bloquear novo envio e expor canal de exceção controlada, enquanto a regra de exceção é decidida.

### 4.3 Análise e decisão

A fila mostra recebidos, pendentes/ausentes, reenvios, atrasos e carga por base/data/produto. A bancada compara **solicitado, dado operacional, sugerido e decidido**. O snapshot de cada cliente/produto/data informa saldo, saída média, período, capacidade/entradas relevantes, origem, coleta e frescor. Dias de estoque = saldo ÷ média diária quando a média é positiva; isso **não é** a fórmula de volume sugerido. Sem dados ou com dado vencido, a plataforma marca `revisão manual necessária`. A fórmula de sugestão, pisos, capacidade, equidade e tratamento de exceções precisam ser aprovados e versionados antes de mostrar recomendação como oficial. Nenhuma sugestão confirma pedido automaticamente no primeiro lançamento. Analista registra observações; gestor decide quantidade por item e justifica divergências. Concorrência usa versão esperada para impedir duas decisões contraditórias.

### 4.4 Devolutiva e etapas externas

Após a decisão, o cliente vê o volume decidido e motivo comunicável. A comunicação gera outbox na mesma transação da decisão, com destinatário, template versionado, canal, tentativas e resultado. Falha de e-mail não reverte a decisão; fica visível para reprocessamento e contato manual. Os prazos de 15h para ação do cliente no Canal Petrobras e 15h30 para confirmação da base são **marcos distintos**. A plataforma registra manualmente autor, horário e evidência do marco; não afirma ter feito ação na Petrobras. A aceitação obrigatória do cliente para um volume ajustado ainda é decisão de negócio: o modelo admite estado `aguardando_aceite` se essa exigência for confirmada.

### 4.5 Estados separados

Evitar um único status que esconda falhas. Estado do pedido: `recebido`, `substituido`, `cancelado` somente se houver regra aprovada. Estado da análise: `aguardando_dados`, `em_revisao`, `decidida`, `recusada`. Estado da comunicação: `pendente`, `enviada`, `falha`. Estado externo: `não_iniciado`, `cliente_informou`, `base_confirmou`, `concluido`. Cada transição permitida, ator e evento serão especificados em SDD; nomes finais passam por revisão com a operação. Pedido enviado e volume solicitado são imutáveis; decisão e comunicação são fatos relacionados, não sobrescritas.

## 5. Arquitetura e modelo de dados

**Aplicação:** Next.js App Router na Vercel, portais `/cliente` e `/operacao`, componentes de design compartilhados, casos de uso no servidor e contratos tipados. `middleware.ts`/SSR renova a sessão; cada rota protegida consulta vínculo ativo e evita cache compartilhado. A interface mostra permissões por conveniência, mas API e banco as impõem. O modo `/demo` continua separado e nunca escreve produção.

**Identidade:** Supabase Auth faz e-mail/senha, verificação, reset e MFA. Operações `auth.admin` de convite/provisionamento vivem somente em endpoint servidor protegido por administrador real e segredo privado. O `service_role` não participa do envio cotidiano de pedidos. A senha nunca aparece em log, banco de domínio, analytics, issue ou Git. [Documentação de senha](https://supabase.com/docs/guides/auth/passwords), [convites](https://supabase.com/docs/guides/auth/users), [SSR no Next.js](https://supabase.com/docs/guides/auth/server-side/creating-a-client?framework=nextjs) e [MFA](https://supabase.com/docs/guides/auth/auth-mfa) são as referências de implementação.

**Domínio:** schema separado `enpulse_bombeio`; migrações incrementais sobre o que realmente estiver aplicado. As tabelas legadas em `public` permanecem isoladas até importação e corte. Políticas RLS em todas as tabelas expostas, grants mínimos, funções transacionais com `search_path` fixo e validação de `auth.uid()` no banco. Autorizações atuais vêm das tabelas de vínculo, não de claims de papel que podem ficar antigos. [Schemas personalizados](https://supabase.com/docs/guides/api/using-custom-schemas) e [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) orientam a implantação.

| Grupo | Entidades / mudanças propostas | Invariantes principais |
| --- | --- | --- |
| Identidade | `clientes`, `clientes_bases`, `usuarios_cliente`, `usuarios_enpulse`, `acessos_base`; acrescentar status/vigência, convites de negócio e `eventos_administrativos` | UUID do Auth vinculado explicitamente; acesso revogável; último admin preservado; convite não guarda token. |
| Catálogo e calendário | `bases`, `produtos`, `regras_operacionais`, novas `programacoes`, `programacao_datas` e bombeios previstos | regra versionada, fuso e janela congelados no pedido; datas alvo explícitas. |
| Pedidos | expandir `pedidos` e `pedido_itens` para programação/data alvo e previsão opcional; `reenvios`/versões | solicitado imutável; protocolo único; idempotência; vínculo ao pedido anterior. |
| Dados operacionais | `snapshots_operacionais`, origens, qualidade e parâmetros de análise | origem e instante obrigatórios; valores em unidade canônica; dado vencido não sustenta sugestão. |
| Análise | `recomendacoes`, versões da regra, `decisoes` e eventos | sugestão reproduzível; decisão humana separada; ajuste com motivo e versão esperada. |
| Comunicação e marcos | `notificacoes_outbox`, tentativas e `checkpoints_externos` | evento, destinatário e resultado rastreáveis; falha de entrega não perde decisão. |
| Migração | tabela de correspondência `origem_legado → pedido_novo` | importação idempotente, contagens e volumes reconciliados. |

As seis migrações existentes são **ponto de partida**, não licença para alterar migração já aplicada. Depois de auditar o remoto, criar migrações novas de expansão, popular dados de teste, verificar RLS e só então expor recursos novos. Se estiver em outro projeto Supabase, confirmar a referência de origem e destino sem copiar segredos para o repositório. Contratos de API iniciais: `GET /me`, administração de clientes/convites/usuários, `GET /programacoes/atual`, `POST/GET /pedidos`, reenvio, fila/análise/decisão, comunicação e checkpoints. Mutações exigem sessão, escopo, idempotência quando cabível, validação no servidor e erro estável (`401`, `403`, `409`, `422`, `429`).

## 6. Experiência e design system de produção

Evoluir os tokens do [design system](DESIGN_SYSTEM.md): verde Enpulse para ações, cinzas neutros para dados, âmbar para prazo/frescor e vermelho para erro. A imagem industrial da referência fica em acesso/contexto, sem competir com números. O documento atual ainda diz que envio após corte é permitido; isso será corrigido **após** a regra da janela ser aprovada.

| Área | Tela e função | Estados que precisam existir |
| --- | --- | --- |
| Acesso | E-mail/senha, primeiro acesso, redefinição, MFA interno, saída | inválido, expirado, suspenso, sem vínculo, múltiplos clientes, indisponível. |
| Cliente início | Distribuidora/base, próxima janela, programação, pedido vigente e retorno | ainda não abriu, aberta, encerrada, sexta, sem pedido. |
| Cliente pedido | Matriz data × produto, solicitado e previsão opcional, exceção, revisão | `NULL` versus zero, erro por campo, rede instável, duplicidade, reenvio. |
| Cliente detalhe | Protocolo, datas, solicitado/decidido, motivo, histórico e próximos passos | análise pendente, ajuste, devolutiva falha, marcos externos. |
| Operação ciclo/fila | Presença/ausência por distribuidora, filtros, totais, prazos e qualidade do dado | dado ausente, vencido, reenvio, conflito, prazo próximo. |
| Operação bancada | Solicitado × saldo/média × sugerido × decidido, origem, cálculo e justificativa | sem sugestão, exceção, mudança concorrente, decisão pendente. |
| Operação devolutivas | Prévia, destinatários, envio/reenvio e falhas; checkpoints externos | falha SMTP, sem contato, envio manual, atraso 15h/15h30. |
| Administração | Clientes, solicitantes, integrantes, bases, papéis, convites, regras e trilha | duplicidade, convite expirado, suspensão, último administrador. |
| Relatórios | Pedidos, análises, ajustes, prazos, entregas e exportação escopada | filtros, volume alto, qualidade insuficiente, exportação auditada. |

Cliente usa fluxo leve e responsivo; operação recebe tabela e bancada densa com unidades à vista, números alinhados e filtros persistentes. Em telas pequenas, a operação vira lista de decisão, sem comprimir a tabela desktop. Atender WCAG 2.2 AA, teclado, foco, zoom, leitura de tela e mensagens que não dependem só da cor. Testar 390, 768, 1280 e 1440 px. Dados simulados em `/demo` mantêm selo permanente e acesso restrito fora de produção.

## 7. Segurança, continuidade e publicação

- **Ambientes:** desenvolvimento, homologação com dados sintéticos e produção com projetos/credenciais separados. Auditar o projeto Supabase existente antes de decidir se será o destino. `enpulse_bombeio` não deve compartilhar tabelas de negócio com `public` legado. Segredos apenas em cofre e variáveis do servidor; nunca solicitar senha/chave no chat.
- **E-mail:** autenticação por senha ainda precisa de verificação, convite e reset por e-mail. O SMTP padrão do Supabase é de teste e restringe destinatários; escolher SMTP transacional próprio, domínio remetente verificado, templates, limites e monitoramento antes do piloto externo. [SMTP de produção](https://supabase.com/docs/guides/auth/auth-smtp).
- **Autorização:** testes com anônimo, cliente A, cliente B, pessoa suspensa, operador, gestor e admin; conferir tanto API quanto RLS. Admin e ações sensíveis exigem MFA real, inclusive no banco/servidor quando cabível; login por `@enpulse.com` sem vínculo jamais abre operação.
- **Auditoria e privacidade:** eventos append-only para convites, concessões, suspensões, pedidos, reenvios, snapshots, decisões, comunicação e exportação. Logs com `request_id`/protocolo; mascarar CNPJ quando desnecessário; não registrar senha, sessão, token, payload integral ou dado de outra empresa. Definir retenção e base legal com a Enpulse.
- **Resiliência:** outbox com repetição segura e fila de falha; reconciliação diária entre pedidos, decisões e comunicações; alerta para janela próxima do corte, dado vencido e devolutiva não enviada. Medir disponibilidade, latência, falhas de login, pedidos por ciclo e tempo até decisão. Definir responsável de suporte.
- **Backup/reversão:** homologar backup e restauração, política de retenção, janela de corte e rollback de tráfego. Reverter código não desfaz automaticamente migração ou pedidos novos; plano de reconciliação precede qualquer retorno ao legado. O [checklist de produção Supabase](https://supabase.com/docs/guides/deployment/going-into-prod) é gate, não prova de que o projeto atual já está configurado.
- **CI/CD:** corrigir o CI atual para testar PRs e `main`; rodar testes de domínio/RLS, tipos, build e smoke de preview. Auditar a integração Git da Vercel e o workflow manual existente para definir um único caminho de publicação e evitar deploy duplicado. `main` só recebe mudança após revisão e gates; migrações expansivas entram antes do código que as usa, com verificação do destino. Ambiente de preview nunca aponta para dados reais de produção.

## 8. Plano de implementação em fatias verificáveis

Cada fatia terá especificação em `docs/sdd/specs`, migração incremental quando necessária, interface, autorização, contrato e testes do fluxo completo. Os bloqueios abaixo são **dependências reais**, não ordem de preferência. Não publicar issues externos sem pedido.

| Fatia | Bloqueada por | O que entrega e como demonstrar |
| --- | --- | --- |
| **F1. Acesso por senha e roteamento por vínculo** | Auditoria do Supabase de destino | Usuário convidado entra, recupera senha e chega ao portal correto; sem vínculo, cliente suspenso ou URL interna direta não abrem dados. Inclui sessão SSR e testes A/B. |
| **F2. Administrador inicial e acessos internos** | F1 | Bootstrap único sem senha versionada; administrador com MFA convida operador/gestor/leitura/admin, muda base/papel, suspende e vê trilha. Último admin não pode ser removido. |
| **F3. Credenciamento de distribuidoras** | F1, F2 | Admin cadastra empresa/base, convida dois solicitantes, reenvia convite e suspende um; ambos veem apenas seus dados, e o suspenso perde acesso imediatamente. |
| **F4. Programação e janela oficial** | F1 | Operação publica ciclo com datas alvo, janela 8h–12h inicial editável e modo da sexta (`por_data`/`total_periodo`); cliente vê aberta/fechada no fuso da base; teste antes, no instante e após o corte. |
| **F5. Pedido D+1 e protocolo** | F3, F4 | Cliente envia três produtos com previsão ausente ou zero explícito, revisa e consulta protocolo; repetição de rede não duplica. |
| **F6. Sexta e reenvio versionado** | F4, F5; decisão sobre horizonte/reenvio | Cliente envia para datas da sexta conforme regra aprovada; reenvio cria versão nova e mantém histórico e pedido vigente corretos. |
| **F7. Fila e snapshots de operação** | F5 | Operador vê recebidos/ausentes, filtra, assume e registra/ingere saldo/saída com fonte, hora e qualidade; dado vencido impede sugestão automática. |
| **F8. Recomendação explicável** | F7; fórmula/limites aprovados | Para amostra histórica anonimizada, calcula sugestão reproduzível e mostra entradas, versão da regra e exceções; não toma decisão por conta própria. |
| **F9. Decisão humana e ajuste** | F7; regra de aceite de ajuste | Gestor compara solicitado/sugerido/decidido, justifica divergência e confirma ou recusa; concorrência devolve conflito sem perda; cliente vê apenas motivo comunicável. F8 é bloqueio para habilitar sugestão oficial, não para decisão manual. |
| **F10. Devolutiva e acompanhamento externo** | F9; canal e destinatários definidos | Decisão cria comunicação recuperável; cliente vê retorno; operação registra manualmente ação Petrobras 15h e confirmação da base 15h30, sem alegar integração. |
| **F11. Relatórios e auditoria de ponta a ponta** | F5, F9, F10 | Filtros e CSV distinguem solicitado, sugerido e decidido; exportação respeita escopo e registra autor. |
| **F12. Histórico legado e corte controlado** | F1–F11; origem/destino e backup confirmados | Importa com idempotência, reconcilia contagens/volumes, desliga escrita anônima e valida jornadas reais com piloto; rollback tem responsável e reconciliação. |

F2/F3 e F4 podem ser trabalhadas em paralelo depois de F1. F8 pode avançar em homologação enquanto F9 opera manualmente, mas só entra em produção após validação da fórmula. F12 não é uma ação automática após merge: requer gate de dados e operação.

## 9. Critérios de aceite para o piloto e go-live

**Identidade:** dois clientes reais piloto, dois integrantes com papéis distintos e dois administradores individuais conseguem entrar/recuperar acesso; cliente A não lê nem escreve B por UI, API direta ou RLS; revogação vale com sessão já aberta; nenhum usuário entra pelo domínio do e-mail sem vínculo; admin usa MFA.

**Pedido:** dia comum e sexta aprovados por Caio/analista; `NULL` ≠ zero; volume em m³ com precisão definida; prazo testado no fuso oficial; envio repetido dá um protocolo; reenvio dá outro vinculado; valores originais permanecem visíveis.

**Análise:** faltas e dado vencido são explícitos; snapshot mostra origem; sugestão coincide com cálculos validados ou não aparece; só pessoa autorizada decide; ajuste registra motivo, autoria e versão; cliente não vê notas internas.

**Devolutiva:** envio bem-sucedido, falha SMTP e repetição testados; decisão permanece íntegra; cliente recebe/consulta retorno; prazos de 15h e 15h30 são distintos; marcos externos são rotulados como registro manual.

**Operação técnica:** migrações verificadas no projeto correto; backup/restauração ensaiados; SMTP real validado; CI e build verdes; preview isolado; observabilidade e suporte atribuídos; histórico legado reconciliado antes de fechar endpoint anônimo. Aprovação formal de produto e operação para iniciar piloto e para ampliar às demais distribuidoras.

## 10. Decisões abertas, donos e trava

| Decisão | Dono sugerido | Consequência até decidir |
| --- | --- | --- |
| Qual endereço individual real e quem responde pelo bootstrap e segundo admin? O e-mail citado foi definido como **apenas teste**. | TI/direção Enpulse | Não criar conta de produção com o e-mail/senha de teste. |
| Feriados e exceção após o corte; janela inicial **8h–12h configurável** decidida em 26/11. | Caio/operação | F4 usa 8h–12h e mantém a exceção bloqueada até regra aprovada. |
| A sexta usa modo configurável `por_data`/`total_periodo` decidido em 26/11. Como distribuir 1–3 bombeios entre datas? | Caio/analista | F6 exige escolha explícita da programação; alocação automática fica em homologação. |
| Fórmula de sugestão, período da média, piso de estoque, capacidade e prioridade entre clientes | Caio/analista | F8 não exibe sugestão oficial; F9 usa análise manual. |
| Ajuste precisa de aceite do cliente? Reenvio após início da análise é permitido até quando? | Gestão/operação | Não fixar transições finais de F6/F9. |
| Canal, destinatários, SLA e comprovante da devolutiva | Operação/atendimento | F10 não envia mensagem real. |
| Relatórios Petrol/Flux disponíveis, periodicidade, unidade e acesso | Rodrigo/TI | F7 inicia com carga/manual auditada; conector automático não é prometido. |
| Escopo de cada papel interno e responsável substituto | Gestão Enpulse | Matriz permanece proposta, não autorização concedida. |
| Projeto Supabase de produção, origem do legado, variáveis já existentes e estado das migrações | TI/operador do ambiente | Nenhuma migração/corte remoto é executado. |
| Retenção, backup, política de incidentes e capacidade/termos de produção dos provedores | Enpulse/TI/jurídico | Sem go-live amplo. |

## 11. Próximo passo concreto

Validar este plano com Caio, Rodrigo, William e o responsável técnico/administrativo; confirmar as decisões que bloqueiam F4, F6, F8 e F9; identificar o projeto Supabase correto e fazer leitura de schema/Auth/ambientes; transformar F1–F3 em especificações SDD detalhadas e começar em homologação. O desenvolvimento inicia pelo acesso individual e pelo credenciamento, pois nenhuma jornada de cliente deve depender de CNPJ digitado ou conta compartilhada.
