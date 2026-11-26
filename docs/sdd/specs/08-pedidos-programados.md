# 08 — Pedido por programação e reenvio versionado

**Estado:** implementação local; integração real com Auth/Supabase e publicação pendentes.

**Dependências:** [credenciamento](06-credenciamento-administrativo.md) e [programação oficial](07-programacao-e-janela.md). O pedido antigo descrito em [02](02-pedido-e-reenvio.md) segue legível como legado durante o corte.

## Resultado e atores

O solicitante autenticado escolhe a distribuidora autorizada e uma programação publicada. No modo `por_data`, informa volume e previsão por produto e data alvo; no modo `total_periodo`, informa o total por produto sem distribuição automática entre as datas. Recebe protocolo e vê a versão enviada. Um reenvio deliberado cria outro protocolo e preserva o pedido anterior.

## Cenários de aceite

1. Dada programação aberta e cliente autorizado como `solicitante`, o envio com três produtos e todas as datas publicadas cria um pedido, itens imutáveis, snapshot de modo/janela e evento na mesma transação.
2. `previsao_saida: null` permanece nula; `"0"` é zero declarado. O agregado de compatibilidade também mantém nulo quando todas as previsões de um produto estão ausentes.
3. Modo `por_data` exige uma linha por produto e data publicada. Modo `total_periodo` exige uma linha por produto com `data_alvo: null`; a plataforma não inventa alocação diária.
4. A repetição com mesma chave e payload devolve o mesmo protocolo, inclusive após o corte. Chave reutilizada com outro payload recebe conflito sem criar ou alterar pedido.
5. Outro envio sem referência explícita ao anterior recebe conflito. O reenvio, ainda dentro da janela e antes da análise, cria nova versão, marca a anterior como substituída e registra os dois eventos.
6. No instante de fechamento e após ele, um pedido novo é recusado. Pedido já em análise ou decidido não pode ser reenviado até a Enpulse decidir a política dessa exceção.
7. Cliente B não consulta pedido ou item de A; integrante de base autorizada consulta para análise. Cliente não faz `INSERT/UPDATE/DELETE` diretamente nas tabelas.
8. Volume inválido, negativo, acima do limite, mais de três casas, produto/data repetidos, data fora da programação, todos os volumes solicitados zero e previsão omitida sem `null` explícito recebem `422` sem gravação parcial.

## Contrato

`POST /api/v2/pedidos` e `POST /api/v2/pedidos/{id}/reenvios` exigem sessão de solicitante, mesma origem e header `Idempotency-Key` UUID. O corpo é:

```json
{
  "programacao_id": "uuid",
  "cliente_id": "uuid",
  "itens": [{
    "produto_codigo": "GAS_A",
    "data_alvo": "2026-11-27",
    "volume_solicitado": "10.000",
    "previsao_saida": null,
    "justificativa_saida_extraordinaria": null
  }]
}
```

`data_alvo` é `null` no modo total. `previsao_saida` é obrigatoriamente uma string decimal ou `null`. O servidor valida forma e tamanho; a função `criar_pedido_programado` valida escopo, catálogo, modo, matriz completa, limite, janela oficial e idempotência. O retorno contém `pedido` com `id`, `protocolo`, `programacaoId`, `dataEnvio`, `enviadoEm`, `modoVolume`, `datasAlvo` e `status`. `GET /api/v2/pedidos?clienteId=...` lista os últimos 50 registros autorizados; `GET /api/v2/pedidos/{id}` devolve linhas por produto/data e vínculo entre versões. A RLS esconde existência de pedido de outro cliente.

Erros: `401` sem sessão, `403` sem vínculo/papel/origem, `409` duplicidade ou reenvio inválido, `422` entrada ou janela inválida, `503` falha de consulta/gravação. Nenhuma resposta contém token, senha ou outro cliente.

## Dados, invariantes e reversão

A migração aditiva `20261126000003_pedidos_programados.sql` associa `pedidos.programacao_id` e congela `modo_volume_aplicado`. `pedido_itens_programados` guarda cada linha por data ou período, previsão opcional e justificativa de saída extraordinária. A tabela antiga `pedido_itens` recebe agregados por produto para compatibilidade temporária, sem substituir as linhas originais. Uma restrição única impede dois pedidos vigentes para o mesmo cliente/programação. A função serializa solicitantes da mesma empresa e escreve protocolo, linhas e eventos numa transação.

O endpoint v1 e o formulário legado continuam presentes durante a expansão. O corte de tráfego, importação histórica, desativação da escrita antiga e rollback seguem F12; não se apagam pedidos já enviados. Se a migração for aplicada antes do código novo, o fluxo antigo continua disponível, mas não usa a nova regra de janela, portanto o corte exige validação e coordenação operacional.

## Evidência e pendências

`node scripts/verify-pedidos-programados.mjs` aplica migrações num Postgres isolado (PGlite) e verifica autorização cliente A/B, previsões nulas/zero, idempotência, conflito, reenvio, bloqueio após corte, modo total e RLS de itens. `pnpm exec tsc --noEmit` valida os contratos HTTP. Pendente: teste com JWT/Auth reais, concorrência entre duas sessões HTTP, horário exatamente na borda em ambiente alvo e UI desktop/celular. O projeto remoto ainda não foi identificado/acessado nesta sessão.

**Decisões abertas:** reenvio após início da análise, feriados/exceção fora da janela e distribuição do total da sexta entre os bombeios. Até aprovação, o servidor bloqueia essas alterações e não faz alocação implícita.
