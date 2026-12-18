"use client";

import { useActionState, useMemo, useState } from "react";
import { Lock } from "lucide-react";
import { api, submit } from "@/lib/api/client";
import { useApi } from "@/lib/api/hooks";
import { cn } from "@/lib/cn";
import { todayIST } from "@/lib/format";
import { options } from "@/lib/labels";
import type { ActionState } from "@/lib/action-state";
import type { Catalog, Child } from "@/lib/types";
import { useApp } from "@/components/layout/shell";
import { Button } from "@/components/ui/button";
import { Field, FormError, FormSuccess, Input, Select, Textarea } from "@/components/ui/form";

/**
 * Record one thing seen or heard about a family. Pick a domain, then what happened; the list only offers what
 * this role may record (teachers: classroom and PTM observations). Sensitive items are saved for the
 * principal and admin only.
 */
export function ObservationForm({
  parentId,
  kids,
  onDone,
  compact = false,
}: {
  parentId: string;
  /** the family's children, to say which one an observation is about */
  kids: Child[];
  onDone?: () => void;
  compact?: boolean;
}) {
  const { viewer } = useApp();
  const cat = useApi<Catalog>("/api/catalog");
  const teacher = viewer.role === "teacher";
  const [domain, setDomain] = useState("");
  const [code, setCode] = useState("");
  const [formKey, setFormKey] = useState(0);

  const codes = useMemo(() => (cat.data?.codes ?? []).filter((c) => !teacher || c.teacher_ok), [cat.data, teacher]);
  const domains = useMemo(
    () => (cat.data?.domains ?? []).filter((d) => codes.some((c) => c.domain === d.key)),
    [cat.data, codes],
  );
  const inDomain = codes.filter((c) => c.domain === domain);
  const picked = codes.find((c) => c.code === code);

  const [state, action, pending] = useActionState<ActionState, FormData>(async (_prev, fd) => {
    if (!code) return { error: "Choose what you observed." };
    const value = fd.get("value");
    const result = await submit(() =>
      api.post(`/api/families/${parentId}/observations`, {
        code,
        observed_on: String(fd.get("observed_on") || todayIST()),
        source: String(fd.get("source") || "other"),
        basis: String(fd.get("basis") || "observed"),
        value: value === null || value === "" ? null : Number(value),
        note: String(fd.get("note") ?? "").trim() || null,
        student_id: String(fd.get("student_id") ?? "") || null,
      }),
    );
    if (result.ok) {
      setCode("");
      setFormKey((k) => k + 1);
      onDone?.();
      return { ok: true, message: `Recorded: ${picked?.label ?? "observation"}.` };
    }
    return result;
  }, {});

  if (!cat.data) return <div className="h-48 animate-pulse rounded-2xl bg-fill-2" />;

  return (
    <form action={action} key={formKey} className="space-y-4">
      <Field label="Area" htmlFor="obs-domain">
        <div className="flex flex-wrap gap-1.5" id="obs-domain" role="group">
          {domains.map((d) => (
            <button
              key={d.key}
              type="button"
              onClick={() => {
                setDomain(d.key);
                setCode("");
              }}
              aria-pressed={domain === d.key}
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-footnote font-medium transition-colors",
                domain === d.key ? "bg-accent text-accent-ink" : "bg-fill text-ink hover:bg-fill-2",
              )}
            >
              {d.sensitive && <Lock className="size-3" aria-label="Sensitive" />}
              {d.label}
            </button>
          ))}
        </div>
      </Field>

      {domain && (
        <Field label="What happened">
          <div className="grid gap-1.5 sm:grid-cols-2">
            {inDomain.map((c) => (
              <button
                key={c.code}
                type="button"
                onClick={() => setCode(c.code)}
                aria-pressed={code === c.code}
                className={cn(
                  "rounded-xl px-3 py-2 text-left text-footnote transition-colors",
                  code === c.code ? "bg-accent-soft font-semibold text-accent ring-2 ring-accent" : "bg-fill-2 text-ink hover:bg-fill",
                )}
              >
                <span className={cn("mr-1.5 inline-block size-2 rounded-full", c.polarity > 0 ? "bg-good" : c.polarity < 0 ? "bg-serious" : "bg-muted")} />
                {c.label}
              </button>
            ))}
          </div>
        </Field>
      )}

      {picked && (
        <>
          {picked.sensitive && (
            <p className="flex items-start gap-2 rounded-xl bg-fill-2 px-3.5 py-2.5 text-footnote text-ink-2">
              <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              Sensitive: only the principal and admin will see this. Write what was said, not a judgement about the family.
            </p>
          )}
          {picked.needs_value && (
            <Field label="Score (0 = very unhappy, 10 = very happy)" htmlFor="obs-value">
              <Input id="obs-value" name="value" type="number" min={0} max={10} step={1} required />
            </Field>
          )}
          <div className={cn("grid gap-3", compact ? "sm:grid-cols-2" : "sm:grid-cols-3")}>
            <Field label="Date" htmlFor="obs-date">
              <Input id="obs-date" name="observed_on" type="date" defaultValue={todayIST()} max={todayIST()} />
            </Field>
            <Field label="Where" htmlFor="obs-source">
              <Select id="obs-source" name="source" defaultValue={teacher ? "teacher" : "call"}>
                {options.source.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="How we know" htmlFor="obs-basis">
              <Select id="obs-basis" name="basis" defaultValue="observed">
                {options.basis.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </Select>
            </Field>
          </div>
          {kids.length > 1 && (
            <Field label="About which child (optional)" htmlFor="obs-child">
              <Select id="obs-child" name="student_id" defaultValue="">
                <option value="">The family</option>
                {kids.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}{c.class_name ? ` · ${c.class_name}` : ""}</option>
                ))}
              </Select>
            </Field>
          )}
          {kids.length === 1 && <input type="hidden" name="student_id" value={kids[0].id} />}
          <Field label="Note (optional)" htmlFor="obs-note">
            <Textarea id="obs-note" name="note" rows={2} maxLength={1000} placeholder="What exactly was said or seen" />
          </Field>
        </>
      )}
      <FormError message={state.error} />
      <FormSuccess message={state.message} />
      <Button type="submit" variant="primary" disabled={pending || !code} className="w-full sm:w-auto">
        {pending ? "Saving…" : "Record"}
      </Button>
    </form>
  );
}
