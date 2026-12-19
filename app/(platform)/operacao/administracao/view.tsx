"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent, type KeyboardEvent } from "react";
import { ProdutosCliente } from "./produtos-cliente";

type Papel = "leitura" | "operador" | "gestor" | "administrador";
type Convite = { id: number; estado: "pendente" | "aceito" | "cancelado"; ultimoEnvioEm: string } | null;
type Base = { id: string; nome: string };
type Integrante = { id: string; email: string; papel: Papel; ativo: boolean; baseIds: string[]; convite: Convite };
type UsuarioCliente = { id: string; email: string; ativo: boolean };
type Cliente = {
  id: string;
  cnpj: string;
  razaoSocial: string;
  ativo: boolean;
  baseIds: string[];
  usuarios: UsuarioCliente[];
};
type EventoAdministrativo = { id: number; tipo: string; criadoEm: string; ator: string; alvo: string | null; cliente: string | null };
export type Overview = { integrantes: Integrante[]; clientes: Cliente[]; bases: Base[]; eventos: EventoAdministrativo[] };

const eventLabels: Record<string, string> = {
  bootstrap_administrador: "Administrador inicial configurado",
  cliente_criado: "Distribuidora cadastrada",
  cliente_atualizado: "Distribuidora atualizada",
  integrante_salvo: "Acesso interno alterado",
  senha_interna_redefinida: "Senha de integrante redefinida",
  usuario_cliente_salvo: "Acesso de cliente alterado",
  senha_cliente_redefinida: "Senha de cliente redefinida",
  senha_cliente_tentativa: "Troca de senha de cliente iniciada",
  usuarios_cliente_convertidos: "Usuários de cliente convertidos para solicitantes",
  convite_reenvio_reservado: "Reenvio de convite solicitado",
  produtos_cliente_configurados: "Produtos da distribuidora atualizados",
  credencial_cliente_preparada: "Credencial de cliente preparada",
  credencial_cliente_pendente: "Credencial temporária entregue",
  credencial_cliente_falha: "Falha no credenciamento do cliente",
  credencial_cliente_reemitida: "Credencial temporária reemitida",
};

const papeis: { value: Papel; label: string; description: string }[] = [
  { value: "leitura", label: "Leitura", description: "Consulta as bases concedidas" },
  { value: "operador", label: "Operador", description: "Acompanha e analisa pedidos" },
  { value: "gestor", label: "Gestor", description: "Decide e confirma volumes" },
  { value: "administrador", label: "Administrador", description: "Gerencia acessos e regras" },
];

function displayError(value: unknown): string {
  if (typeof value === "object" && value !== null) {
    const body = value as Record<string, unknown>;
    if (typeof body.mensagem === "string" && body.mensagem.trim()) return body.mensagem;
    if (typeof body.message === "string" && body.message.trim()) return body.message;
  }
  return "Não foi possível concluir a operação. Tente novamente.";
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    cache: "no-store",
    headers: { ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers },
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const fallback = response.status === 429 ? "Aguarde antes de reenviar este convite."
      : response.status === 409 ? "Este convite não está mais pendente. Atualize a lista."
        : displayError(body);
    throw new Error(displayError(body) === "Não foi possível concluir a operação. Tente novamente." ? fallback : displayError(body));
  }
  return body as T;
}

function BaseSelector({ bases, selected, onChange, idPrefix }: {
  bases: Base[];
  selected: string[];
  onChange: (ids: string[]) => void;
  idPrefix: string;
}) {
  if (bases.length === 0) return <p className="adm-muted">Nenhuma base cadastrada.</p>;
  return <fieldset className="adm-base-selector">
    <legend>Bases autorizadas</legend>
    <div className="adm-checkbox-grid">{bases.map((base) => {
      const inputId = `${idPrefix}-${base.id}`;
      return <label key={base.id} htmlFor={inputId} className="adm-checkbox">
        <input id={inputId} type="checkbox" checked={selected.includes(base.id)} onChange={(event) => {
          onChange(event.target.checked ? [...selected, base.id] : selected.filter((id) => id !== base.id));
        }} />
        <span>{base.nome}</span>
      </label>;
    })}</div>
  </fieldset>;
}

function Status({ active }: { active: boolean }) {
  return <span className={active ? "adm-status adm-status-active" : "adm-status adm-status-inactive"}>{active ? "Ativo" : "Suspenso"}</span>;
}

