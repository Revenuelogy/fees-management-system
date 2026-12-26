"use client";

import { useState } from "react";
import { Brain, Trash2 } from "lucide-react";
import type { AskMemory } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Empty } from "@/components/ui/empty";
import { FormError, Input } from "@/components/ui/form";
import { addMemory, deleteMemory } from "./actions";

/** What Ask AI remembers for this person, in every chat. */
export function MemoryDrawer({ open, onClose, memories }: { open: boolean; onClose: () => void; memories: AskMemory[] }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(call: () => Promise<{ ok?: boolean; error?: string }>, onOk?: () => void) {
    setBusy(true);
    const r = await call();
    setBusy(false);
    setError(r.error ?? null);
    if (!r.error) onOk?.();
  }

  return (
    <Drawer open={open} onClose={onClose} title="Memory" description="Ask AI uses these notes in all your chats. Only you see them.">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (note.trim()) void run(() => addMemory(note.trim()), () => setNote(""));
        }}
      >
        <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} aria-label="New note" placeholder="Always show the father's phone number" />
        <Button type="submit" variant="primary" className="h-10" disabled={busy || !note.trim()}>
          Add
        </Button>
      </form>
      <div className="mt-3">
        <FormError message={error} />
      </div>
      {memories.length === 0 ? (
        <Empty title="Nothing remembered yet" icon={Brain}>
          Add a note above, or say it in a chat: “Remember that I want amounts in lakh.”
        </Empty>
      ) : (
        <ul className="mt-4 divide-y divide-line">
          {memories.map((m) => (
            <li key={m.id} className="flex items-start justify-between gap-3 py-3">
              <p className="min-w-0 break-words text-body text-ink">{m.note}</p>
              <button
                type="button"
                disabled={busy}
                onClick={() => run(() => deleteMemory(m.id))}
                aria-label={`Forget: ${m.note}`}
                title="Forget"
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-fill hover:text-critical-ink"
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-5 text-footnote text-muted">Notes are sent to OpenAI with your questions, so leave out names and phone numbers.</p>
    </Drawer>
  );
}
