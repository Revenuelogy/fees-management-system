import { FamiliesView } from "./families-view";

export const metadata = { title: "Families" };

const KEYS = ["q", "behaviour", "quadrant", "class", "risk", "flag", "sort"] as const;

export default async function FamiliesPage({ searchParams }: PageProps<"/families">) {
  const sp = await searchParams;
  const filters = Object.fromEntries(KEYS.map((k) => [k, typeof sp[k] === "string" ? (sp[k] as string) : ""])) as Record<(typeof KEYS)[number], string>;
  return <FamiliesView filters={filters} />;
}
