import { notFound, redirect } from "next/navigation";
import { requireSession } from "@/server/auth";
import { canOpenSales } from "@/lib/permissions";
import { getReceipt } from "@/server/receipt";
import { ReceiptPaper } from "@/components/receipt-paper";
import { PrintButton } from "./print-button";

export const metadata = { title: "Cupom" };

export default async function ReceiptPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ imprimir?: string }>;
}) {
  const { id } = await params;
  const { imprimir } = await searchParams;
  if (!canOpenSales(await requireSession())) redirect("/painel");
  const receipt = await getReceipt(id);
  if (!receipt) notFound();
  return (
    <>
      <PrintButton auto={imprimir === "1"} receipt={receipt} />
      <ReceiptPaper data={receipt} />
    </>
  );
}
