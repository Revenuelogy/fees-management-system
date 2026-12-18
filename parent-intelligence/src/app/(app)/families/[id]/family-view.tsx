"use client";

import { useMemo, useState } from "react";
import { ExternalLink, Lock, MessageSquareText, Pencil, Phone, Plus, Sparkles, Trash2, TriangleAlert, UserRound } from "lucide-react";
import { api, submit } from "@/lib/api/client";
import { useApi } from "@/lib/api/hooks";
import { cn } from "@/lib/cn";
import { fmtDate, rupees, rupeesShort } from "@/lib/format";
import {
  BASIS, BEST_TIME, CAPACITY_BASIS, CAREER, CHANNEL, CONSENT, CONTACT, EDUCATION, EXPECTED_LEVEL, FAMILY_TYPE, FEE_SUPPORT, HIGHER_ED,
  INCOME, label, MONTHS, OCCUPATION, PERSON, RELATION, RISK_FLAGS, SCORES, SOURCE, TRANSPORT,
} from "@/lib/labels";
import type { Guardian, Observation, Parent360 } from "@/lib/types";
import { useApp } from "@/components/layout/shell";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";
import { Drawer } from "@/components/ui/drawer";
import { PageHeader } from "@/components/ui/page-header";
import { Pending } from "@/components/ui/page-state";
import { Fingerprint } from "@/components/intel/fingerprint";
import { ObservationForm } from "@/components/intel/observation-form";
import { GuardianForm, ProfileForm } from "@/components/intel/profile-form";
import { BehaviourBadge, ConfidenceNote, QuadrantBadge, ScoreBar, ScorePill, TrendBadge } from "@/components/intel/scores";

const FEES_URL = process.env.NEXT_PUBLIC_FEES_URL;

const yesNo = (v: boolean | null | undefined) => (v === null || v === undefined ? "—" : v ? "Yes" : "No");

