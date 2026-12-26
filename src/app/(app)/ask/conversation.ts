import { useSyncExternalStore } from "react";
import { api, errorMessage } from "@/lib/api/client";
import type { AskAnswer } from "@/lib/types";

// The questions asked since the app was opened. Kept in memory only, outside the page, so the answers are still there
// after opening a student from a table and coming back. Signing out loads the app anew and clears them.

export type Exchange = { id: number; question: string; answer?: AskAnswer; error?: string };

let list: Exchange[] = [];
const none: Exchange[] = [];
const listeners = new Set<() => void>();

function set(next: Exchange[]) {
  list = next;
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Oldest first. */
export function useConversation() {
  return useSyncExternalStore(subscribe, () => list, () => none);
}

export const isWaiting = (e: Exchange) => !e.answer && !e.error;

export const clearConversation = () => set([]);

export async function askQuestion(question: string) {
  // the last few answered questions, so that a follow-up ("and by class?") is understood
  const history = list
    .filter((e) => e.answer)
    .slice(-5)
    .map((e) => ({ question: e.question, sql: e.answer!.sql }));
  const id = (list.at(-1)?.id ?? 0) + 1;
  set([...list, { id, question }]);
  const update = (change: Partial<Exchange>) => set(list.map((e) => (e.id === id ? { ...e, ...change } : e)));
  try {
    update({ answer: await api.post<AskAnswer>("/api/ask", { question, history }) });
  } catch (e) {
    update({ error: errorMessage(e) });
  }
}