function ConviteStatus({ convite, busy, onResend }: { convite: Convite; busy: boolean; onResend: (id: number) => Promise<boolean> }) {
  if (!convite) return null;
  const date = new Date(convite.ultimoEnvioEm);
  const sentAt = Number.isNaN(date.getTime()) ? null : new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(date);
  const label = convite.estado === "pendente" ? "Convite pendente" : convite.estado === "aceito" ? "Convite aceito" : "Convite cancelado";
  return <div className="adm-invitation">
    <span className={`adm-invitation-state adm-invitation-${convite.estado}`}>{label}</span>
    {sentAt && <small>Último envio: {sentAt}</small>}
    {convite.estado === "pendente" && <button type="button" className="adm-text-button" disabled={busy} onClick={() => void onResend(convite.id)}>{busy ? "Aguarde..." : "Reenviar convite"}</button>}
  </div>;
}

function Summary({ data }: { data: Overview }) {
  const activeClients = data.clientes.filter((client) => client.ativo).length;
  const activePeople = data.integrantes.filter((person) => person.ativo).length;
  const activeCustomerUsers = new Set(data.clientes.filter((client) => client.ativo).flatMap((client) => client.usuarios).filter((person) => person.ativo).map((person) => person.id)).size;
  return <div className="adm-summary" aria-label="Resumo de acessos">
    <div><span>Distribuidoras ativas</span><strong>{activeClients}</strong></div>
    <div><span>Integrantes ativos</span><strong>{activePeople}</strong></div>
    <div><span>Solicitantes ativos</span><strong>{activeCustomerUsers}</strong></div>
  </div>;
}

function RecentEvents({ events }: { events: EventoAdministrativo[] }) {
  return <section id="historico-administrativo" className="adm-section" aria-labelledby="adm-audit-title">
    <div className="adm-section-title"><div><span className="platform-kicker">Rastreabilidade</span><h2 id="adm-audit-title">Eventos administrativos recentes</h2><p>Últimas 50 alterações de cadastros e acessos, com autor e horário oficial.</p></div><span className="adm-count">{events.length} evento(s)</span></div>
    {events.length ? <ol className="adm-audit-list">{events.map((event) => {
      const date = new Date(event.criadoEm);
      const when = Number.isNaN(date.getTime()) ? "Horário indisponível" : new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
      }).format(date);
      return <li key={event.id}>
        <div><strong>{eventLabels[event.tipo] ?? "Ação administrativa registrada"}</strong><p><span>Por {event.ator}</span>{event.alvo && <span> · Pessoa: {event.alvo}</span>}{event.cliente && <span> · Distribuidora: {event.cliente}</span>}</p></div>
        <time dateTime={event.criadoEm}>{when}</time>
      </li>;
    })}</ol> : <div className="platform-card adm-empty"><p>Nenhum evento administrativo registrado até agora.</p></div>}
  </section>;
}

function InviteIntegrante({ bases, busy, onInvite }: {
  bases: Base[];
  busy: boolean;
  onInvite: (email: string, papel: Papel, baseIds: string[], vincularExistente: boolean) => Promise<boolean>;
}) {
  const [email, setEmail] = useState("");
  const [papel, setPapel] = useState<Papel>("operador");
  const [baseIds, setBaseIds] = useState<string[]>([]);
  const [vincularExistente, setVincularExistente] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (papel !== "administrador" && baseIds.length === 0) return;
    if (vincularExistente && !window.confirm(`Vincular a conta existente ${email} à equipe Enpulse? Confirme que a identidade e a autorização foram verificadas.`)) return;
    if (papel === "administrador" && !window.confirm(`Conceder acesso global de administrador a ${email}? Esta pessoa poderá administrar usuários e distribuidoras.`)) return;
    if (!await onInvite(email.trim().toLowerCase(), papel, papel === "administrador" ? [] : baseIds, vincularExistente)) return;
    setEmail("");
    setPapel("operador");
    setBaseIds([]);
    setVincularExistente(false);
  }
  return <section className="platform-card adm-create-card" aria-labelledby="adm-invite-title">
    <div className="adm-card-head"><span className="adm-step">01</span><div><h3 id="adm-invite-title">Criar acesso interno</h3><p>A plataforma gera uma senha inicial para entrega direta ao integrante.</p></div></div>
    <form onSubmit={submit} className="adm-form">
      <div className="adm-form-row">
        <div className="platform-field"><label htmlFor="adm-internal-email">E-mail corporativo</label><input id="adm-internal-email" type="email" autoComplete="off" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="nome@empresa.com" /></div>
        <div className="platform-field"><label htmlFor="adm-internal-role">Papel</label><select id="adm-internal-role" value={papel} onChange={(event) => setPapel(event.target.value as Papel)}>{papeis.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></div>
      </div>
      <p className="adm-role-description">{papeis.find((item) => item.value === papel)?.description}</p>
      {papel === "administrador" ? <p className="adm-note">Administradores têm acesso global. Cadastre apenas uma pessoa autorizada pela Enpulse.</p> : <BaseSelector bases={bases} selected={baseIds} onChange={setBaseIds} idPrefix="invite-internal" />}
      {papel !== "administrador" && baseIds.length === 0 && <p className="adm-hint">Selecione ao menos uma base para criar o acesso.</p>}
      <label className="adm-checkbox adm-existing-account" htmlFor="adm-internal-existing"><input id="adm-internal-existing" type="checkbox" checked={vincularExistente} onChange={(event) => setVincularExistente(event.target.checked)} /><span>Vincular conta existente</span></label>
      {vincularExistente && <p className="adm-hint">Use apenas para uma conta desta plataforma, após conferir a identidade e a autorização da pessoa.</p>}
      <button className="platform-button" type="submit" disabled={busy || (papel !== "administrador" && baseIds.length === 0)}>{busy ? "Aguarde..." : vincularExistente ? "Vincular conta" : "Criar acesso"}</button>
    </form>
  </section>;
}

