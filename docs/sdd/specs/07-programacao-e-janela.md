# 07 — Programação e janela oficial

**Estado:** implementado localmente; integração remota pendente.

**Responsável pela decisão de negócio:** operação Enpulse.

**Dependências:** [plano mestre](../../plataforma/PLANO_PRODUCAO_2026-11-26.md), credenciamento administrativo, projeto Supabase identificado.

## Objetivo e atores

Um gestor autorizado à base ou administrador com MFA publica a programação do dia com datas alvo e quantidade de bombeios. O cliente vê a programação da sua base e a janela calculada pelo banco. O administrador cria nova regra de janela com vigência futura. A Base Paulínia começa com 08:00–12:00 no fuso `America/Sao_Paulo`.

## Cenários de aceite

1. Dado dia de segunda a quinta, ao publicar, há exatamente uma data alvo D+1, um bombeio e modo `por_data`.
2. Dada sexta, o publicador escolhe uma ou mais datas entre sábado, domingo e segunda, distribui de um a três bombeios no total e escolhe `por_data` ou `total_periodo`.
3. Dado cliente de base A, vê programação de A, modo, datas, janela e situação `agendada`, `aberta` ou `encerrada`. Cliente de B e anônimo não leem A.
4. Dado gestor sem acesso à base ou operador, a publicação falha. Administrador sem MFA também falha; gestor não altera regra de janela.
5. Dada regra futura de 09:00–11:00, programação publicada para sua vigência congela essa janela. Programação anterior não é reescrita.
6. Repetir publicação idêntica devolve o mesmo ID. Alterar modo/datas da mesma base e dia é conflito, sem sobrescrever. Publicar após o fim da janela do próprio dia falha.
7. No instante exato da abertura a situação é `aberta`; no instante exato do fechamento é `encerrada`.
8. Em pedido de uma base com fuso diferente de Paulínia, envio e histórico exibem o horário do fuso congelado no pedido, identificado na interface. A fila interna usa o mesmo fuso para a hora do envio.

## Invariantes

- A hora oficial vem de `clock_timestamp()` no banco e do fuso da base. O navegador apenas apresenta.
- Programação publicada não pode ser alterada por `UPDATE` direto; uma correção operacional futura exige contrato e evento específicos.
- Nenhuma data alvo ou volume é inferido de feriados. O calendário básico vale até aprovação da regra de exceções.
- A janela e o modo aplicados ao pedido serão referências imutáveis nas fatias F5/F6.

## Contratos

`GET /api/v1/programacoes/atual?baseId=UUID` retorna `{programacao:null}` ou `{programacao:{id,baseId,dataEnvio,janelaInicio,janelaFim,fuso,modoVolume,estado,datas:[{dataAlvo,bombeios}],agora,situacao,abreEm,fechaEm}}`. `null` significa nenhuma programação publicada para o dia local; não significa janela aberta.

`POST /api/v1/admin/programacoes` recebe `{baseId,dataEnvio,modoVolume,datas:[{dataAlvo,bombeios}]}`. SQL valida calendário, papel, escopo, janela, concorrência e idempotência; `201` devolve a programação. `POST /api/v1/admin/regras-janela` recebe `{baseId,vigenciaDesde,horarioInicio,horarioFim}` e só aceita vigência futura. `GET` no mesmo endpoint lista até 30 regras da base para administrador com MFA. Erros `401` sem sessão, `403` sem autorização, `409` programação/regra conflitante, `422` entrada inválida e `503` banco indisponível. POST exige origem igual à aplicação.

## Dados e autorização

Migração aditiva `20261126000002_programacoes.sql`: adiciona `horario_inicio` a `regras_operacionais`, cria `programacoes` (janela/fuso/regra em snapshot) e `programacao_datas`. Apenas `authenticated` com RLS lê a própria base; nenhum papel recebe `INSERT/UPDATE/DELETE` nas tabelas. As funções `security definer` com `search_path` fixo validam papel, base e Auth no banco. Publicação e nova regra geram `eventos_administrativos` com ator e dados da mudança.

| Ator | Ler programação da base | Publicar | Criar regra futura |
| --- | --- | --- | --- |
| Anônimo | Não | Não | Não |
| Cliente vinculado | Sim, própria base | Não | Não |
| Enpulse leitura/operador | Sim, base concedida | Não | Não |
| Enpulse gestor | Sim, base concedida | Sim, base concedida | Não |
| Admin `aal1` | Não | Não | Não |
| Admin `aal2` | Sim | Sim | Sim |

## Experiência

Cliente vê datas e quantidade de bombeios, modo da sexta e contagem para o fechamento. Operação vê formulário de publicação com confirmação de datas; administrador vê regra de janela com vigência explícita. Estados sem programação, agendada, aberta, encerrada, indisponível e conflito devem ser distintos; o botão não transmite pedido quando não há janela aberta. Layout responsivo, foco visível e unidades textuais seguem o design system.

## Observabilidade e reversão

Eventos `programacao_publicada` e `regra_janela_criada` são append-only. Retry igual não duplica evento. Reversão do código mantém tabelas e programações; não apagar programação com pedidos relacionados. Antes de ativar no remoto, comparar estado existente e aplicar migração uma vez no projeto correto.

## Evidências

- Em 18/12/2026, um gestor de teste publicou pelo navegador um ciclo de sexta-feira na base isolada `E2E_20261218`, com três datas alvo, modo `por_data` e janela 08:00–12:00 em `America/Bogota`; cinco solicitantes de teste conseguiram enviar pedidos sem alterar a Base Paulínia.
- `node scripts/verify-programacoes.mjs`: passou localmente com PGlite, cobrindo papéis, RLS, idempotência, D+1/sexta, vigência da regra e limites exatos da janela.
- `pnpm exec tsc --noEmit`: execução pendente após integração de F4–F6 e portais.
- Pendentes: JWT/horário real do projeto de destino e piloto com usuário cliente e gestor.

## Decisões pendentes

- Feriados e exceção após fechamento: operação define antes do go-live. Até lá, não há reabertura automática.
- Correção de programação já publicada: operação define fluxo de versão/aviso; por ora, conflito evita alteração silenciosa.
- Datas e distribuição dos bombeios na sexta são escolhas explícitas do publicador, como decidido pelo solicitante.
