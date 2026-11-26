# Runbook de importação do histórico e corte de tráfego

**Estado local em 26/11/2026:** migração e ferramentas prontas; o formulário e as rotas públicas antigas foram retirados do código local. Nenhum dado remoto foi importado ou apagado por essa remoção. Uma implantação anterior pode continuar recebendo pedidos; verifique seu tráfego antes da publicação e execute este runbook depois de confirmar o projeto Supabase de produção, o backup restaurável e a janela aprovada pela Enpulse.

## 1. Identificar origem e destino

Registre em uma mudança operacional os dois *project refs*, responsáveis, ambiente, janela, commit do código e versão das migrações. A origem esperada é `public.pedidos_bombeio` com `public.config_bombeio`; o destino é `enpulse_bombeio`. Eles podem estar no mesmo projeto ou em projetos diferentes. Não infira o projeto de produção pelo nome da conexão customizada.

Consultas somente de leitura na **origem**:

```sql
select to_regclass('public.pedidos_bombeio') as tabela,
       to_regclass('public.config_bombeio') as configuracao;

-- Executar as próximas consultas somente se as tabelas existirem.
select count(*) as linhas from public.pedidos_bombeio;

select id, horario_corte, fuso from public.config_bombeio where id = 1;

select min(criado_em), max(criado_em), count(distinct cnpj) as clientes
from public.pedidos_bombeio;
```

Na **destinação**, confirme `enpulse_bombeio.clientes`, `bases`, `regras_operacionais`, `pedidos`, `pedido_itens`, `pedido_eventos` e `migracao_legado`. Se a tabela de origem não existir, registre a ausência; não crie histórico fictício. Não aplique a importação em um projeto escolhido por conveniência.

## 2. Backup e ensaio

Faça snapshot/backup consistente da origem e do destino, ou confirme a política de recuperação do Supabase e realize uma restauração de ensaio em ambiente isolado. Registre o horário e o ponto de restauração. Ensaie a migração com cópia anonimizada que preserve vínculos e volumes. Verifique a restauração antes de qualquer importação real. Não compartilhe token, string de conexão ou arquivo com CNPJ no chat, no GitHub ou nos logs.

Confira se houve mudanças históricas de corte ou fuso. O legado armazena o resultado `dentro_prazo`, mas não a versão da configuração por linha. Se não houver evidência de configurações passadas, registre a incerteza; não apresente `corte_aplicado`/`fuso_aplicado` como fatos históricos. O valor original de `dentro_prazo` é preservado independentemente dessa escolha.

## 3. Exportar com leitura apenas

Salve o valor JSON da consulta abaixo em um arquivo **fora do repositório**, por exemplo em uma pasta local de migração com acesso restrito. Exporte após o congelamento de escrita para a conferência final. O ID é convertido em texto para evitar perda de precisão em JavaScript.

```sql
select coalesce(jsonb_agg(
  (to_jsonb(p) - 'user_agent') || jsonb_build_object('id', p.id::text)
  order by p.id
), '[]'::jsonb) as historico_json
from public.pedidos_bombeio p;
```

Exporte os CNPJs já credenciados no **destino** também como um array JSON separado:

```sql
select coalesce(jsonb_agg(cnpj order by cnpj), '[]'::jsonb) as clientes_json
from enpulse_bombeio.clientes;
```

Se o conjunto for grande demais para o SQL Editor, faça exportação paginada por `id` em snapshot consistente e una os arrays sem duplicação. Guarde contagem, menor/maior ID, horário da extração e SHA-256 do arquivo. O arquivo não deve incluir `user_agent` nem credenciais.

## 4. Conferência prévia e mapeamento

```powershell
node scripts/legacy-reconcile.mjs --legacy C:\migracao-segura\origem.json --clients C:\migracao-segura\clientes.json --report C:\migracao-segura\preflight.json
node scripts/legacy-prepare-batches.mjs --legacy C:\migracao-segura\origem.json --out-dir C:\migracao-segura\lotes
```

O primeiro comando não se conecta ao banco. Ele valida IDs, campos e volumes, mostra somatórios dos seis valores e identifica clientes ausentes pelo ID do pedido, sem imprimir CNPJ. Resolva todos os CNPJs ausentes em `enpulse_bombeio.clientes` com validação de titularidade pela operação Enpulse. A importação não cria acesso de cliente nem e-mail. O segundo comando cria arquivos de até 100 linhas, remove campos extras como `user_agent` e grava um manifesto com SHA-256. Ele recusa gravar arquivos dentro do repositório e não sobrescreve lotes existentes.

Defina a base e a regra do lote com evidência:

```sql
select b.id as base_id, b.codigo, b.fuso,
       r.id as regra_id, r.vigencia_desde, r.horario_corte
from enpulse_bombeio.bases b
join enpulse_bombeio.regras_operacionais r on r.base_id = b.id
where b.codigo = 'PAULINIA'
order by r.vigencia_desde;
```

O formulário legado era da Base Paulínia. Se aparecerem outras bases ou dados divergentes, interrompa e corrija o mapeamento. Uma única regra técnica pode ser usada como referência para registros históricos; isso não prova que a mesma janela vigorou em todas as datas. O `data_pedido` antigo é data de **envio**; ele não informa as datas alvo da programação nova.

## 5. Aplicar migração e importar em homologação

