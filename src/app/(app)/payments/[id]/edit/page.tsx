import { notFound } from "next/navigation";
import { RequireRole } from "@/components/layout/app-shell";
import { isUuid } from "../../../students/helpers";
import { EditReceiptView } from "./edit-view";

export const metadata = { title: "Edit receipt" };

export default async function EditReceiptPage({ params }: PageProps<"/payments/[id]/edit">) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  return (
    <RequireRole role="writer">
      <EditReceiptView id={id} />
    </RequireRole>
  );
}
