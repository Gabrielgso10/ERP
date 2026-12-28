/** Telas para imprimir (cupom): sem menu, fundo branco. */
export default function PrintLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-white">{children}</div>;
}
