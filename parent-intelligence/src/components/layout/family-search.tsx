"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { apiUrl } from "@/lib/api/client";
import { useApi } from "@/lib/api/hooks";
import { cn } from "@/lib/cn";
import type { FoundFamily } from "@/lib/types";

/**
 * Find a family by a parent's name or phone, or a child's name or admission number. Readers open the
 * profile; teachers open the Record page for that family.
 */
export function FamilySearch({ className, target }: { className?: string; target: "profile" | "record" }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 200);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const found = useApi<FoundFamily[]>(debounced.length >= 2 ? apiUrl("/api/find", { q: debounced }) : null, { keepPreviousData: true });
  const rows = debounced.length >= 2 ? (found.data ?? []).slice(0, 8) : [];

  function go(f: FoundFamily) {
    setOpen(false);
    setQ("");
    router.push(target === "profile" ? `/families/${f.parent_id}` : `/record?family=${f.parent_id}`);
  }

  return (
    <div ref={box} className={cn("relative", className)}>
      <label className="flex h-9 items-center gap-2 rounded-full bg-fill px-3.5 text-ink-2 focus-within:bg-surface focus-within:ring-4 focus-within:ring-accent/15">
        <Search className="size-4 shrink-0" aria-hidden />
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, rows.length - 1));
            else if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
            else if (e.key === "Enter" && rows[active]) go(rows[active]);
            else if (e.key === "Escape") setOpen(false);
          }}
          placeholder="Find a family — parent, child or phone"
          aria-label="Find a family"
          className="min-w-0 flex-1 bg-transparent text-subhead text-ink placeholder:text-muted focus:outline-none"
        />
      </label>
      {open && rows.length > 0 && (
        <ul className="absolute left-0 right-0 top-11 z-40 overflow-hidden rounded-2xl bg-surface py-1.5 shadow-pop" role="listbox">
          {rows.map((f, i) => (
            <li key={f.parent_id} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseEnter={() => setActive(i)}
                onClick={() => go(f)}
                className={cn("flex w-full flex-col items-start px-4 py-2 text-left", i === active && "bg-fill-2")}
              >
                <span className="text-subhead font-semibold text-ink">{f.name}</span>
                <span className="text-caption text-ink-2">
                  {f.children.map((c) => `${c.name}${c.class_name ? ` · ${c.class_name}` : ""}`).join(", ")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && debounced.length >= 2 && found.data && rows.length === 0 && (
        <div className="absolute left-0 right-0 top-11 z-40 rounded-2xl bg-surface px-4 py-3 text-subhead text-ink-2 shadow-pop">No family found.</div>
      )}
    </div>
  );
}