function IntegranteCard({ person, bases, busy, onSave, onToggle, onResetPassword }: {
  person: Integrante;
  bases: Base[];
  busy: boolean;
  onSave: (id: string, papel: Papel, baseIds: string[]) => Promise<boolean>;
  onToggle: (id: string, active: boolean) => Promise<boolean>;
  onResetPassword: (id: string, email: string) => Promise<boolean>;
}) {
  const [papel, setPapel] = useState<Papel>(person.papel);
  const [baseIds, setBaseIds] = useState<string[]>(person.baseIds);
  const [editing, setEditing] = useState(false);
  const changed = papel !== person.papel || JSON.stringify([...baseIds].sort()) !== JSON.stringify([...person.baseIds].sort());
  return <article className="adm-person">
    <div className="adm-person-head"><div><strong>{person.email}</strong><div className="adm-person-meta"><span>{papeis.find((item) => item.value === person.papel)?.label}</span><span aria-hidden="true">·</span><span>{person.papel === "administrador" ? "Todas as bases" : bases.filter((base) => person.baseIds.includes(base.id)).map((base) => base.nome).join(", ") || "Sem base"}</span></div></div><Status active={person.ativo} /></div>
    <div className="adm-person-actions"><button type="button" className="adm-text-button" onClick={() => { setPapel(person.papel); setBaseIds(person.baseIds); setEditing(!editing); }} aria-expanded={editing}>Editar acesso</button><button type="button" className="adm-text-button" disabled={busy || !person.ativo} onClick={() => {
      if (!window.confirm(`Gerar uma nova senha para ${person.email}? A senha anterior deixará de funcionar.`)) return;
      void onResetPassword(person.id, person.email);
    }}>Gerar nova senha</button><button type="button" className={person.ativo ? "adm-text-button adm-danger" : "adm-text-button"} disabled={busy} onClick={() => {
      if (person.ativo && !window.confirm(`Suspender o acesso de ${person.email}?`)) return;
      void onToggle(person.id, !person.ativo);
    }}>{person.ativo ? "Suspender" : "Reativar"}</button></div>
    {editing && <form className="adm-edit-form" onSubmit={async (event) => { event.preventDefault(); if (papel !== "administrador" && baseIds.length === 0) return; if (papel === "administrador" && person.papel !== "administrador" && !window.confirm(`Promover ${person.email} a administrador? Essa pessoa terá acesso global e poderá gerenciar usuários e distribuidoras.`)) return; if (await onSave(person.id, papel, papel === "administrador" ? [] : baseIds)) setEditing(false); }}>
      <div className="platform-field"><label htmlFor={`role-${person.id}`}>Papel</label><select id={`role-${person.id}`} value={papel} onChange={(event) => setPapel(event.target.value as Papel)}>{papeis.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></div>
      {papel === "administrador" ? <p className="adm-note">Este papel dá acesso global.</p> : <BaseSelector bases={bases} selected={baseIds} onChange={setBaseIds} idPrefix={`internal-${person.id}`} />}
      <div className="adm-inline-actions"><button className="platform-button" type="submit" disabled={busy || !changed || (papel !== "administrador" && baseIds.length === 0)}>Salvar acesso</button><button type="button" className="adm-text-button" onClick={() => setEditing(false)}>Cancelar</button></div>
    </form>}
  </article>;
}

function CreateCliente({ bases, busy, onCreate }: {
  bases: Base[];
  busy: boolean;
  onCreate: (cnpj: string, razaoSocial: string, baseIds: string[]) => Promise<boolean>;
}) {
  const [cnpj, setCnpj] = useState("");
  const [razaoSocial, setRazaoSocial] = useState("");
  const [baseIds, setBaseIds] = useState<string[]>([]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (baseIds.length === 0) return;
    if (!await onCreate(cnpj.replace(/[^\p{L}\p{N}]/gu, "").toUpperCase(), razaoSocial.trim(), baseIds)) return;
    setCnpj(""); setRazaoSocial(""); setBaseIds([]);
  }
  return <section className="platform-card adm-create-card" aria-labelledby="adm-client-create-title">
    <div className="adm-card-head"><span className="adm-step">02</span><div><h3 id="adm-client-create-title">Cadastrar distribuidora</h3><p>Defina a empresa e as bases. Os produtos ativos serão liberados inicialmente; ajuste a lista no cadastro da distribuidora antes de convidar solicitantes.</p></div></div>
    <form onSubmit={submit} className="adm-form">
      <div className="adm-form-row">
        <div className="platform-field"><label htmlFor="adm-client-cnpj">CNPJ</label><input id="adm-client-cnpj" value={cnpj} onChange={(event) => setCnpj(event.target.value)} required minLength={14} maxLength={18} inputMode="text" autoComplete="off" placeholder="00.000.000/0000-00" /></div>
        <div className="platform-field"><label htmlFor="adm-client-name">Razão social</label><input id="adm-client-name" value={razaoSocial} onChange={(event) => setRazaoSocial(event.target.value)} required maxLength={200} placeholder="Nome registrado da empresa" /></div>
      </div>
      <BaseSelector bases={bases} selected={baseIds} onChange={setBaseIds} idPrefix="create-client" />
      {baseIds.length === 0 && <p className="adm-hint">Selecione ao menos uma base para cadastrar a distribuidora.</p>}
      <button className="platform-button" type="submit" disabled={busy || baseIds.length === 0}>{busy ? "Cadastrando..." : "Cadastrar distribuidora"}</button>
    </form>
  </section>;
}

function UsuarioClienteRow({ person, clientId, clientName, busy, onToggle, onPassword }: {
  person: UsuarioCliente;
  clientId: string;
  clientName: string;
  busy: boolean;
  onToggle: (clientId: string, userId: string, ativo: boolean) => Promise<boolean>;
  onPassword: (person: UsuarioCliente) => void;
}) {
  return <tr>
    <td data-label="E-mail"><strong>{person.email}</strong></td>
    <td data-label="Situação"><Status active={person.ativo} /></td>
    <td data-label="Ações"><div className="adm-user-actions">
      <button type="button" className="adm-text-button" disabled={busy || !person.ativo} onClick={() => onPassword(person)}>Trocar senha</button>
      <button type="button" className={person.ativo ? "adm-text-button adm-danger" : "adm-text-button"} disabled={busy} onClick={() => {
        if (person.ativo && !window.confirm(`Suspender ${person.email} em ${clientName}?`)) return;
        void onToggle(clientId, person.id, !person.ativo);
      }}>{person.ativo ? "Suspender" : "Reativar"}</button>
    </div></td>
  </tr>;
}

function ClienteCard({ client, bases, busy, error, onSaveBases, onToggle, onInvite, onToggleUser, onReissue }: {
  client: Cliente;
  bases: Base[];
  busy: boolean;
  error: string;
  onSaveBases: (id: string, baseIds: string[]) => Promise<boolean>;
  onToggle: (id: string, active: boolean) => Promise<boolean>;
  onInvite: (id: string, email: string, mode: "novo" | "vincular" | "recuperar", senha?: string) => Promise<string | null | false>;
  onToggleUser: (id: string, userId: string, active: boolean) => Promise<boolean>;
  onReissue: (clientId: string, userId: string, email: string, senha?: string) => Promise<string | null | false>;
}) {
  const [email, setEmail] = useState("");
  const [modal, setModal] = useState<{ kind: "novo" | "trocar"; person?: UsuarioCliente } | null>(null);
  const [senha, setSenha] = useState("");
  const [senhaManual, setSenhaManual] = useState(false);
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [senhaResultado, setSenhaResultado] = useState<string | null>(null);
  const [buscaUsuarios, setBuscaUsuarios] = useState("");
  const [vincularExistente, setVincularExistente] = useState(false);
  const [recuperarCadastro, setRecuperarCadastro] = useState(false);
  const [baseIds, setBaseIds] = useState<string[]>(client.baseIds);
  const [editingBases, setEditingBases] = useState(false);
  const baseChanged = JSON.stringify([...baseIds].sort()) !== JSON.stringify([...client.baseIds].sort());
  const usuariosVisiveis = client.usuarios.filter((item) => item.email.toLowerCase().includes(buscaUsuarios.trim().toLowerCase()));
  useEffect(() => {
    if (!modal) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = requestAnimationFrame(() => document.querySelector<HTMLElement>(".adm-users-modal input, .adm-users-modal button")?.focus());
    return () => { cancelAnimationFrame(frame); document.body.style.overflow = previousOverflow; previousFocus?.focus(); };
  }, [modal]);
  useEffect(() => {
    if (!senhaResultado) return;
    const frame = requestAnimationFrame(() => document.querySelector<HTMLElement>(".adm-users-modal [role='status'] button")?.focus());
    return () => cancelAnimationFrame(frame);
  }, [senhaResultado]);
  function fecharModal() { setModal(null); setSenha(""); setSenhaResultado(null); setMostrarSenha(false); setSenhaManual(false); setEmail(""); setVincularExistente(false); setRecuperarCadastro(false); }
  function teclaModal(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape" && !busy) { fecharModal(); return; }
    if (event.key !== "Tab") return;
    const elements = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled])')]
      .filter((element) => element.getClientRects().length > 0);
    const first = elements[0]; const last = elements.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }
  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (vincularExistente && !window.confirm(`Vincular a conta existente ${email} também à distribuidora ${client.razaoSocial}? Confirme que a identidade e a autorização foram verificadas.`)) return;
    if (recuperarCadastro && !window.confirm(`Recuperar o cadastro incompleto de ${email}? Uma nova senha aparecerá uma vez nesta tela.`)) return;
    const mode = vincularExistente ? "vincular" : recuperarCadastro ? "recuperar" : "novo";
    const result = await onInvite(client.id, email.trim().toLowerCase(), mode, senhaManual && !vincularExistente ? senha : undefined);
    if (result === false) return;
    if (typeof result === "string") { setSenhaResultado(result); setSenha(""); setMostrarSenha(false); }
    else fecharModal();
  }
  async function trocarSenha(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!modal?.person || !window.confirm(`Trocar a senha de ${modal.person.email}? A senha anterior deixará de funcionar para novos logins em todas as empresas vinculadas.`)) return;
    const result = await onReissue(client.id, modal.person.id, modal.person.email, senhaManual ? senha : undefined);
    if (typeof result === "string") { setSenhaResultado(result); setSenha(""); setMostrarSenha(false); }
  }
  return <article className="platform-card adm-client-card">
    <div className="adm-client-heading"><div><div className="adm-client-title"><h3>{client.razaoSocial}</h3><Status active={client.ativo} /></div><p>CNPJ {client.cnpj} · {bases.filter((base) => client.baseIds.includes(base.id)).map((base) => base.nome).join(", ") || "Sem base"}</p></div><button type="button" className={client.ativo ? "adm-text-button adm-danger" : "adm-text-button"} disabled={busy} onClick={() => {
      if (client.ativo && !window.confirm(`Suspender ${client.razaoSocial} e o acesso dos seus solicitantes?`)) return;
      void onToggle(client.id, !client.ativo);
    }}>{client.ativo ? "Suspender empresa" : "Reativar empresa"}</button></div>
    <div className="adm-client-body">
      <section aria-label={`Bases de ${client.razaoSocial}`}>
        <div className="adm-subheading"><h4>Bases autorizadas</h4><button type="button" className="adm-text-button" onClick={() => { setBaseIds(client.baseIds); setEditingBases(!editingBases); }} aria-expanded={editingBases}>{editingBases ? "Fechar" : "Editar bases"}</button></div>
        {editingBases && <form onSubmit={async (event) => { event.preventDefault(); if (!baseIds.length) return; if (await onSaveBases(client.id, baseIds)) setEditingBases(false); }}><BaseSelector bases={bases} selected={baseIds} onChange={setBaseIds} idPrefix={`client-${client.id}`} /><div className="adm-inline-actions"><button className="platform-button" type="submit" disabled={busy || !baseChanged || baseIds.length === 0}>Salvar bases</button><button className="adm-text-button" type="button" onClick={() => setEditingBases(false)}>Cancelar</button></div></form>}
        {!editingBases && <p className="adm-muted">{client.baseIds.length ? `${client.baseIds.length} base(s) vinculada(s)` : "Nenhuma base vinculada"}</p>}
      </section>
      <ProdutosCliente clienteId={client.id} clienteNome={client.razaoSocial} disabled={busy} />
      <section className="adm-users-section" aria-label={`Pessoas de ${client.razaoSocial}`}>
        <div className="adm-subheading"><div><h4>Usuários da empresa</h4><span className="adm-muted">{client.usuarios.length} pessoa(s) com acesso</span></div><button className="platform-button" type="button" disabled={busy || !client.ativo} onClick={() => setModal({ kind: "novo" })}>Adicionar usuário</button></div>
        <label className="adm-users-search-label" htmlFor={`search-users-${client.id}`}>Buscar por e-mail</label><input id={`search-users-${client.id}`} type="search" value={buscaUsuarios} onChange={(event) => setBuscaUsuarios(event.target.value)} placeholder="Buscar usuário" />
        {usuariosVisiveis.length ? <div className="platform-table-wrap"><table className="platform-table adm-users-table"><thead><tr><th>E-mail</th><th>Situação</th><th>Ações</th></tr></thead><tbody>{usuariosVisiveis.map((person) => <UsuarioClienteRow key={person.id} person={person} clientId={client.id} clientName={client.razaoSocial} busy={busy} onToggle={onToggleUser} onPassword={(selected) => setModal({ kind: "trocar", person: selected })} />)}</tbody></table></div> : <p className="adm-muted">{client.usuarios.length ? "Nenhum usuário corresponde à busca." : "Nenhum usuário cadastrado."}</p>}
      </section>
    </div>
    {modal && <div className="adm-modal-backdrop"><section className="platform-card adm-users-modal" role="dialog" aria-modal="true" aria-label={modal.kind === "novo" ? `Adicionar usuário de ${client.razaoSocial}` : `Trocar senha de ${modal.person?.email}`} onKeyDown={teclaModal}>
      <div className="adm-subheading"><h3>{senhaResultado ? "Nova senha pronta" : modal.kind === "novo" ? "Adicionar usuário" : "Trocar senha"}</h3><button type="button" className="adm-text-button" disabled={busy} onClick={fecharModal}>Fechar</button></div>
      {error && <div className="platform-error" role="alert">{error}</div>}
      {senhaResultado ? <div role="status"><p>Entregue esta senha por um canal seguro. Ela desaparecerá ao fechar esta janela.</p><output className="adm-credential-value">{mostrarSenha ? senhaResultado : "•".repeat(16)}</output><div className="adm-inline-actions"><button type="button" className="adm-text-button" onClick={() => setMostrarSenha(!mostrarSenha)}>{mostrarSenha ? "Ocultar senha" : "Visualizar senha"}</button><button type="button" className="platform-button" onClick={() => void navigator.clipboard.writeText(senhaResultado)}>Copiar senha</button><button type="button" className="adm-text-button" onClick={fecharModal}>Concluir</button></div></div> : <form className="adm-form" onSubmit={modal.kind === "novo" ? invite : trocarSenha}>
        {modal.kind === "novo" ? <div className="platform-field"><label htmlFor={`user-email-${client.id}`}>E-mail</label><input id={`user-email-${client.id}`} type="email" required autoFocus value={email} onChange={(event) => setEmail(event.target.value)} placeholder="pessoa@distribuidora.com.br" /></div> : <p>Usuário: <strong>{modal.person?.email}</strong>. A nova senha valerá em todas as empresas vinculadas a esta conta.</p>}
        {!(modal.kind === "novo" && vincularExistente) && <><label className="adm-checkbox"><input type="checkbox" checked={senhaManual} onChange={(event) => { setSenhaManual(event.target.checked); setSenha(""); }} /><span>Definir senha manualmente</span></label>{senhaManual ? <div className="platform-field"><label htmlFor={`user-password-${client.id}`}>Nova senha</label><div className="adm-password-field"><input id={`user-password-${client.id}`} type={mostrarSenha ? "text" : "password"} maxLength={128} required value={senha} onChange={(event) => setSenha(event.target.value)} autoComplete="new-password" /><button type="button" className="adm-text-button" onClick={() => setMostrarSenha(!mostrarSenha)}>{mostrarSenha ? "Ocultar" : "Visualizar"}</button></div></div> : <p className="adm-muted">O sistema gerará uma senha nova. Você poderá visualizá-la e copiá-la após salvar.</p>}</>}
        {modal.kind === "novo" && <details><summary>Opções avançadas</summary><label className="adm-checkbox"><input type="checkbox" checked={vincularExistente} onChange={(event) => { setVincularExistente(event.target.checked); if (event.target.checked) { setRecuperarCadastro(false); setSenhaManual(false); } }} /><span>Vincular conta de outro cliente</span></label><label className="adm-checkbox"><input type="checkbox" checked={recuperarCadastro} onChange={(event) => { setRecuperarCadastro(event.target.checked); if (event.target.checked) setVincularExistente(false); }} /><span>Recuperar cadastro incompleto</span></label></details>}
        <div className="adm-inline-actions"><button className="platform-button" type="submit" disabled={busy}>{busy ? "Salvando…" : modal.kind === "novo" ? "Criar acesso" : "Trocar senha"}</button><button type="button" className="adm-text-button" disabled={busy} onClick={fecharModal}>Cancelar</button></div>
      </form>}
    </section></div>}
  </article>;
}

