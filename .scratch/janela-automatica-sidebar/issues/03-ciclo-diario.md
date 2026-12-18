# 03: Ciclo diário automático

**What to build:** Cliente e operação consultam a janela sem publicação manual, com ciclo único por base, data e origem e passagem para o dia seguinte conforme a regra.

**Blocked by:** None (can start immediately).

**Status:** concluído

- [x] Ciclo criado de forma idempotente pelo banco na consulta autorizada.
- [x] Instantes de abertura e fechamento ficam gravados no ciclo.
- [x] Ciclos manuais antigos permanecem consultáveis.
