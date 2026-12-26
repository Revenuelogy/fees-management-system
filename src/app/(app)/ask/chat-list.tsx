"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Pencil, SquarePen, Trash2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { addDays } from "@/lib/dates";
import { todayIST } from "@/lib/format";
import type { AskChat } from "@/lib/types";
import { deleteChat, renameChat } from "./actions";

const dayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(iso));

function grouped(chats: AskChat[]) {
  const today = todayIST();
  const groups = [
    { label: "Today", from: today },
    { label: "Yesterday", from: addDays(today, -1) },
    { label: "Last 7 days", from: addDays(today, -7) },
    { label: "Last 30 days", from: addDays(today, -30) },
    { label: "Older", from: "" },
  ].map((g) => ({ ...g, chats: [] as AskChat[] }));
  for (const c of chats) groups.find((g) => dayOf(c.updated_at) >= g.from)!.chats.push(c);
  return groups.filter((g) => g.chats.length > 0);
}

/** Saved chats, newest first. */
export function ChatList({ chats, currentId, onOpen }: { chats: AskChat[]; currentId: string | null; onOpen?: () => void }) {
  return (
    <nav aria-label="Chats" className="space-y-5">
      <Link
        href="/ask"
        onClick={onOpen}
        className="flex h-10 items-center gap-2.5 rounded-xl bg-fill-2 px-3 text-subhead font-medium text-ink transition-colors hover:bg-fill"
      >
        <SquarePen className="size-4" aria-hidden /> New chat
      </Link>
      {chats.length === 0 && <p className="px-3 text-footnote text-muted">Your chats are saved here. Only you can see them.</p>}
      {grouped(chats).map((g) => (
        <section key={g.label}>
          <h3 className="px-3 pb-1 text-caption font-semibold text-muted">{g.label}</h3>
          <ul className="space-y-0.5">
            {g.chats.map((c) => (
              <ChatItem key={c.id} chat={c} active={c.id === currentId} onOpen={onOpen} />
            ))}
          </ul>
        </section>
      ))}
    </nav>
  );
}

function ChatItem({ chat, active, onOpen }: { chat: AskChat; active: boolean; onOpen?: () => void }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);

  async function rename(title: string) {
    setEditing(false);
    if (!title.trim() || title.trim() === chat.title) return;
    const r = await renameChat(chat.id, title.trim());
    if (r.error) alert(r.error);
  }

  async function remove() {
    if (!confirm(`Delete the chat "${chat.title}"? This cannot be undone.`)) return;
    const r = await deleteChat(chat.id);
    if (r.error) alert(r.error);
    else if (active) router.replace("/ask");
  }

  if (editing) {
    return (
      <li>
        <input
          autoFocus
          defaultValue={chat.title}
          maxLength={120}
          aria-label="Name of the chat"
          onFocus={(e) => e.target.select()}
          onBlur={(e) => rename(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              e.preventDefault(); // keep the drawer open
              setEditing(false);
            }
          }}
          className="h-9 w-full rounded-xl bg-surface px-3 text-subhead text-ink ring-2 ring-accent/45 focus:outline-none"
        />
      </li>
    );
  }
  return (
    <li className={cn("group/chat relative rounded-xl transition-colors", active ? "bg-fill" : "hover:bg-fill-2")}>
      <Link
        href={`/ask?chat=${chat.id}`}
        onClick={onOpen}
        aria-current={active ? "page" : undefined}
        title={chat.title}
        className={cn("block truncate px-3 py-2 text-subhead text-ink group-focus-within/chat:pr-[68px] group-hover/chat:pr-[68px]", active && "pr-[68px] font-medium")}
      >
        {chat.title}
      </Link>
      <span
        className={cn(
          "absolute inset-y-0 right-1 flex items-center opacity-0 transition-opacity group-focus-within/chat:opacity-100 group-hover/chat:opacity-100",
          active && "opacity-100",
        )}
      >
        <button type="button" onClick={() => setEditing(true)} aria-label={`Rename ${chat.title}`} title="Rename" className="inline-flex size-8 items-center justify-center rounded-full text-ink-2 hover:text-ink">
          <Pencil className="size-3.5" />
        </button>
        <button type="button" onClick={remove} aria-label={`Delete ${chat.title}`} title="Delete" className="inline-flex size-8 items-center justify-center rounded-full text-ink-2 hover:text-critical-ink">
          <Trash2 className="size-3.5" />
        </button>
      </span>
    </li>
  );
}
