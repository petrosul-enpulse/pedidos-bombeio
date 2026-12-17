# Banco da plataforma Enpulse

O banco novo é construído exclusivamente pelos arquivos de `migrations/`, em ordem crescente. O schema de negócio é `enpulse_bombeio`. O arquivo `schema.sql` descreve o MVP legado em `public` e não deve ser aplicado na plataforma nova.

`config.jsonc` descreve o ambiente local na porta 3100, com cadastro público fechado e confirmação de e-mail. Ele não contém credenciais nem substitui as configurações de Auth e Data API do projeto remoto.

Antes de `db push --remote`, confirme a organização e a project ref, inventarie migrações e dados existentes, valide o backup quando houver estado anterior e rode os testes locais. Use a [sequência de ativação](../docs/plataforma/ATIVACAO.md) para expor o schema e testar RLS com JWTs reais. Não grave PAT, senha do banco, service role nem código interno neste diretório.
