"use client";

export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="pt-BR">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: 40, textAlign: "center" }}>
        <h1>Algo deu errado</h1>
        <p>O sistema encontrou um erro inesperado. Tente de novo em instantes.</p>
        <button onClick={() => reset()} style={{ padding: "8px 16px" }}>
          Tentar de novo
        </button>
      </body>
    </html>
  );
}
