# Plano — gestão simples de usuários do cliente

**Estado:** aprovado e implementado; validação final em andamento.
**Escopo:** bloco “Usuários do cliente” na administração de cada distribuidora.

## Decisões de produto

- Cada usuário ativo de cliente será **solicitante**: pode consultar e enviar pedidos das empresas às quais está vinculado. Os usuários hoje marcados “Somente leitura” serão convertidos para solicitantes; a mudança será auditada e sua contagem conferida antes e depois.
- A gestão visual não exibirá papéis. O vínculo entre pessoa e distribuidora continua obrigatório; as bases e os produtos vinculados à empresa continuam delimitando onde e o que ela pode pedir.
- A senha atual não é recuperável: o Supabase Auth guarda apenas um hash. “Visualizar senha” significa mostrar ou ocultar a **nova senha** durante a criação ou troca, e exibi-la uma vez após a confirmação para cópia e entrega. Nenhuma senha em texto será persistida em tabela, log ou histórico da interface.
- O administrador pode gerar uma senha ou informar uma nova senha ao criar ou trocar o acesso. O cliente continua podendo trocar a própria senha na área de conta.

## Experiência da tela

Dentro do cartão da distribuidora, a seção de usuários ocupa toda a largura abaixo das configurações de base e produto. O cabeçalho traz “Usuários”, contagem e botão primário “Adicionar usuário”. A listagem vira tabela simples:

| E-mail | Situação | Ações |
| --- | --- | --- |
| pessoa@empresa.com.br | Ativo ou suspenso | Trocar senha · Suspender/Reativar |

Sem coluna de papel, seletor de permissão ou formulário sempre aberto em cada cartão. A tabela tem busca local por e-mail, estado vazio claro e quebra para linhas em formato de cartão no celular. E-mails longos quebram sem gerar rolagem horizontal. Ações têm rótulos e confirmação quando alteram acesso.

**Adicionar usuário:** abre um painel/modal com e-mail e campo de senha. O administrador escolhe “Gerar senha” ou digita a nova senha; o botão de olho alterna visibilidade apenas do campo atual. Após salvar, a tela mostra e-mail, senha nova e botões “Copiar senha” e “Concluir”; ao concluir ou sair da página, esse valor desaparece. Contas já vinculadas à mesma empresa recebem mensagem para usar “Trocar senha”. Vinculação de conta de outra empresa e recuperação de cadastro incompleto ficam em “Opções avançadas” somente quando necessárias, preservando as validações atuais.

**Trocar senha:** abre modal contextual com e-mail e aviso de que a senha antiga deixará de aceitar novos logins. Permite senha gerada ou informada, confirmação da ação e visualização/cópia da nova senha uma vez após sucesso. Se o Auth confirmar a troca e a auditoria falhar, a interface informa que a senha já mudou, permite sua entrega e sinaliza a pendência de auditoria para reconciliação. Não trata uma alteração já efetivada como simples falha.

**Suspender/Reativar:** permanece por linha, com confirmação ao suspender. A tabela atualiza a linha afetada sem recarregar toda a página e mantém busca e posição.

## Contratos e dados

1. O resumo administrativo devolve usuários com `id`, `email`, `ativo` e empresa. A UI deixa de precisar de `papel` para renderizar a tabela; a autorização real continua no servidor e no schema `enpulse_bombeio`.
2. A criação sempre grava `papel = solicitante` no vínculo e rejeita qualquer papel enviado pelo navegador. Uma migração incremental converte vínculos existentes `leitura` para `solicitante`, registra a quantidade convertida e gera evento administrativo sem incluir senhas. A operação é idempotente e não altera integrantes internos da Enpulse.
3. A troca de senha reaproveita o provisionamento administrativo do Supabase Auth, validando administrador, origem, empresa, vínculo, estado ativo e identidade antes da mudança. A rota aceita modo `gerada` ou `definida`, valida a senha informada no servidor e responde com a nova senha somente quando o Auth confirma a mudança, com `Cache-Control: no-store` e sem registro em logs. A chave privilegiada permanece exclusiva do servidor. Como Auth e auditoria não compartilham transação, registrar a tentativa antes da chamada ao Auth, registrar o resultado depois e prever reconciliação quando o segundo registro falhar.
4. Contas vinculadas a mais de uma distribuidora compartilham a mesma senha; o modal identifica esse alcance antes da troca. A operação não altera os vínculos nem os pedidos de cada empresa.
5. O fluxo de criação existente preserva tratamento de e-mail repetido, conta preexistente e cadastro incompleto. A tela usa mensagens simples, enquanto o servidor conserva as checagens de identidade e isolamento.

## Critérios de aceite

- Administrador vê tabela legível em desktop e celular e encontra uma pessoa por e-mail; não há escolha de papel no fluxo comum.
- Novo usuário entra como solicitante e consegue abrir o portal e enviar pedido dentro da janela; usuário de outra empresa não vê seus dados.
- Usuário antes marcado como leitura passa a poder solicitar após a migração; contagens batem e a mudança consta na auditoria.
- Administrador gera ou define nova senha, alterna mostrar/ocultar, copia a senha emitida e não consegue recuperá-la após fechar o resultado. A senha antiga falha em novo login; a nova funciona.
- Usuário suspenso e empresa suspensa não recebem troca de senha operacional; ação de reativação continua disponível conforme regra atual.
- Anônimo, operador, gestor e solicitante não podem chamar as rotas administrativas. Respostas e logs nunca incluem senha atual, hash ou segredo de serviço.
- `pnpm test`, tipos, build, verificações de RLS e navegação real nos dois portais passam antes da publicação.

## Entregas verificáveis — divisão proposta

| Nº | Título | Bloqueado por | O que entrega |
| --- | --- | --- | --- |
| 01 | Tabela simples de usuários da distribuidora | Nenhum | Administrador consulta, busca e suspende/reativa pessoas sem seletor de papel, em desktop e celular. |
| 02 | Cadastro de solicitante com senha visível na emissão | 01 | Administrador cria ou vincula pessoa pelo fluxo compacto; nova senha gerada ou definida aparece uma vez para entrega. |
| 03 | Troca administrativa de senha | 01 | Administrador troca a senha de um usuário existente, vê/copia a nova uma vez e recebe erro confiável quando a troca falha. |
| 04 | Conversão dos acessos de leitura | 02 | Todos os usuários de cliente tornam-se solicitantes, com migração auditável e isolamento preservado. |
| 05 | Aceite e publicação | 01–04 | Fluxos completos verificados com perfis reais de teste, build e deploy conferidos. |

Os tickets aprovados estão em `.scratch/usuarios-cliente-simples/issues/`. Nenhum ticket foi publicado em rastreador externo.
