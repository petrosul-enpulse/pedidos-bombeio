export function SetupPending() {
  return (
    <main className="platform-content">
      <div className="platform-empty">
        <span className="platform-kicker">Configuração inicial</span>
        <h1>Plataforma aguardando conexão</h1>
        <p>
          Este ambiente ainda não está conectado ao projeto Supabase da Enpulse.
          Os acessos e pedidos reais ficarão disponíveis após a ativação.
        </p>
        <p><a href="/demo">Explorar a demonstração com dados fictícios →</a></p>
      </div>
    </main>
  );
}
