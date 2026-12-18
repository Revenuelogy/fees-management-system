import { notFound } from "next/navigation";
import { FamilyView } from "./family-view";

export const metadata = { title: "Family" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function FamilyPage({ params }: PageProps<"/families/[id]">) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  return <FamilyView id={id} />;
}
