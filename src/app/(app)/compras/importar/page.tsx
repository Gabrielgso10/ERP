import { requirePermission } from "@/server/auth";
import { PageHeader } from "@/components/ui";
import { purchaseFormData } from "../form-data";
import { NfeImport } from "./nfe-import";

export const metadata = { title: "Importar XML da nota do fornecedor" };

export default async function ImportNfePage() {
  const session = await requirePermission("compras");
  const { products } = await purchaseFormData(session.companyId);
  return (
    <>
      <PageHeader title="Importar XML da nota do fornecedor" />
      <p className="mb-4 max-w-3xl text-sm text-slate-600">
        Envie o XML da NF-e que o fornecedor mandou por e-mail. O sistema preenche a compra com o fornecedor, os itens, o frete e o
        desconto. Você confere cada item, diz qual produto é (ou cadastra um novo) e depois usa “Dar entrada no estoque” na compra.
      </p>
      <NfeImport products={products.map((p) => ({ id: p.id, name: p.name, unit: p.unit }))} />
    </>
  );
}