Aplique as migrações anteriores na ordem do diretório e então `20261126000006_importacao_legado.sql` no ambiente de homologação. A 00006 apenas adiciona colunas e a função de importação; não toca `public`. Use uma identidade de serviço restrita e temporária para a chamada da função. Não coloque a chave no terminal compartilhado, no repositório ou em variáveis públicas do navegador.

Para cada arquivo do manifesto, envie o **array JSON** à função abaixo; mantenha sempre o mesmo literal de origem. Uma chamada é uma transação. O resultado contém `importados` e `ignorados`.

```sql
select enpulse_bombeio.importar_legado_lote(
  'public.pedidos_bombeio',
  '<base_id>'::uuid,
  '<regra_id>'::uuid,
  '12:00'::time,
  'America/Sao_Paulo',
  '<conteudo-do-lote-json>'::jsonb
);
```

Os valores de corte e fuso do exemplo devem ser substituídos pelo conjunto aprovado. Repetir um lote idêntico retorna suas linhas como `ignorados`; repetir um ID com conteúdo alterado produz erro e exige análise. Não edite a linha importada para “corrigir” diferenças sem preservar evidência e decidir a origem da verdade.

## 6. Exportar destino e reconciliar

Salve o valor de `historico_importado_json` fora do repositório. A consulta cobre apenas a origem estável escolhida acima:

```sql
select coalesce(jsonb_agg(jsonb_build_object(
  'id_antigo', m.id_antigo::text,
  'pedido_id', p.id,
  'origem_sistema', p.origem_sistema,
  'cnpj', c.cnpj,
  'criado_em', p.enviado_em,
  'data_pedido', p.data_envio_legado,
  'hora_envio_local', e.dados->>'hora_envio_local',
  'dentro_prazo', p.dentro_prazo,
  'status', p.status,
  'status_original', e.dados->>'status_original',
  'origem', e.dados->>'origem_formulario',
  'gas_a_bombeio', i.gas_a_bombeio,
  'gas_a_previsao_venda', i.gas_a_previsao_venda,
  's500_a_bombeio', i.s500_a_bombeio,
  's500_a_previsao_venda', i.s500_a_previsao_venda,
  's10_a_bombeio', i.s10_a_bombeio,
  's10_a_previsao_venda', i.s10_a_previsao_venda
) order by m.id_antigo), '[]'::jsonb) as historico_importado_json
from enpulse_bombeio.migracao_legado m
join enpulse_bombeio.pedidos p on p.id = m.pedido_id
join enpulse_bombeio.clientes c on c.id = p.cliente_id
join enpulse_bombeio.pedido_eventos e on e.pedido_id = p.id
  and e.tipo = 'historico_legado_importado'
left join lateral (
  select
    sum(volume_solicitado) filter (where produto_codigo = 'GAS_A') as gas_a_bombeio,
    sum(previsao_venda_d1) filter (where produto_codigo = 'GAS_A') as gas_a_previsao_venda,
    sum(volume_solicitado) filter (where produto_codigo = 'S500_A') as s500_a_bombeio,
    sum(previsao_venda_d1) filter (where produto_codigo = 'S500_A') as s500_a_previsao_venda,
    sum(volume_solicitado) filter (where produto_codigo = 'S10_A') as s10_a_bombeio,
    sum(previsao_venda_d1) filter (where produto_codigo = 'S10_A') as s10_a_previsao_venda
  from enpulse_bombeio.pedido_itens pi where pi.pedido_id = p.id
) i on true
where m.origem = 'public.pedidos_bombeio';
```

```powershell
node scripts/legacy-reconcile.mjs --legacy C:\migracao-segura\origem.json --clients C:\migracao-segura\clientes.json --imported C:\migracao-segura\destino.json --report C:\migracao-segura\conciliacao.json
```

O corte só pode seguir com `conciliado: true`, zero problemas, mesma contagem de linhas, seis somatórios iguais e inspeção dos últimos envios por CNPJ/dia. Confira também pedidos com status `ajustado`, volumes zero, horários próximos ao corte e IDs extremos. Teste na aplicação cliente A, cliente B e integrante da base, incluindo ausência de vazamento entre clientes. Pedidos `confirmado` do legado **não** possuem `volume_confirmado` comprovado.

## 7. Publicação e corte de tráfego

Após homologação, execute a mesma sequência na produção com backup renovado. Se a versão implantada ainda aceita envios antigos, congele essa escrita em uma janela controlada e reconcilie a extração final; isso evita perder pedidos feitos entre ensaio e corte. Valide login, nova solicitação, visão interna, relatórios e isolamento RLS **antes de publicar** a versão sem o endpoint anônimo. A migração 00006 prepara a importação e não altera rotas nem `public`.

Observe falhas de autenticação, pedidos por base, envios novos, erros de importação e divergências de volume durante a janela combinada. O código atual não oferece fallback para o formulário antigo. Se a reconciliação ou o novo fluxo falhar, interrompa a publicação e use o plano de restauração aprovado; preserve os pedidos novos para reconciliação. Preserve também o manifesto, os relatórios e a aprovação do corte.

## Limites atuais

Esta preparação foi testada com dados sintéticos locais. Sem acesso confirmado ao projeto Supabase de produção, exportação da origem, backup restaurável e aprovação da janela, não é possível afirmar quantas linhas existem nem executar ou comprovar a importação real. A retirada das rotas do repositório não demonstra o estado da versão implantada nem apaga dados da origem.
