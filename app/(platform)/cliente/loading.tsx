export default function ClienteLoading() {
  return <main className="platform-content" role="status" aria-live="polite">
    <div className="platform-page-heading"><div><span className="platform-kicker">Portal do cliente</span>
      <h1>Carregando tela...</h1><p>Conferindo seus pedidos e permissões.</p></div></div>
    <div className="platform-card" style={{ minHeight: 180 }} aria-hidden="true" />
  </main>;
}
