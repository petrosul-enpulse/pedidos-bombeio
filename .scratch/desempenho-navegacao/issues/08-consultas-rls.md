# 08: Ajustar consultas e políticas quando comprovado

**What to build:** reduzir viagens e corrigir somente consultas ou políticas cuja latência apareça nas medidas, preservando o isolamento de clientes.

**Blocked by:** 01: Medir a jornada de navegação e a rota afetada entre 03 e 07.

**Status:** em validação

- [x] Nome do cliente incorporado à consulta da fila, eliminando leitura sequencial.
- [x] Detalhe passou a ler pedido e relações em uma consulta principal; duas transições locais ficaram em 1,4 s e 1,9 s.
- [x] Estatísticas atuais indicam que consultas típicas não explicam sozinhas a espera de vários segundos.
- [ ] Antes de uma migração RLS, obter EXPLAIN, comparação e matriz de isolamento.