export function FamilyView({ id }: { id: string }) {
  const q = useApi<Parent360>(`/api/families/${id}`);
  const { viewer } = useApp();
  const [drawer, setDrawer] = useState<null | "observe" | "profile" | { guardian: Guardian | null }>(null);
  const [domain, setDomain] = useState<string | null>(null);
  // when the page opened: an author may remove their own observation for a day (the database checks again)
  const [openedAt] = useState(() => Date.now());

  const observations = useMemo(
    () => (q.data?.observations ?? []).filter((o) => !domain || o.domain === domain),
    [q.data, domain],
  );

  if (!q.data) return <Pending queries={[q]} />;
  const d = q.data;
  const s = d.scores;
  const p = d.profile;
  const children = s.children_list;
  const close = () => setDrawer(null);
  const flags = s.risk_flags.filter((f) => RISK_FLAGS[f]);

  return (
    <div className="animate-rise space-y-4">
      <PageHeader
        crumbs={[{ label: "Families", href: "/families" }, { label: d.parent.name }]}
        title={
          <span className="flex items-center gap-3">
            <Avatar name={d.parent.name} size="lg" />
            {d.parent.name}
          </span>
        }
        actions={
          <>
            <Button variant="primary" onClick={() => setDrawer("observe")}>
              <Plus className="size-4" /> Record
            </Button>
            {d.can_edit && (
              <Button onClick={() => setDrawer("profile")}>
                <Pencil className="size-4" /> Edit profile
              </Button>
            )}
            {FEES_URL && (
              <a
                href={`${FEES_URL}/parents/${id}`}
                className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-subhead text-accent hover:bg-accent-soft"
              >
                Fees <ExternalLink className="size-3.5" />
              </a>
            )}
          </>
        }
      >
        <span className="inline-flex items-center gap-1.5 text-subhead text-ink-2">
          <Phone className="size-4" aria-hidden />
          {d.parent.phone}
          {d.parent.alt_phone && ` · ${d.parent.alt_phone}`}
        </span>
        {children.map((c) => (
          <Badge key={c.id} tone="accent">
            {c.name}
            {c.class_name && ` · ${c.class_name}${c.section ? ` ${c.section}` : ""}`}
          </Badge>
        ))}
      </PageHeader>

      {/* the headline: behaviour, trend, quadrant, confidence, risk flags */}
      <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius-card)] bg-surface px-5 py-4 shadow-card">
        <BehaviourBadge behaviour={s.behaviour} label={s.behaviour_label} />
        <TrendBadge trend={s.trend} />
        <QuadrantBadge quadrant={s.quadrant} />
        {d.capacity_label && <Badge>{d.capacity_label}</Badge>}
        {flags.map((f) => (
          <Badge key={f} tone="serious">
            <TriangleAlert className="size-3" aria-hidden />
            {RISK_FLAGS[f]}
          </Badge>
        ))}
        <span className="ml-auto">
          <ConfidenceNote confidence={s.confidence} evidence={s.evidence} sessions={s.sessions_seen} />
        </span>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <Card title="Scores" description="0-100 from evidence only. '?' = not enough evidence; each score's ⓘ says what goes into it.">
          <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
            {SCORES.map((k) => (
              <ScoreBar key={k.key} k={k.key} value={s[k.key]} />
            ))}
          </div>
          {d.history.length >= 2 && <ScoreHistory history={d.history} />}
        </Card>
        <div className="space-y-4">
          <Card title={<span className="flex items-center gap-1.5"><Sparkles className="size-4 text-tile-indigo" /> How to approach them</span>}>
            {d.approach.length === 0 ? (
              <p className="text-subhead text-ink-2">Record a few observations to get advice for this family.</p>
            ) : (
              <ul className="space-y-2.5">
                {d.approach.map((a) => (
                  <li key={a.kind} className="flex gap-2.5 text-subhead text-ink">
                    <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-tile-indigo" aria-hidden />
                    {a.text}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {d.gaps.length > 0 && (
            <Card title="What we can't tell yet" subtitle="Fill these to make the profile trustworthy">
              <ul className="space-y-2">
                {d.gaps.map((g, i) => (
                  <li key={i} className="flex gap-2 text-footnote text-ink-2">
                    <span className="mt-[6px] size-1.5 shrink-0 rounded-full bg-serious" aria-hidden />
                    {g.text}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>

      <Card
        title="Payment fingerprint"
        description="Every receipt of the family (all children) on the school year it was paid in. Dots right of their dashed line were paid after the due date."
      >
        <Fingerprint data={d} />
        <div className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-3">
          <MiniStat label="Promises" value={d.promises.total === 0 ? "None" : d.promises.kept + d.promises.partial + d.promises.broken === 0 ? `${d.promises.pending} open` : `${d.promises.kept} of ${d.promises.kept + d.promises.partial + d.promises.broken} kept`}
            sub={d.promises.pending && d.promises.kept + d.promises.partial + d.promises.broken > 0 ? `${d.promises.pending} open` : d.promises.partial ? `${d.promises.partial} partly kept` : undefined} />
          <MiniStat label="Calls" value={d.calls.total === 0 ? "None" : `${d.calls.connected} of ${d.calls.total} connected`}
            sub={d.calls.last_on ? `last on ${fmtDate(d.calls.last_on)}` : undefined} />
          <MiniStat label="Due till today" value={s.total_due > 0 ? rupees(s.total_due) : "Nothing due"} sub="incl. past years" />
        </div>
      </Card>

      <Card title="All domains" description="Score from what staff recorded in each area (recent observations count more). Click one to filter the timeline below.">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {d.domains.map((x) => (
            <button
              key={x.key}
              type="button"
              disabled={x.hidden}
              onClick={() => setDomain(domain === x.key ? null : x.key)}
              aria-pressed={domain === x.key}
              className={cn(
                "flex flex-col items-start gap-1.5 rounded-2xl p-3 text-left transition-colors",
                domain === x.key ? "bg-accent-soft ring-2 ring-accent" : "bg-fill-2 hover:bg-fill",
                x.hidden && "cursor-not-allowed opacity-60",
              )}
            >
              <span className="flex w-full items-start justify-between gap-1 text-footnote font-medium text-ink">
                <span>{x.label}</span>
                {x.hidden ? <Lock className="size-3.5 shrink-0 text-muted" aria-label="Principal and admin only" /> : <ScorePill value={x.score} />}
              </span>
              <span className="text-caption text-muted">
                {x.hidden ? "Principal & admin only" : x.count ? `${x.count} noted · ${fmtDate(x.last_on)}` : "Nothing recorded"}
              </span>
            </button>
          ))}
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <ProfileFacts d={d} onEdit={() => setDrawer("profile")} />
        <div className="space-y-4">
          <Card
            title="Family members"
            actions={
              d.can_edit && (
                <Button size="sm" onClick={() => setDrawer({ guardian: null })}>
                  <Plus className="size-3.5" /> Add
                </Button>
              )
            }
          >
            {d.guardians.length === 0 ? (
              <p className="text-subhead text-ink-2">Father, mother or guardian not recorded.</p>
            ) : (
              <ul className="divide-y divide-line">
                {d.guardians.map((g) => (
                  <li key={g.id} className="flex items-center gap-3 py-2.5">
                    <UserRound className="size-5 shrink-0 text-muted" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <div className="text-subhead font-semibold text-ink">
                        {g.name} <span className="font-normal text-ink-2">· {label(RELATION, g.relation)}</span>
                      </div>
                      <div className="text-caption text-ink-2">
                        {[g.occupation_type && label(OCCUPATION, g.occupation_type), g.education && label(EDUCATION, g.education), g.phone]
                          .filter(Boolean)
                          .join(" · ") || "—"}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {g.is_decision_maker && <Badge tone="accent">Decides</Badge>}
                        {g.is_fee_payer && <Badge tone="accent">Pays fees</Badge>}
                        {g.is_primary_contact && <Badge tone="accent">Main contact</Badge>}
                        {!g.lives_with_child && <Badge>Lives apart</Badge>}
                      </div>
                    </div>
                    {d.can_edit && (
                      <Button size="sm" variant="ghost" onClick={() => setDrawer({ guardian: g })} aria-label={`Edit ${g.name}`}>
                        <Pencil className="size-3.5" />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <FromFeesApp d={d} />
        </div>
      </div>

      <Card
        title="Timeline"
        subtitle={domain ? `${d.domains.find((x) => x.key === domain)?.label} · ${observations.length} entries` : `${observations.length} entries`}
        actions={
          domain && (
            <Button size="sm" variant="ghost" onClick={() => setDomain(null)}>
              Show all
            </Button>
          )
        }
      >
        {observations.length === 0 ? (
          <p className="py-4 text-subhead text-ink-2">Nothing recorded here yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {observations.map((o) => (
              <ObservationRow
                key={o.id}
                o={o}
                canDelete={d.can_edit || (o.created_by === viewer.id && openedAt - Date.parse(o.created_at) < 86_400_000)}
              />
            ))}
          </ul>
        )}
        {!d.sees_sensitive && (
          <p className="mt-3 flex items-center gap-1.5 text-caption text-muted">
            <Lock className="size-3" /> Home learning, family stability and child health notes are visible to the principal and admin only.
          </p>
        )}
      </Card>

      <Drawer open={drawer === "observe"} onClose={close} title="Record an observation" description={d.parent.name}>
        <ObservationForm parentId={id} kids={children} compact />
      </Drawer>
      <Drawer open={drawer === "profile"} onClose={close} title="Family profile" description={d.parent.name}>
        <ProfileForm parentId={id} profile={p} onDone={close} />
      </Drawer>
      <Drawer
        open={typeof drawer === "object" && drawer !== null}
        onClose={close}
        title={typeof drawer === "object" && drawer?.guardian ? "Edit family member" : "Add family member"}
      >
        {typeof drawer === "object" && drawer !== null && <GuardianForm parentId={id} guardian={drawer.guardian} onDone={close} />}
      </Drawer>
    </div>
  );
}

function MiniStat({ label: l, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <div className="text-caption text-muted">{l}</div>
      <div className="text-subhead font-semibold text-ink">{value}</div>
      {sub && <div className="text-caption text-ink-2">{sub}</div>}
    </div>
  );
}

/** Scores over the saved snapshots (oldest → newest). */
function ScoreHistory({ history }: { history: Parent360["history"] }) {
  const first = history[0];
  const last = history[history.length - 1];
  const moves = SCORES.map((k) => ({ k, a: first.scores[k.key], b: last.scores[k.key] })).filter(
    (m) => typeof m.a === "number" && typeof m.b === "number" && m.a !== m.b,
  );
  if (moves.length === 0) return null;
  return (
    <div className="mt-5 border-t border-line pt-4">
      <p className="text-caption text-muted">
        Since {fmtDate(first.taken_on)} ({history.length} snapshots)
      </p>
      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
        {moves.map(({ k, a, b }) => {
          const better = k.inverse ? (b as number) < (a as number) : (b as number) > (a as number);
          return (
            <span key={k.key} className="text-footnote text-ink-2">
              {k.label}{" "}
              <span className={cn("font-semibold tabular", better ? "text-good-ink" : "text-serious-ink")}>
                {a} → {b}
              </span>
            </span>
          );
        })}
      </div>
    </div>
  );
}

function Fact({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1.5">
      <dt className="text-footnote text-ink-2">{k}</dt>
      <dd className="text-right text-footnote font-medium text-ink">{v || "—"}</dd>
    </div>
  );
}

function ProfileFacts({ d, onEdit }: { d: Parent360; onEdit: () => void }) {
  const p = d.profile;
  const groups: [string, [string, React.ReactNode][]][] = [
    [
      "Household",
      [
        ["Family", label(FAMILY_TYPE, p?.family_type)],
        ["Decides about the child", label(PERSON, p?.decision_maker)],
        ["Pays the fees", label(PERSON, p?.fee_payer)],
        ["Picks up the phone", label(CONTACT, p?.primary_contact)],
        ["Distance · transport", [p?.distance_km != null ? `${p.distance_km} km` : null, p?.transport_mode && label(TRANSPORT, p.transport_mode)].filter(Boolean).join(" · ")],
        ["Languages", (p?.home_languages ?? []).join(", ")],
      ],
    ],
    [
      "Means",
      [
        ["Work", label(OCCUPATION, p?.occupation_type)],
        ["Income", label(INCOME, p?.income_band)],
        ["Capacity", d.capacity_label ? `${d.capacity_label}${p?.capacity_basis ? ` (${label(CAPACITY_BASIS, p.capacity_basis).toLowerCase()})` : p?.capacity_tier ? "" : " (worked out)"}` : "—"],
        ["Money comes in", p?.income_peak_months?.length ? p.income_peak_months.map((m) => MONTHS[m - 1]).join(", ") : p?.income_seasonal ? "Seasonally" : "—"],
        ["Fee support", label(FEE_SUPPORT, p?.fee_support)],
        ["Education", [p?.father_education && `Father: ${label(EDUCATION, p.father_education)}`, p?.mother_education && `Mother: ${label(EDUCATION, p.mother_education)}`].filter(Boolean).join(" · ")],
      ],
    ],
    [
      "Talking to them",
      [
        ["Best way", label(CHANNEL, p?.preferred_channel)],
        ["Best time", label(BEST_TIME, p?.best_time, d.parent.best_time_to_call ?? "—")],
        ["Language", p?.preferred_language ?? "—"],
      ],
    ],
    [
      "For the child",
      [
        ["Career goal", label(CAREER, p?.career_goal)],
        ["Expects in marks", label(EXPECTED_LEVEL, p?.expected_level)],
        ["Wants coaching", yesNo(p?.wants_coaching)],
        ["Higher education", label(HIGHER_ED, p?.higher_ed_plan)],
        ["Worries about", d.concerns.map((c) => c.label).join(" · ") || d.parent.concerns || "—"],
      ],
    ],
    [
      "Network & digital",
      [
        ["PTA / SMC", p?.pta_member ? "Member" : "—"],
        ["Community", p?.community_role ?? "—"],
        ["Smartphone · WhatsApp", `${yesNo(p?.has_smartphone)} · ${yesNo(p?.whatsapp_ok)}`],
        ["School app · pays online", `${yesNo(p?.uses_app)} · ${yesNo(p?.pays_online)}`],
      ],
    ],
  ];
  return (
    <Card
      title="Profile"
      subtitle={`${d.scores.completeness}% of key facts known · consent ${label(CONSENT, p?.consent_status ?? "not_asked").toLowerCase()}${p?.consent_on ? ` on ${fmtDate(p.consent_on)}` : ""}`}
      actions={
        d.can_edit && (
          <Button size="sm" onClick={onEdit}>
            <Pencil className="size-3.5" /> Edit
          </Button>
        )
      }
    >
      <div className="grid gap-x-8 sm:grid-cols-2">
        {groups.map(([title, rows]) => (
          <dl key={title} className="mb-3">
            <p className="mb-0.5 text-caption font-semibold uppercase tracking-wide text-muted">{title}</p>
            <div className="divide-y divide-line">
              {rows.map(([k, v]) => (
                <Fact key={k} k={k} v={v} />
              ))}
            </div>
          </dl>
        ))}
      </div>
      {p?.notes && <p className="mt-2 rounded-xl bg-fill-2 px-3.5 py-2.5 text-footnote text-ink-2">{p.notes}</p>}
    </Card>
  );
}

/** What the fees app's staff recorded about the family (read only here). */
function FromFeesApp({ d }: { d: Parent360 }) {
  const f = d.parent;
  const rows = [
    ["Economic status", f.economic_status?.replace(/_/g, " ")],
    ["Payment behaviour", f.payment_behaviour?.replace(/_/g, " ")],
    ["Attitude", f.attitude],
    ["Occupation", f.occupation],
    ["Priorities", f.priorities],
    ["How they behave", f.behaviour_notes],
  ].filter(([, v]) => v);
  return (
    <Card title="Recorded in the Fees app" description="The fees team's own notes on this family. Edit them in the Fees app.">
      {rows.length === 0 && d.calls.recent.length === 0 ? (
        <p className="text-subhead text-ink-2">Nothing recorded there yet.</p>
      ) : (
        <>
          <dl className="divide-y divide-line">
            {rows.map(([k, v]) => (
              <Fact key={k} k={k as string} v={<span className="capitalize">{v}</span>} />
            ))}
          </dl>
          {d.calls.recent.length > 0 && (
            <div className="mt-3">
              <p className="mb-1 text-caption font-semibold uppercase tracking-wide text-muted">Recent calls</p>
              <ul className="space-y-1.5">
                {d.calls.recent.slice(0, 4).map((c, i) => (
                  <li key={i} className="flex gap-2 text-footnote text-ink-2">
                    <MessageSquareText className="mt-0.5 size-3.5 shrink-0 text-muted" aria-hidden />
                    <span>
                      <span className="text-ink">{fmtDate(c.call_date)}</span> · {c.purpose} · {c.outcome.replace(/_/g, " ")}
                      {c.response && ` · ${c.response.replace(/_/g, " ")}`}
                      {c.summary && <span className="block text-caption">{c.summary}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      {d.promises.list.length > 0 && (
        <p className="mt-3 text-caption text-muted">
          Last promise: {rupeesShort(d.promises.list[0].promised_amount)} by {fmtDate(d.promises.list[0].promised_date)} — {d.promises.list[0].status}
        </p>
      )}
    </Card>
  );
}

function ObservationRow({ o, canDelete }: { o: Observation; canDelete: boolean }) {
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    if (!confirm(`Remove "${o.label}"?`)) return;
    setBusy(true);
    await submit(() => api.delete(`/api/observations/${o.id}`));
    setBusy(false);
  };
  return (
    <li className="flex items-start gap-3 py-2.5">
      <span
        className={cn("mt-1.5 size-2 shrink-0 rounded-full", o.polarity > 0 ? "bg-good" : o.polarity < 0 ? "bg-serious" : "bg-muted")}
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <div className="text-subhead text-ink">
          {o.label}
          {o.value !== null && <span className="ml-1 font-semibold tabular">— {o.value}/10</span>}
        </div>
        {o.note && <div className="text-footnote text-ink-2">{o.note}</div>}
        <div className="mt-0.5 text-caption text-muted">
          {fmtDate(o.observed_on)} · {label(SOURCE, o.source)} · {label(BASIS, o.basis).toLowerCase()}
          {o.student_name && ` · ${o.student_name}`}
          {o.event && ` · ${o.event}`}
          {o.by && ` · by ${o.by}`}
        </div>
      </div>
      {canDelete && (
        <button
          type="button"
          onClick={remove}
          disabled={busy}
          aria-label="Remove"
          className="rounded-full p-1.5 text-muted hover:bg-fill hover:text-critical-ink disabled:opacity-40"
        >
          <Trash2 className="size-3.5" />
        </button>
      )}
    </li>
  );
}
