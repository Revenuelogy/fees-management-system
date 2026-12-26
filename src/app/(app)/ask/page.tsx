import { Suspense } from "react";
import { AskView } from "./ask-view";

export const metadata = { title: "Ask AI" };

export default function AskPage() {
  return (
    <Suspense>
      <AskView />
    </Suspense>
  );
}
