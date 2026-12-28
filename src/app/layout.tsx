import type { Metadata } from "next";
import "./globals.css";
import { APP_NAME } from "@/lib/config";

// O nonce da política de segurança muda a cada requisição; página gerada no build ficaria sem ele.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: "ERP simples para pequenos negócios: clientes, produtos, serviços e estoque.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className="h-full antialiased">
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
