# 04: Envio no ciclo vigente

**What to build:** Solicitante envia pedido apenas dentro da janela oficial e recebe protocolo, inclusive quando o próximo dia foi liberado após o corte.

**Blocked by:** 03: Ciclo diário automático.

**Status:** concluído em teste de banco; aceite visual do cliente pendente

- [x] Banco valida abertura, fechamento, acesso à base e idempotência na transação.
- [x] Formulário mostra data operacional e preserva rascunho após rejeição.
- [ ] Teste visual com sessão de cliente real.
