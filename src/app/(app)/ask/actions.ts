import { useSyncExternalStore } from "react";
import { mutate } from "swr";
import { api, apiFetch, errorMessage } from "@/lib/api/client";
import type { AskChat, AskMessage } from "@/lib/types";

export const OVERVIEW = "/api/ask";
export const chatUrl = (id: string) => `/api/ask/chats/${id}`;
export type ChatData = { chat: AskChat; messages: AskMessage[] };

/** The question being answered (one at a time). Kept outside the page, so it goes on while the user looks elsewhere. */
export type PendingQuestion = { chatId: string | null; question: string; error?: string; abort: AbortController };

let pending: PendingQuestion | null = null;
const listeners = new Set<() => void>();

function setPending(next: PendingQuestion | null) {
  pending = next;
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const usePendingQuestion = () => useSyncExternalStore(subscribe, () => pending, () => null);

export async function askQuestion(chatId: string | null, question: string) {
  if (pending && !pending.error) return;
  const mine: PendingQuestion = { chatId, question, abort: new AbortController() };
  setPending(mine);
  try {
    const saved = await apiFetch<{ chat: AskChat; message: AskMessage }>(OVERVIEW, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, chat_id: chatId }),
      signal: mine.abort.signal,
    });
    await mutate<ChatData>(
      chatUrl(saved.chat.id),
      (old) => (old ? { chat: saved.chat, messages: [...old.messages.filter((m) => m.id !== saved.message.id), saved.message] } : chatId ? old : { chat: saved.chat, messages: [saved.message] }),
      { revalidate: !!chatId },
    );
    // a new chat now has an address, so reloading or coming back opens it again
    if (!chatId && window.location.pathname === "/ask" && !new URLSearchParams(window.location.search).get("chat")) {
      window.history.replaceState(null, "", `/ask?chat=${saved.chat.id}`);
    }
    if (pending === mine) setPending(null);
    void mutate(OVERVIEW);
  } catch (e) {
    if (pending !== mine) return;
    setPending(mine.abort.signal.aborted ? null : { ...mine, error: errorMessage(e) });
  }
}

/** Stop waiting. The server stops too, and nothing is saved. */
export function stopQuestion() {
  pending?.abort.abort();
}

export function dismissError() {
  if (pending?.error) setPending(null);
}

export const renameChat = (id: string, title: string) => submitOnly(() => api.patch(chatUrl(id), { title }));

export async function deleteChat(id: string) {
  const result = await submitOnly(() => api.delete(chatUrl(id)));
  if (pending?.chatId === id) stopQuestion();
  return result;
}

export const addMemory = (note: string) => submitOnly(() => api.post("/api/ask/memories", { note }));
export const deleteMemory = (id: string) => submitOnly(() => api.delete(`/api/ask/memories/${id}`));

/** Only the lists of Ask AI change here, so nothing else on screen loads again (unlike submit()). */
async function submitOnly(call: () => Promise<unknown>) {
  try {
    await call();
    await mutate(OVERVIEW);
    return { ok: true };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}
