import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const migrationDir = new URL("../supabase/migrations/", import.meta.url);
const users = {
  a: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  b: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  manager: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  reader: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  admin: "55555555-5555-4555-8555-555555555555",
  admin2: "66666666-6666-4666-8666-666666666666",
  invitedInternal: "77777777-7777-4777-8777-777777777777",
  invitedClient: "88888888-8888-4888-8888-888888888888",
};

async function as(user, sql, aal = "aal1") {
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${user}'; set request.jwt.claims = '{"aal":"${aal}"}';`);
  try { return await db.query(sql); }
  finally { await db.exec("reset role; reset request.jwt.claim.sub; reset request.jwt.claims;"); }
}

async function main() {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key, email text,
      email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create function auth.jwt() returns jsonb language sql stable as $$
      select nullif(current_setting('request.jwt.claims', true), '')::jsonb
    $$;
    grant usage on schema auth to authenticated;
    grant execute on function auth.uid(), auth.jwt() to authenticated;
  `);
  for (const file of [
    "20261118000001_enpulse_bombeio_namespace.sql",
    "20261118000002_enpulse_bombeio_core.sql",
    "20261118000003_criar_pedido.sql",
    "20261118000004_operacao.sql",
    "20261118000005_exportacao.sql",
    "20261118000006_notificacoes.sql",
    "20261126000001_credenciamento.sql",
    "20261126000002_programacoes.sql",
    "20261126000003_pedidos_programados.sql",
  ]) {
    const sql = await readFile(new URL(file, migrationDir), "utf8");
    await db.exec(sql);
  }

  await db.exec(`
    insert into auth.users(id,email) values
      ('${users.a}','a@example.test'), ('${users.b}','b@example.test'),
      ('${users.manager}','gestor@example.test'), ('${users.reader}','leitura@example.test'),
      ('${users.admin}','admin@example.test'), ('${users.admin2}','admin2@example.test'),
      ('${users.invitedInternal}','novo-operador@example.test'),
      ('${users.invitedClient}','novo-cliente@example.test');
    update auth.users set email_confirmed_at = now()
      where id not in ('${users.invitedInternal}', '${users.invitedClient}');
    insert into enpulse_bombeio.clientes(cnpj,razao_social) values
      ('11111111000191','Cliente A'), ('22222222000191','Cliente B');
    insert into enpulse_bombeio.clientes_bases(cliente_id,base_id)
      select c.id,b.id from enpulse_bombeio.clientes c cross join enpulse_bombeio.bases b;
    insert into enpulse_bombeio.usuarios_cliente(user_id,cliente_id)
      select '${users.a}',id from enpulse_bombeio.clientes where razao_social='Cliente A';
    insert into enpulse_bombeio.usuarios_cliente(user_id,cliente_id)
      select '${users.b}',id from enpulse_bombeio.clientes where razao_social='Cliente B';
    insert into enpulse_bombeio.usuarios_enpulse(user_id,papel) values
      ('${users.manager}','gestor'), ('${users.reader}','leitura');
    insert into enpulse_bombeio.acessos_base(user_id,base_id)
      select ue.user_id,b.id from enpulse_bombeio.usuarios_enpulse ue
      cross join enpulse_bombeio.bases b;
  `);

  const { rows: [ids] } = await db.query(`
    select (select id from enpulse_bombeio.clientes where razao_social='Cliente A') as cliente_a,
      (select id from enpulse_bombeio.clientes where razao_social='Cliente B') as cliente_b,
      (select id from enpulse_bombeio.bases where codigo='PAULINIA') as base_id;
  `);
  const items = JSON.stringify([
    { produto_codigo: "GAS_A", volume_solicitado: "10.000", previsao_venda_d1: "2" },
    { produto_codigo: "S500_A", volume_solicitado: "0", previsao_venda_d1: "0" },
    { produto_codigo: "S10_A", volume_solicitado: "0", previsao_venda_d1: "0" },
  ]).replaceAll("'", "''");
  const key = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const submit = (client) => `select enpulse_bombeio.criar_pedido('${client}','${ids.base_id}','${key}','${items}'::jsonb,null) as pedido`;

  const ownClients = await as(users.a, "select razao_social from enpulse_bombeio.clientes order by razao_social");
  assert.deepEqual(ownClients.rows.map((row) => row.razao_social), ["Cliente A"]);
  await assert.rejects(() => as(users.a, submit(ids.cliente_b)), /autorizado/i);
  const { rows: [first] } = await as(users.a, submit(ids.cliente_a));
  const { rows: [retry] } = await as(users.a, submit(ids.cliente_a));
  assert.equal(first.pedido.id, retry.pedido.id, "tentativa repetida não cria outro pedido");
  const foreignOrders = await as(users.b, "select id from enpulse_bombeio.pedidos");
  assert.equal(foreignOrders.rows.length, 0, "cliente B não vê pedido de A");
  await assert.rejects(() => as(users.a,
    `insert into enpulse_bombeio.pedido_eventos(pedido_id,tipo,ator_id) values ('${first.pedido.id}','forjado','${users.a}')`), /permission denied/i);

  const oldKey = "11111111-1111-4111-8111-111111111111";
  const resendKey = "22222222-2222-4222-8222-222222222222";
  const { rows: [old] } = await as(users.a,
    `select enpulse_bombeio.criar_pedido('${ids.cliente_a}','${ids.base_id}','${oldKey}','${items}'::jsonb,null) as pedido`);
  const resend = `select enpulse_bombeio.criar_pedido('${ids.cliente_a}','${ids.base_id}',
    '${resendKey}','${items}'::jsonb,'${old.pedido.id}') as pedido`;
  const { rows: [newOrder] } = await as(users.a, resend);
  const { rows: [resendRetry] } = await as(users.a, resend);
  assert.equal(newOrder.pedido.id, resendRetry.pedido.id, "repetir reenvio devolve o mesmo protocolo");
  const { rows: [oldStatus] } = await db.query(`select status from enpulse_bombeio.pedidos where id='${old.pedido.id}'`);
  assert.equal(oldStatus.status, "substituido");
  await assert.rejects(() => as(users.manager,
    `select enpulse_bombeio.assumir_pedido('${old.pedido.id}',1)`), /alterado/i);
  await assert.rejects(() => as(users.b,
    `select enpulse_bombeio.criar_pedido('${ids.cliente_b}','${ids.base_id}',
      '33333333-3333-4333-8333-333333333333','${items}'::jsonb,'${newOrder.pedido.id}')`), /autorizado/i);

  await assert.rejects(() => as(users.reader,
    `select enpulse_bombeio.assumir_pedido('${first.pedido.id}',1)`), /autorizada/i);
  const { rows: [assumed] } = await as(users.manager,
    `select enpulse_bombeio.assumir_pedido('${first.pedido.id}',1) as pedido`);
  assert.equal(assumed.pedido.status, "em_analise");
  await assert.rejects(() => as(users.manager,
    `select enpulse_bombeio.assumir_pedido('${first.pedido.id}',1)`), /alterado/i);

  const confirmations = JSON.stringify([
    { produto_codigo: "GAS_A", volume_confirmado: "9" },
    { produto_codigo: "S500_A", volume_confirmado: "0" },
    { produto_codigo: "S10_A", volume_confirmado: "0" },
  ]).replaceAll("'", "''");
  await assert.rejects(() => as(users.manager,
    `select enpulse_bombeio.confirmar_pedido('${first.pedido.id}',2,'${confirmations}'::jsonb,null)`), /Motivo obrigatório/i);
  const { rows: [confirmed] } = await as(users.manager,
    `select enpulse_bombeio.confirmar_pedido('${first.pedido.id}',2,'${confirmations}'::jsonb,'Ajuste operacional') as pedido`);
  assert.equal(confirmed.pedido.status, "confirmado");
  const { rows: [audit] } = await db.query(`select count(*)::int as total from enpulse_bombeio.pedido_eventos where pedido_id='${first.pedido.id}'`);
  assert.equal(audit.total, 3, "recebimento, análise e confirmação têm evento");
  const { rows: [outbox] } = await db.query(`select count(*)::int as total from enpulse_bombeio.notificacoes_outbox`);
  assert.equal(outbox.total, 1, "confirmação cria notificação para o contato do cliente");
  await assert.rejects(() => as(users.a,
    `select enpulse_bombeio.exportar_pedidos(current_date,null)`), /não autorizada/i);
  const { rows: [exported] } = await as(users.manager,
    `select enpulse_bombeio.exportar_pedidos((now() at time zone 'America/Sao_Paulo')::date,null) as pedidos`);
  assert.equal(exported.pedidos.length, 3, "gestor exporta inclusive versões substituídas para auditoria");
  const { rows: [exportsAudit] } = await db.query("select quantidade from enpulse_bombeio.exportacoes");
  assert.equal(exportsAudit.quantidade, 3);
  await assert.rejects(() => as(users.manager,
    "select enpulse_bombeio.reservar_notificacoes(10)"), /permission denied/i);
  await db.exec("set role service_role");
  const { rows: [claimed] } = await db.query("select enpulse_bombeio.reservar_notificacoes(10) as notificacoes");
  assert.equal(claimed.notificacoes.length, 1);
  const { rows: [emptyClaim] } = await db.query("select enpulse_bombeio.reservar_notificacoes(10) as notificacoes");
  assert.equal(emptyClaim.notificacoes.length, 0, "reserva impede outro trabalhador de tomar o mesmo e-mail");
  await db.query(`update enpulse_bombeio.notificacoes_outbox set estado='enviada', enviada_em=now(), reserva_ate=null where id=${claimed.notificacoes[0].id}`);
  await db.exec("reset role");

  // Bootstrap ocorre uma única vez fora da API; dali em diante, só RPCs com
  // identidade de administrador e MFA podem gerir vínculos.
  await db.exec(`
    insert into enpulse_bombeio.usuarios_enpulse(user_id,email,papel)
      values ('${users.admin}','admin@example.test','administrador');
    insert into enpulse_bombeio.eventos_administrativos
      (tipo,origem,alvo_user_id,depois)
      values ('bootstrap_administrador','bootstrap','${users.admin}',
        '{"papel":"administrador"}'::jsonb);
  `);
  const { rows: [bootstrap] } = await db.query(`
    select origem,ator_id from enpulse_bombeio.eventos_administrativos
    where tipo='bootstrap_administrador'`);
  assert.equal(bootstrap.origem, "bootstrap");
  assert.equal(bootstrap.ator_id, null,
    "bootstrap não inventa um administrador anterior como ator");
  const { rows: [cnpjCheck] } = await db.query(`
    select enpulse_bombeio.cnpj_valido('12ABC34501DE35') as alfanumerico_valido,
      enpulse_bombeio.cnpj_valido('12ABC34501DE36') as alfanumerico_invalido,
      enpulse_bombeio.cnpj_valido('33333333000191') as numerico_valido,
      enpulse_bombeio.cnpj_valido('33333333000192') as numerico_invalido`);
  assert.deepEqual(cnpjCheck, {
    alfanumerico_valido: true,
    alfanumerico_invalido: false,
    numerico_valido: true,
    numerico_invalido: false,
  }, "o banco verifica também os dígitos do CNPJ alfanumérico");
  const createClient = `select enpulse_bombeio.admin_cadastrar_cliente(
    '33333333000191','Cliente C',array['${ids.base_id}']::uuid[]) as cliente`;
  await assert.rejects(() => as(users.admin, createClient), /não autorizada/i,
    "admin sem MFA não administra cadastros");
  await assert.rejects(() => as(users.manager, createClient, "aal2"), /não autorizada/i,
    "gestor com MFA continua sem papel de administração");
  await assert.rejects(() => as(users.admin,
    `select enpulse_bombeio.admin_cadastrar_cliente('33333333000192',
      'Cliente inválido',array['${ids.base_id}']::uuid[])`, "aal2"), /inválidos/i,
    "a Data API direta não aceita CNPJ com dígito inválido");
  await assert.rejects(() => as(users.admin,
    `select enpulse_bombeio.admin_salvar_integrante('${users.admin}',
      'admin@example.test','administrador',false,array[]::uuid[])`, "aal2"),
    /Último administrador/i);
  const { rows: [created] } = await as(users.admin, createClient, "aal2");
  const { rows: [createdRetry] } = await as(users.admin, createClient, "aal2");
  assert.equal(created.cliente.id, createdRetry.cliente.id,
    "retry de cadastro devolve o mesmo cliente");
  await assert.rejects(() => as(users.admin,
    `select enpulse_bombeio.admin_cadastrar_cliente('33333333000191',
      'Outro nome',array['${ids.base_id}']::uuid[])`, "aal2"), /já cadastrado/i);
  await assert.rejects(() => as(users.admin,
    `select enpulse_bombeio.admin_salvar_usuario_cliente('${users.invitedClient}',
      'email-errado@example.test','${created.cliente.id}','solicitante',true)`, "aal2"),
    /não conferem/i);
  const saveClientUser = (role, active) => `select enpulse_bombeio.admin_salvar_usuario_cliente(
    '${users.invitedClient}','novo-cliente@example.test','${created.cliente.id}',
    '${role}',${active}) as vinculo`;
  const { rows: [linked] } = await as(users.admin,
    saveClientUser("solicitante", true), "aal2");
  assert.equal(linked.vinculo.papel, "solicitante");
  await assert.rejects(() => as(users.invitedClient,
    "select enpulse_bombeio.registrar_aceite_convite()"), /não confirmado/i);
  await db.exec(`update auth.users set email_confirmed_at=now()
    where id='${users.invitedClient}'`);
  const { rows: [accepted] } = await as(users.invitedClient,
    "select enpulse_bombeio.registrar_aceite_convite() as total");
  assert.equal(accepted.total, 1, "primeiro login aceita convite correspondente");
  const { rows: [acceptedAgain] } = await as(users.invitedClient,
    "select enpulse_bombeio.registrar_aceite_convite() as total");
  assert.equal(acceptedAgain.total, 0, "aceite é idempotente");
  await db.exec(`update auth.users set email='cliente-atualizado@example.test'
    where id='${users.invitedClient}'`);
  const { rows: [updatedClientEmail] } = await as(users.admin,
    saveClientUser("solicitante", true), "aal2");
  assert.equal(updatedClientEmail.vinculo.email,
    "cliente-atualizado@example.test",
    "admin mantém controle após o cliente trocar o e-mail de autenticação");
  const { rows: [ownCompany] } = await as(users.invitedClient,
    "select count(*)::int as total from enpulse_bombeio.clientes");
  assert.equal(ownCompany.total, 1, "cliente convidado vê apenas a própria empresa");
  const { rows: [adminCompanies] } = await as(users.admin,
    "select count(*)::int as total from enpulse_bombeio.clientes", "aal2");
  assert.equal(adminCompanies.total, 3, "admin com MFA vê cadastros para gestão");
  const { rows: [adminEvents] } = await as(users.admin,
    "select count(*)::int as total from enpulse_bombeio.eventos_administrativos", "aal2");
  const { rows: [customerEvents] } = await as(users.a,
    "select count(*)::int as total from enpulse_bombeio.eventos_administrativos");
  const { rows: [managerEvents] } = await as(users.manager,
    "select count(*)::int as total from enpulse_bombeio.eventos_administrativos", "aal2");
  assert.ok(adminEvents.total > 0, "admin com MFA consulta a trilha");
  assert.equal(customerEvents.total + managerEvents.total, 0,
    "cliente e gestor não consultam eventos administrativos");
  const { rows: [adminWithoutMfa] } = await as(users.admin,
    "select count(*)::int as total from enpulse_bombeio.clientes");
  assert.equal(adminWithoutMfa.total, 0,
    "admin sem MFA não recebe a política administrativa de leitura");
  await as(users.admin,
    `select enpulse_bombeio.admin_salvar_usuario_cliente('${users.a}',
      'a@example.test','${created.cliente.id}','leitura',true)`, "aal2");
  const { rows: [confirmedLink] } = await db.query(`
    select estado from enpulse_bombeio.convites_acesso
    where tipo='cliente' and user_id='${users.a}'
      and cliente_id='${created.cliente.id}'`);
  assert.equal(confirmedLink.estado, "aceito",
    "segundo vínculo explícito de conta confirmada não fica como convite pendente");

  const saveInternal = (id, email, papel, active, bases = `array['${ids.base_id}']::uuid[]`) =>
    `select enpulse_bombeio.admin_salvar_integrante('${id}','${email}',
      '${papel}',${active},${bases}) as integrante`;
  await as(users.admin, saveInternal(users.admin2, "admin2@example.test",
    "administrador", true, "array[]::uuid[]"), "aal2");
  const { rows: [acceptedInternal] } = await db.query(`
    select estado from enpulse_bombeio.convites_acesso
    where tipo='interno' and user_id='${users.admin2}'`);
  assert.equal(acceptedInternal.estado, "aceito",
    "vínculo explícito de conta interna confirmada não espera novo convite");
  await db.exec(`update auth.users set email='admin2-atualizado@example.test'
    where id='${users.admin2}'`);
  const { rows: [updatedInternalEmail] } = await as(users.admin,
    saveInternal(users.admin2, "admin2@example.test", "administrador",
      true, "array[]::uuid[]"), "aal2");
  assert.equal(updatedInternalEmail.integrante.email,
    "admin2-atualizado@example.test",
    "admin mantém controle após integrante trocar o e-mail de autenticação");
  await assert.rejects(() => as(users.admin,
    `select enpulse_bombeio.admin_salvar_usuario_cliente('${users.admin2}',
      'admin2-atualizado@example.test','${created.cliente.id}',
      'solicitante',true)`, "aal2"), /já vinculada à equipe interna/i,
    "identidade interna ativa não vira solicitante por engano");
  await assert.rejects(() => as(users.admin,
    saveInternal(users.invitedClient, "cliente-atualizado@example.test", "operador", true), "aal2"),
    /já vinculada a cliente/i, "identidade de cliente não vira interna por engano");
  await as(users.admin, saveInternal(users.invitedInternal,
    "novo-operador@example.test", "operador", true), "aal2");
  const { rows: [pendingInternal] } = await db.query(`
    select id,estado from enpulse_bombeio.convites_acesso
    where tipo='interno' and user_id='${users.invitedInternal}'`);
  assert.equal(pendingInternal.estado, "pendente",
    "identidade nova aguarda confirmação de convite");
  const reserve = `select enpulse_bombeio.admin_reservar_reenvio_convite(
    ${pendingInternal.id}) as reserva`;
  await assert.rejects(() => as(users.admin, reserve), /não autorizada/i,
    "reserva de reenvio exige MFA");
  await assert.rejects(() => as(users.manager, reserve, "aal2"), /não autorizada/i,
    "gestor não pode reenviar convite interno");
  await assert.rejects(() => as(users.admin, reserve, "aal2"), /Aguarde 60 segundos/i,
    "cooldown impede reenvio imediato");
  await db.exec(`update enpulse_bombeio.convites_acesso
    set ultimo_envio_em = now() - interval '61 seconds'
    where id=${pendingInternal.id}`);
  const { rows: [reserved] } = await as(users.admin, reserve, "aal2");
  assert.equal(reserved.reserva.email, "novo-operador@example.test");
  assert.equal(reserved.reserva.user_id, users.invitedInternal);
  assert.equal(reserved.reserva.tipo, "interno");
  await assert.rejects(() => as(users.admin, reserve, "aal2"), /Aguarde 60 segundos/i,
    "reserva concorrente não inicia segundo envio");
  const { rows: [reserveAudit] } = await db.query(`
    select count(*)::int as total from enpulse_bombeio.eventos_administrativos
    where tipo='convite_reenvio_reservado' and alvo_user_id='${users.invitedInternal}'`);
  assert.equal(reserveAudit.total, 1,
    "reserva registra intenção, sem afirmar que o e-mail foi entregue");
  await assert.rejects(() => as(users.admin,
    `insert into enpulse_bombeio.usuarios_enpulse(user_id,papel)
      values ('${users.a}','administrador')`, "aal2"), /permission denied/i,
    "mesmo admin não escreve vínculos diretamente");
  const { rows: [internalRetryAudit] } = await db.query(`
    select count(*)::int as total from enpulse_bombeio.eventos_administrativos
    where tipo='integrante_salvo' and alvo_user_id='${users.invitedInternal}'`);
  await as(users.admin, saveInternal(users.invitedInternal,
    "novo-operador@example.test", "operador", true), "aal2");
  const { rows: [internalAfterRetryAudit] } = await db.query(`
    select count(*)::int as total from enpulse_bombeio.eventos_administrativos
    where tipo='integrante_salvo' and alvo_user_id='${users.invitedInternal}'`);
  assert.equal(internalRetryAudit.total, internalAfterRetryAudit.total,
    "retry idêntico não duplica evento administrativo");
  await as(users.admin, saveInternal(users.invitedInternal,
    "novo-operador@example.test", "operador", false), "aal2");
  await assert.rejects(() => as(users.admin, reserve, "aal2"),
    /não está pendente/i, "convite cancelado não pode ser reenviado");

  await as(users.admin, saveClientUser("leitura", true), "aal2");
  await assert.rejects(() => as(users.invitedClient,
    `select enpulse_bombeio.criar_pedido('${created.cliente.id}',
      '${ids.base_id}','44444444-4444-4444-8444-444444444444',
      '${items}'::jsonb,null)`), /não autorizado/i,
    "cliente somente leitura não envia pedido pela RPC");
  await as(users.admin, saveClientUser("solicitante", false), "aal2");
  await assert.rejects(() => as(users.invitedClient,
    `select enpulse_bombeio.criar_pedido('${created.cliente.id}',
      '${ids.base_id}','55555555-5555-4555-8555-555555555555',
      '${items}'::jsonb,null)`), /não autorizado/i,
    "vínculo revogado bloqueia sessão já existente");
  await as(users.admin, saveClientUser("solicitante", true), "aal2");
  await as(users.admin,
    `select enpulse_bombeio.admin_atualizar_cliente('${created.cliente.id}',
      false,array['${ids.base_id}']::uuid[])`, "aal2");
  const { rows: [suspendedCompany] } = await as(users.invitedClient,
    `select count(*)::int as total from enpulse_bombeio.clientes
      where id='${created.cliente.id}'`);
  assert.equal(suspendedCompany.total, 0,
    "empresa suspensa não aparece no portal do cliente");
  await assert.rejects(() => as(users.invitedClient,
    `select enpulse_bombeio.criar_pedido('${created.cliente.id}',
      '${ids.base_id}','66666666-6666-4666-8666-666666666666',
      '${items}'::jsonb,null)`), /não autorizado/i,
    "empresa suspensa não consegue enviar");

  await db.exec(await readFile(new URL("20261126000004_operacao_dados_e_marcos.sql", migrationDir), "utf8"));
  const { rows: [{ diaNaBase }] } = await db.query(
    "select (now() at time zone 'America/Sao_Paulo')::date::text as \"diaNaBase\"",
  );
  const snapshot = `select enpulse_bombeio.registrar_snapshot_operacional(
    '${ids.cliente_a}','${ids.base_id}','GAS_A',date '${diaNaBase}',
    24,3,7,'Relatorio manual',now(),null) as registro`;
  await assert.rejects(() => as(users.a, snapshot), /não autorizado/i,
    "cliente não registra dado operacional");
  await assert.rejects(() => as(users.manager,
    `select enpulse_bombeio.registrar_snapshot_operacional(
      '${ids.cliente_a}','${ids.base_id}','GAS_A',
      (now() at time zone 'America/Sao_Paulo')::date + 1,
      24,3,7,'Relatorio manual',now(),null)`), /Snapshot inválido/i,
    "snapshot futuro no fuso da base é recusado");
  const { rows: [registeredSnapshot] } = await as(users.manager, snapshot);
  assert.ok(registeredSnapshot.registro.id);
  assert.equal(registeredSnapshot.registro.data_referencia, diaNaBase,
    "snapshot válido usa a data local da base");
  const { rows: [clientSnapshotCount] } = await as(users.a,
    "select count(*)::int as total from enpulse_bombeio.snapshots_operacionais");
  const { rows: [managerSnapshotCount] } = await as(users.manager,
    "select count(*)::int as total from enpulse_bombeio.snapshots_operacionais");
  assert.equal(clientSnapshotCount.total, 0,
    "cliente não lê saldo e saída da análise interna");
  assert.equal(managerSnapshotCount.total, 1,
    "gestor da base lê snapshot com origem e coleta");
  await assert.rejects(() => as(users.manager,
    `select enpulse_bombeio.configurar_frescor('${ids.base_id}',12)`, "aal2"),
    /não autorizada/i, "gestor não altera parâmetro administrativo");
  await as(users.admin,
    `select enpulse_bombeio.configurar_frescor('${ids.base_id}',12)`, "aal2");
  const { rows: [freshness] } = await db.query(`select limite_frescor_horas
    from enpulse_bombeio.parametros_analise where base_id='${ids.base_id}'`);
  assert.equal(freshness.limite_frescor_horas, 12);

  const checkpoint = `select enpulse_bombeio.registrar_checkpoint_externo(
    '${first.pedido.id}','canal_cliente',now(),'Registro manual de teste') as marco`;
  await assert.rejects(() => as(users.a, checkpoint), /não autorizado/i,
    "cliente não afirma ação externa no banco");
  const { rows: [registeredCheckpoint] } = await as(users.manager, checkpoint);
  assert.ok(registeredCheckpoint.marco.id);
  const { rows: [clientCheckpointCount] } = await as(users.a,
    "select count(*)::int as total from enpulse_bombeio.checkpoints_externos");
  assert.equal(clientCheckpointCount.total, 0,
    "checkpoints externos permanecem na operação interna");

  const programmedId = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
  const programmedOrderId = "aaaaaaaa-2222-4222-8222-aaaaaaaaaaaa";
  const programmedItemId = "aaaaaaaa-3333-4333-8333-aaaaaaaaaaaa";
  await db.exec(`
    insert into enpulse_bombeio.programacoes
      (id,base_id,data_envio,regra_id,janela_inicio,janela_fim,fuso,
        modo_volume,payload_hash,publicado_por)
      select '${programmedId}','${ids.base_id}',current_date,id,
        '08:00','12:00','America/Sao_Paulo','por_data','teste-operacao',
        '${users.admin}' from enpulse_bombeio.regras_operacionais
      where base_id='${ids.base_id}' order by vigencia_desde desc limit 1;
    insert into enpulse_bombeio.programacao_datas(programacao_id,data_alvo,bombeios)
      values ('${programmedId}',current_date+1,1);
    insert into enpulse_bombeio.pedidos
      (id,protocolo,cliente_id,base_id,data_operacional,status,
        enviado_em,dentro_prazo,corte_aplicado,fuso_aplicado,regra_id,
        autor_id,chave_idempotencia,payload_hash,versao,programacao_id,
        modo_volume_aplicado,datas_alvo_aplicadas)
      select '${programmedOrderId}','PB-TESTE-PROGRAMADO','${ids.cliente_a}',
        '${ids.base_id}',current_date,'em_analise',now()-interval '10 minutes',
        true,'12:00','America/Sao_Paulo',id,'${users.a}',
        'aaaaaaaa-4444-4444-8444-aaaaaaaaaaaa','teste-operacao',2,
        '${programmedId}','por_data',jsonb_build_array(current_date+1)
      from enpulse_bombeio.regras_operacionais
      where base_id='${ids.base_id}' order by vigencia_desde desc limit 1;
    insert into enpulse_bombeio.pedido_itens
      (pedido_id,produto_id,produto_codigo,produto_nome,unidade,
        volume_solicitado,previsao_venda_d1)
      select '${programmedOrderId}',id,codigo,nome,unidade,10,null
      from enpulse_bombeio.produtos where codigo='GAS_A';
    insert into enpulse_bombeio.pedido_itens_programados
      (id,pedido_id,produto_id,produto_codigo,produto_nome,unidade,
        data_alvo,volume_solicitado,previsao_saida)
      select '${programmedItemId}','${programmedOrderId}',id,codigo,nome,
        unidade,current_date+1,10,null from enpulse_bombeio.produtos
      where codigo='GAS_A';
  `);
  await assert.rejects(() => as(users.manager,
    `select enpulse_bombeio.confirmar_pedido('${programmedOrderId}',2,
      '[{"produto_codigo":"GAS_A","volume_confirmado":"9"}]'::jsonb,
      'Ajuste')`), /decisão por data/i,
    "RPC agregada não confirma pedido programado omitindo data");
  await assert.rejects(() => as(users.manager,
    `select enpulse_bombeio.confirmar_pedido_programado('${programmedOrderId}',2,
      '[{"id":"${programmedItemId}","volume_confirmado":"9"}]'::jsonb,
      null)`), /Motivo obrigatório/i,
    "ajuste por data exige motivo comunicável");
  const { rows: [programmedDecision] } = await as(users.manager,
    `select enpulse_bombeio.confirmar_pedido_programado('${programmedOrderId}',2,
      '[{"id":"${programmedItemId}","volume_confirmado":"9"}]'::jsonb,
      'Saldo insuficiente') as decisao`);
  assert.equal(programmedDecision.decisao.status, "confirmado");
  const { rows: [decidedVolumes] } = await db.query(`
    select pi.volume_confirmado as por_data, agregado.volume_confirmado as total
    from enpulse_bombeio.pedido_itens_programados pi
    join enpulse_bombeio.pedido_itens agregado
      on agregado.pedido_id=pi.pedido_id and
        agregado.produto_codigo=pi.produto_codigo
    where pi.id='${programmedItemId}'`);
  assert.equal(Number(decidedVolumes.por_data), 9);
  assert.equal(Number(decidedVolumes.total), 9);

  await as(users.admin2, saveInternal(users.admin,
    "admin@example.test", "administrador", false, "array[]::uuid[]"), "aal2");
  await assert.rejects(() => as(users.admin, createClient, "aal2"),
    /não autorizada/i, "admin revogado perde permissão na sessão existente");
  await assert.rejects(() => as(users.admin2,
    saveInternal(users.admin2, "admin2@example.test", "administrador",
      false, "array[]::uuid[]"), "aal2"), /Último administrador/i,
    "segundo admin passa a ser o último e não pode remover-se");

  // Corrupção legada/manual: mesmo que dois vínculos ativos apareçam fora das
  // RPCs, políticas e funções precisam negar ambos os portais.
  await db.exec(`
    insert into enpulse_bombeio.usuarios_enpulse(user_id,email,papel)
      values ('${users.a}','a@example.test','operador');
    insert into enpulse_bombeio.acessos_base(user_id,base_id)
      values ('${users.a}','${ids.base_id}');
    insert into enpulse_bombeio.usuarios_cliente(user_id,cliente_id,email)
      values ('${users.admin2}','${ids.cliente_a}','admin2-atualizado@example.test');
  `);
  const { rows: conflictedClients } = await as(users.a,
    "select id from enpulse_bombeio.clientes");
  const { rows: conflictedBases } = await as(users.a,
    "select id from enpulse_bombeio.bases");
  const { rows: conflictedOrders } = await as(users.a,
    "select id from enpulse_bombeio.pedidos");
  assert.equal(conflictedClients.length + conflictedBases.length + conflictedOrders.length,
    0, "identidade com dois papéis ativos não consulta dados de negócio");
  await assert.rejects(() => as(users.a,
    `select enpulse_bombeio.criar_pedido('${ids.cliente_a}',
      '${ids.base_id}','99999999-9999-4999-8999-999999999999',
      '${items}'::jsonb,null)`), /autorizado|permission denied/i,
    "RPC legado fica revogado após a migração de operação");
  await assert.rejects(() => as(users.admin2, createClient, "aal2"),
    /não autorizada/i, "identidade admin em conflito não administra com MFA");

  console.log("Migrações e isolamento de clientes verificados localmente.");
  await db.close();
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
