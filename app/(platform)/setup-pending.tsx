export function SetupPending() {
  const demoEnabled =
    process.env.NODE_ENV === "development" ||
    (process.env.ENPULSE_ENABLE_DEMO === "true" &&
      process.env.VERCEL_ENV === "preview");
  return (
    <main className="platform-content">
      <div className="platform-empty">
        <span className="platform-kicker">Configuração inicial</span>
        <h1>Plataforma aguardando conexão</h1>
        <p>
          Este ambiente ainda não está conectado ao projeto Supabase da Enpulse.
          Os acessos e pedidos reais ficarão disponíveis após a ativação.
        </p>
        {demoEnabled && (
          <p>
            <a href="/demo">Explorar o protótipo navegável →</a>
          </p>
        )}
      </div>
    </main>
  );
}
