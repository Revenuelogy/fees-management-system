"use client";

import { useActionState, useMemo, useState } from "react";
import { Check, Minus, X } from "lucide-react";
import { api, apiUrl, submit } from "@/lib/api/client";
import { useApi } from "@/lib/api/hooks";
import { cn } from "@/lib/cn";
import { fmtDate, todayIST } from "@/lib/format";
import type { ActionState } from "@/lib/action-state";
import type { EventRow, FoundFamily } from "@/lib/types";
import { useApp } from "@/components/layout/shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, FormError, FormSuccess, Input, Select } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";

type Mark = "came" | "missed";
const KIND_LABEL = { ptm: "PTM", event: "Event", workshop: "Workshop" } as const;

/**
 * Record who came to a PTM or event, a class at a time. Each family is marked once per event; families left
 * unmarked are not counted either way.
 */
export function EventsView() {
  const { classes } = useApp();
  const events = useApi<EventRow[]>("/api/events");
  const [classId, setClassId] = useState("");
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const fams = useApi<FoundFamily[]>(classId ? apiUrl("/api/find", { class: classId }) : null);
  const cls = classes.find((c) => c.id === classId);

  const counts = useMemo(() => {
    const v = Object.values(marks);
    return { came: v.filter((m) => m === "came").length, missed: v.filter((m) => m === "missed").length };
  }, [marks]);

  const [state, action, pending] = useActionState<ActionState, FormData>(async (_prev, fd) => {
    if (!classId) return { error: "Pick a class." };
    const attended = Object.entries(marks).filter(([, m]) => m === "came").map(([id]) => id);
    const missed = Object.entries(marks).filter(([, m]) => m === "missed").map(([id]) => id);
    if (attended.length + missed.length === 0) return { error: "Mark at least one family." };
    const r = await submit(
      () =>
        api.post<{ message: string }>("/api/events", {
          kind: String(fd.get("kind")),
          name: String(fd.get("name") ?? "").trim(),
          held_on: String(fd.get("held_on")),
          class_id: classId,
          attended,
          missed,
        }),
      (res) => ({ ok: true, message: res.message }),
    );
    if (r.ok) setMarks({});
    return r;
  }, {});

  const setAll = (m: Mark | null) =>
    setMarks(m === null ? {} : Object.fromEntries((fams.data ?? []).map((f) => [f.parent_id, m])));

  return (
    <div className="animate-rise space-y-4">
      <PageHeader
        title="PTMs & events"
        description="Mark who came, a class at a time. Attendance feeds each family's engagement score."
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <Card title="Record attendance">
          <form action={action} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Type" htmlFor="ev-kind">
                <Select id="ev-kind" name="kind" defaultValue="ptm">
                  {Object.entries(KIND_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Name" htmlFor="ev-name" className="sm:col-span-2">
                <Input id="ev-name" name="name" required maxLength={120} defaultValue={cls ? `PTM — ${cls.name}` : ""} key={classId} placeholder="PTM — Term 2" />
              </Field>
              <Field label="Date" htmlFor="ev-date">
                <Input id="ev-date" name="held_on" type="date" defaultValue={todayIST()} max={todayIST()} required />
              </Field>
            </div>
            <Field label="Class" htmlFor="ev-class">
              <Select
                id="ev-class"
                value={classId}
                onChange={(e) => {
                  setClassId(e.target.value);
                  setMarks({});
                }}
              >
                <option value="">Pick a class</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </Select>
            </Field>

            {classId && (
              <div>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className="text-footnote text-ink-2">
                    {fams.data ? `${fams.data.length} families` : "Loading…"} · <span className="font-semibold text-good-ink">{counts.came} came</span> ·{" "}
                    <span className="font-semibold text-serious-ink">{counts.missed} missed</span>
                  </span>
                  <span className="ml-auto flex gap-1.5">
                    <Button type="button" size="sm" onClick={() => setAll("came")}>All came</Button>
                    <Button type="button" size="sm" onClick={() => setAll("missed")}>All missed</Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setAll(null)}>Clear</Button>
                  </span>
                </div>
                <ul className="divide-y divide-line rounded-2xl bg-fill-2 px-3">
                  {(fams.data ?? []).map((f) => {
                    const m = marks[f.parent_id];
                    const kids = f.children.filter((c) => !cls || c.class_name === cls.name);
                    return (
                      <li key={f.parent_id} className="flex items-center gap-3 py-2">
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-subhead font-medium text-ink">{(kids.length ? kids : f.children).map((c) => c.name).join(", ")}</div>
                          <div className="truncate text-caption text-ink-2">{f.name}</div>
                        </div>
                        <div className="inline-flex rounded-full bg-surface p-[2px] shadow-card" role="group" aria-label={`Attendance of ${f.name}`}>
                          {(["came", "missed"] as Mark[]).map((k) => (
                            <button
                              key={k}
                              type="button"
                              aria-pressed={m === k}
                              onClick={() => setMarks((x) => ({ ...x, [f.parent_id]: m === k ? (undefined as unknown as Mark) : k }))}
                              className={cn(
                                "inline-flex h-8 items-center gap-1 rounded-full px-3 text-footnote font-medium transition-colors",
                                m === k ? (k === "came" ? "bg-good text-white" : "bg-serious text-white") : "text-ink-2 hover:text-ink",
                              )}
                            >
                              {k === "came" ? <Check className="size-3.5" /> : <X className="size-3.5" />}
                              {k === "came" ? "Came" : "Missed"}
                            </button>
                          ))}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            <FormError message={state.error} />
            <FormSuccess message={state.message} />
            <Button type="submit" variant="primary" disabled={pending || counts.came + counts.missed === 0}>
              {pending ? "Saving…" : "Save attendance"}
            </Button>
          </form>
        </Card>
        <Card title="Recorded">
          {!events.data ? (
            <div className="h-40 animate-pulse rounded-xl bg-fill-2" />
          ) : events.data.length === 0 ? (
            <p className="text-subhead text-ink-2">Nothing recorded yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {events.data.map((e) => {
                const total = e.attended + e.missed;
                return (
                  <li key={e.id} className="py-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-subhead font-medium text-ink">{e.name}</span>
                      <span className="shrink-0 text-caption text-muted">{KIND_LABEL[e.kind]}</span>
                    </div>
                    <div className="text-caption text-muted">
                      {fmtDate(e.held_on)} · {e.class_name ?? "whole school"}
                    </div>
                    <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-fill">
                      <div className="bg-good" style={{ width: `${total ? (100 * e.attended) / total : 0}%` }} />
                      <div className="bg-serious" style={{ width: `${total ? (100 * e.missed) / total : 0}%` }} />
                    </div>
                    <div className="mt-1 flex items-center gap-1 text-caption text-ink-2">
                      <Check className="size-3 text-good-ink" /> {e.attended} came <Minus className="size-3 opacity-0" />
                      <X className="size-3 text-serious-ink" /> {e.missed} missed
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