export function AdministracaoView({ initialData }: { initialData: Overview }) {
  const [data, setData] = useState<Overview | null>(initialData);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [senhaEmitida, setSenhaEmitida] = useState<{ email: string; senha: string; tipo: "cliente" | "interno" } | null>(null);
  const [searchPeople, setSearchPeople] = useState("");
  const [searchClients, setSearchClients] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const next = await requestJson<Overview>("/api/v1/admin/overview");
      if (!Array.isArray(next.integrantes) || !Array.isArray(next.clientes) || !Array.isArray(next.bases) || !Array.isArray(next.eventos)) throw new Error("Não foi possível ler os cadastros. Tente atualizar a página.");
      setData(next);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : displayError(cause));
    } finally {
      setLoading(false);
    }
  }, []);

  async function mutate(url: string, method: "POST" | "PATCH", body: object | undefined, success: string): Promise<boolean> {
    setBusy(true); setError(""); setNotice(""); setSenhaEmitida(null);
    try {
      await requestJson<unknown>(url, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      await load();
      setNotice(success);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : displayError(cause));
      return false;
    } finally { setBusy(false); }
  }

  async function emitirSenhaInterna(url: string, email: string, body?: object): Promise<boolean> {
    setBusy(true); setError(""); setNotice(""); setSenhaEmitida(null);
    try {
      const result = await requestJson<{ senhaInicial?: string; avisoAuditoria?: string; reloginRequired?: boolean }>(url, {
        method: "POST", ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (!result.reloginRequired) await load();
      if (result.senhaInicial) {
        setSenhaEmitida({ email, senha: result.senhaInicial, tipo: "interno" });
        setNotice(result.avisoAuditoria ?? (result.reloginRequired
          ? "Sua senha mudou. Guarde-a agora e entre novamente para continuar."
          : "Senha criada. Entregue-a ao integrante por um canal seguro."));
      } else {
        setNotice("Conta existente vinculada à equipe Enpulse.");
      }
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : displayError(cause));
      return false;
    } finally { setBusy(false); }
  }

  async function emitirCredencial(url: string, body?: object): Promise<string | null | false> {
    setBusy(true); setError(""); setNotice(""); setSenhaEmitida(null);
    try {
      const result = await requestJson<{ senhaInicial?: string; avisoAuditoria?: string }>(url, {
        method: "POST", ...(body ? { body: JSON.stringify(body) } : {}),
      });
      await load();
      setNotice(result.avisoAuditoria ?? (result.senhaInicial ? "Senha criada. Entregue-a ao cliente por um canal seguro." : "Conta existente vinculada à distribuidora."));
      return result.senhaInicial ?? null;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : displayError(cause));
      return false;
    } finally { setBusy(false); }
  }

  const integrantes = (data?.integrantes ?? []).filter((person) => person.email.toLowerCase().includes(searchPeople.trim().toLowerCase()));
  const clientes = (data?.clientes ?? []).filter((client) => `${client.razaoSocial} ${client.cnpj}`.toLowerCase().includes(searchClients.trim().toLowerCase()));

  return <main className="platform-content adm-page">
    <nav className="adm-breadcrumb" aria-label="Localização"><Link href="/operacao">Operação</Link><span aria-hidden="true">/</span><span>Administração</span></nav>
    <header className="adm-heading"><div><span className="platform-kicker">Governança de acesso</span><h1>Administração</h1><p>Cadastre distribuidoras e conceda acesso individual às pessoas autorizadas. Toda alteração fica registrada.</p></div><button className="adm-refresh" type="button" disabled={loading || busy} onClick={() => { setSenhaEmitida(null); void load(); }}>{loading ? "Atualizando..." : "Atualizar dados"}</button></header>
    {senhaEmitida && <section className="platform-card adm-credential" aria-labelledby="adm-credential-title" role="status">
      <div><span className="platform-kicker">Exibição única</span><h2 id="adm-credential-title">Senha inicial de {senhaEmitida.email}</h2>
        <p>Entregue esta senha {senhaEmitida.tipo === "interno" ? "ao integrante" : "ao cliente"} por um canal seguro. Nenhum e-mail foi enviado. Ela não aparecerá novamente após fechar esta mensagem ou atualizar a página.</p>
        <output className="adm-credential-value">{senhaEmitida.senha}</output>
      </div><button className="adm-text-button" type="button" onClick={() => setSenhaEmitida(null)}>Fechar senha</button>
    </section>}
    {notice && <div className="adm-notice" role="status">{notice}</div>}
    {error && <div className="platform-error" role="alert">{error} <button type="button" className="adm-text-button" onClick={() => void load()}>Tentar novamente</button></div>}
    {loading && !data ? <div className="platform-card adm-loading" role="status">Carregando cadastros e permissões...</div> : data ? <>
      <Summary data={data} />
      <div className="adm-jump-links"><a href="#integrantes">Integrantes Enpulse</a><a href="#clientes">Distribuidoras e solicitantes</a><a href="#historico-administrativo">Eventos recentes</a></div>
      <section id="integrantes" className="adm-section" aria-labelledby="adm-people-title"><div className="adm-section-title"><div><span className="platform-kicker">Equipe Enpulse</span><h2 id="adm-people-title">Integrantes e papéis</h2><p>As contas são pessoais. O papel define as ações e as bases definem o alcance.</p></div><span className="adm-count">{data.integrantes.length} pessoa(s)</span></div>
        <div className="adm-section-grid"><InviteIntegrante bases={data.bases} busy={busy} onInvite={(email, papel, baseIds, vincularExistente) => vincularExistente
          ? mutate("/api/v1/admin/integrantes", "POST", { email, papel, baseIds, vincularExistente: true }, "Conta existente vinculada à equipe Enpulse.")
          : emitirSenhaInterna("/api/v1/admin/integrantes", email, { email, papel, baseIds })} />
          <div className="platform-card adm-list-card"><div className="adm-subheading"><h3>Acessos cadastrados</h3></div><label htmlFor="adm-search-people">Buscar por e-mail</label><input id="adm-search-people" type="search" value={searchPeople} onChange={(event) => setSearchPeople(event.target.value)} placeholder="Filtrar integrantes" />
            {integrantes.length ? <div className="adm-person-list">{integrantes.map((person) => <IntegranteCard key={person.id} person={person} bases={data.bases} busy={busy} onSave={(id, papel, baseIds) => mutate(`/api/v1/admin/integrantes/${encodeURIComponent(id)}`, "PATCH", { papel, baseIds }, "Acesso do integrante atualizado.")} onToggle={(id, ativo) => mutate(`/api/v1/admin/integrantes/${encodeURIComponent(id)}`, "PATCH", { ativo }, ativo ? "Acesso reativado." : "Acesso suspenso.")} onResetPassword={(id, email) => emitirSenhaInterna(`/api/v1/admin/integrantes/${encodeURIComponent(id)}/redefinir-senha`, email)} />)}</div> : <p className="adm-muted">{data.integrantes.length ? "Nenhum integrante corresponde à busca." : "Nenhum integrante cadastrado."}</p>}
          </div></div>
      </section>
      <section id="clientes" className="adm-section" aria-labelledby="adm-clients-title"><div className="adm-section-title"><div><span className="platform-kicker">Portal do cliente</span><h2 id="adm-clients-title">Distribuidoras e solicitantes</h2><p>A empresa define o contexto; cada pessoa recebe e-mail e senha para acessar o portal.</p></div><span className="adm-count">{data.clientes.length} empresa(s)</span></div>
        <CreateCliente bases={data.bases} busy={busy} onCreate={(cnpj, razaoSocial, baseIds) => mutate("/api/v1/admin/clientes", "POST", { cnpj, razaoSocial, baseIds }, "Distribuidora cadastrada.")} />
        <div className="adm-client-toolbar"><label htmlFor="adm-search-clients">Buscar distribuidora ou CNPJ</label><input id="adm-search-clients" type="search" value={searchClients} onChange={(event) => setSearchClients(event.target.value)} placeholder="Filtrar distribuidoras" /></div>
        {clientes.length ? <div className="adm-client-list">{clientes.map((client) => <ClienteCard key={client.id} client={client} bases={data.bases} busy={busy} error={error} onSaveBases={(id, baseIds) => mutate(`/api/v1/admin/clientes/${encodeURIComponent(id)}`, "PATCH", { baseIds }, "Bases da distribuidora atualizadas.")} onToggle={(id, ativo) => mutate(`/api/v1/admin/clientes/${encodeURIComponent(id)}`, "PATCH", { ativo }, ativo ? "Distribuidora reativada." : "Distribuidora suspensa.")} onInvite={(id, email, mode, senha) => emitirCredencial(`/api/v1/admin/clientes/${encodeURIComponent(id)}/usuarios`, { email, ...(senha ? { senha } : {}), ...(mode === "vincular" ? { vincularExistente: true } : mode === "recuperar" ? { recuperarCadastro: true } : {}) })} onToggleUser={(id, userId, ativo) => mutate(`/api/v1/admin/clientes/${encodeURIComponent(id)}/usuarios/${encodeURIComponent(userId)}`, "PATCH", { ativo }, ativo ? "Usuário reativado." : "Usuário suspenso.")} onReissue={(id, userId, email, senha) => emitirCredencial(`/api/v1/admin/clientes/${encodeURIComponent(id)}/usuarios/${encodeURIComponent(userId)}/reemitir`, senha ? { senha } : undefined)} />)}</div> : <div className="platform-card adm-empty"><p>{data.clientes.length ? "Nenhuma distribuidora corresponde à busca." : "Cadastre a primeira distribuidora para criar acessos de cliente."}</p></div>}
      </section>
      <RecentEvents events={data.eventos} />
    </> : null}
  </main>;
}
