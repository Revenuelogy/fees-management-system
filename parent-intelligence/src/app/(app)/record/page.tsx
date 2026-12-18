import { RecordView } from "./record-view";

export const metadata = { title: "Record" };

export default async function RecordPage({ searchParams }: PageProps<"/record">) {
  const sp = await searchParams;
  const family = typeof sp.family === "string" && /^[0-9a-f-]{36}$/i.test(sp.family) ? sp.family : null;
  const cls = typeof sp.class === "string" && /^[0-9a-f-]{36}$/i.test(sp.class) ? sp.class : null;
  return <RecordView family={family} classId={cls} />;
}
