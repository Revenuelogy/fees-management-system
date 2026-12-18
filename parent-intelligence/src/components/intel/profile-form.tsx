"use client";

import { useActionState } from "react";
import { api, submit } from "@/lib/api/client";
import { MONTHS, options, type Option } from "@/lib/labels";
import type { ActionState } from "@/lib/action-state";
import type { Guardian, Profile } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Field, FormError, FormSuccess, Input, Select, Textarea } from "@/components/ui/form";

function Choice({ name, label, opts, value, hint }: { name: string; label: string; opts: Option[]; value: string | number | null | undefined; hint?: string }) {
  return (
    <Field label={label} htmlFor={`pf-${name}`} hint={hint}>
      <Select id={`pf-${name}`} name={name} defaultValue={value === null || value === undefined ? "" : String(value)}>
        <option value="">Not known</option>
        {opts.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </Select>
    </Field>
  );
}

function YesNo({ name, label, value }: { name: string; label: string; value: boolean | null | undefined }) {
  return (
    <Field label={label} htmlFor={`pf-${name}`}>
      <Select id={`pf-${name}`} name={name} defaultValue={value === null || value === undefined ? "" : value ? "yes" : "no"}>
        <option value="">Not known</option>
        <option value="yes">Yes</option>
        <option value="no">No</option>
      </Select>
    </Field>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-3">
      <legend className="mb-1 text-subhead font-semibold text-ink">{title}</legend>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

const str = (fd: FormData, k: string) => {
  const v = String(fd.get(k) ?? "").trim();
  return v === "" ? null : v;
};
const bool = (fd: FormData, k: string) => (fd.get(k) === "yes" ? true : fd.get(k) === "no" ? false : null);

/**
 * Everything the family told us or staff recorded about them. Each field can stay "Not known": the scores never
 * guess a missing fact, and the profile page lists the gaps.
 */
export function ProfileForm({ parentId, profile, onDone }: { parentId: string; profile: Profile | null; onDone: () => void }) {
  const p = profile;
  const [state, action, pending] = useActionState<ActionState, FormData>(async (_prev, fd) => {
    const distance = str(fd, "distance_km");
    const body = {
      family_type: str(fd, "family_type"),
      decision_maker: str(fd, "decision_maker"),
      fee_payer: str(fd, "fee_payer"),
      primary_contact: str(fd, "primary_contact"),
      distance_km: distance === null ? null : Number(distance),
      transport_mode: str(fd, "transport_mode"),
      home_languages: String(fd.get("home_languages") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
      occupation_type: str(fd, "occupation_type"),
      income_band: str(fd, "income_band"),
      income_seasonal: bool(fd, "income_seasonal"),
      income_peak_months: fd.getAll("income_peak_months").map(Number),
      father_education: str(fd, "father_education"),
      mother_education: str(fd, "mother_education"),
      capacity_tier: str(fd, "capacity_tier") === null ? null : Number(fd.get("capacity_tier")),
      capacity_basis: str(fd, "capacity_basis"),
      fee_support: str(fd, "fee_support"),
      preferred_channel: str(fd, "preferred_channel"),
      preferred_language: str(fd, "preferred_language"),
      best_time: str(fd, "best_time"),
      career_goal: str(fd, "career_goal"),
      expected_level: str(fd, "expected_level"),
      wants_coaching: bool(fd, "wants_coaching"),
      higher_ed_plan: str(fd, "higher_ed_plan"),
      pta_member: fd.get("pta_member") === "yes",
      community_role: str(fd, "community_role"),
      has_smartphone: bool(fd, "has_smartphone"),
      uses_app: bool(fd, "uses_app"),
      pays_online: bool(fd, "pays_online"),
      whatsapp_ok: bool(fd, "whatsapp_ok"),
      consent_status: str(fd, "consent_status") ?? "not_asked",
      notes: str(fd, "notes"),
    };
    if (body.distance_km !== null && Number.isNaN(body.distance_km)) return { error: "Distance must be a number of kilometres." };
    const r = await submit(() => api.patch(`/api/families/${parentId}/profile`, body));
    if (r.ok) onDone();
    return r.ok ? { ok: true, message: "Profile saved." } : r;
  }, {});

  return (
    <form action={action} className="space-y-6">
      <Section title="Consent">
        <Choice name="consent_status" label="Consent to keep this profile" opts={options.consent} value={p?.consent_status ?? "not_asked"}
          hint="Tell the family what is recorded and why (DPDP Act 2023). The data also concerns a minor." />
      </Section>
      <Section title="Household">
        <Choice name="family_type" label="Family" opts={options.family_type} value={p?.family_type} />
        <Choice name="decision_maker" label="Decides about the child" opts={options.person} value={p?.decision_maker} />
        <Choice name="fee_payer" label="Pays the fees" opts={options.person} value={p?.fee_payer} />
        <Choice name="primary_contact" label="Picks up the phone" opts={options.contact} value={p?.primary_contact} />
        <Field label="Distance from school (km)" htmlFor="pf-distance_km">
          <Input id="pf-distance_km" name="distance_km" inputMode="decimal" defaultValue={p?.distance_km ?? ""} />
        </Field>
        <Choice name="transport_mode" label="Comes to school by" opts={options.transport} value={p?.transport_mode} />
        <Field label="Languages at home" htmlFor="pf-home_languages" hint="Separate with commas">
          <Input id="pf-home_languages" name="home_languages" defaultValue={(p?.home_languages ?? []).join(", ")} />
        </Field>
      </Section>
      <Section title="Means">
        <Choice name="occupation_type" label="Main earner's work" opts={options.occupation} value={p?.occupation_type} />
        <Choice name="income_band" label="Family income" opts={options.income} value={p?.income_band} hint="Only what the family told us" />
        <Choice name="capacity_tier" label="Capacity to pay" opts={options.capacity_tier} value={p?.capacity_tier} />
        <Choice name="capacity_basis" label="How we know" opts={options.capacity_basis} value={p?.capacity_basis} />
        <YesNo name="income_seasonal" label="Money comes seasonally" value={p?.income_seasonal} />
        <Choice name="fee_support" label="Fee support" opts={options.fee_support} value={p?.fee_support} />
        <Choice name="father_education" label="Father's education" opts={options.education} value={p?.father_education} />
        <Choice name="mother_education" label="Mother's education" opts={options.education} value={p?.mother_education} />
        <fieldset className="sm:col-span-2">
          <legend className="mb-1.5 text-footnote font-medium text-ink-2">Months when money comes in</legend>
          <div className="flex flex-wrap gap-1.5">
            {MONTHS.map((m, i) => (
              <label key={m} className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-fill-2 px-2.5 py-1 text-footnote has-[:checked]:bg-accent has-[:checked]:text-accent-ink">
                <input type="checkbox" name="income_peak_months" value={i + 1} defaultChecked={p?.income_peak_months?.includes(i + 1)} className="sr-only" />
                {m}
              </label>
            ))}
          </div>
        </fieldset>
      </Section>
      <Section title="Talking to them">
        <Choice name="preferred_channel" label="Best way to reach" opts={options.channel} value={p?.preferred_channel} />
        <Choice name="best_time" label="Best time" opts={options.best_time} value={p?.best_time} />
        <Field label="Language" htmlFor="pf-preferred_language">
          <Input id="pf-preferred_language" name="preferred_language" maxLength={40} defaultValue={p?.preferred_language ?? ""} placeholder="Hindi, Marwari, English…" />
        </Field>
      </Section>
      <Section title="What they want for the child">
        <Choice name="career_goal" label="Career goal" opts={options.career} value={p?.career_goal} />
        <Choice name="expected_level" label="Expects in marks" opts={options.expected_level} value={p?.expected_level} />
        <YesNo name="wants_coaching" label="Wants coaching or tuition" value={p?.wants_coaching} />
        <Choice name="higher_ed_plan" label="Higher education" opts={options.higher_ed} value={p?.higher_ed_plan} />
      </Section>
      <Section title="Network & digital">
        <YesNo name="pta_member" label="PTA / SMC member" value={p?.pta_member ?? null} />
        <Field label="Role in the community" htmlFor="pf-community_role">
          <Input id="pf-community_role" name="community_role" maxLength={120} defaultValue={p?.community_role ?? ""} placeholder="Sarpanch, trader association…" />
        </Field>
        <YesNo name="has_smartphone" label="Has a smartphone" value={p?.has_smartphone} />
        <YesNo name="whatsapp_ok" label="Uses WhatsApp" value={p?.whatsapp_ok} />
        <YesNo name="uses_app" label="Uses the school app" value={p?.uses_app} />
        <YesNo name="pays_online" label="Pays online" value={p?.pays_online} />
      </Section>
      <Field label="Notes" htmlFor="pf-notes">
        <Textarea id="pf-notes" name="notes" rows={3} maxLength={2000} defaultValue={p?.notes ?? ""} />
      </Field>
      <FormError message={state.error} />
      <FormSuccess message={state.message} />
      <div className="sticky bottom-0 -mx-5 border-t border-line bg-surface px-5 py-3">
        <Button type="submit" variant="primary" disabled={pending} className="w-full">
          {pending ? "Saving…" : "Save profile"}
        </Button>
      </div>
    </form>
  );
}

/** Add or edit a father, mother, guardian… */
export function GuardianForm({ parentId, guardian, onDone }: { parentId: string; guardian: Guardian | null; onDone: () => void }) {
  const g = guardian;
  const [state, action, pending] = useActionState<ActionState, FormData>(async (_prev, fd) => {
    const body = {
      relation: String(fd.get("relation")),
      name: String(fd.get("name") ?? "").trim(),
      phone: str(fd, "phone"),
      occupation_type: str(fd, "occupation_type"),
      education: str(fd, "education"),
      lives_with_child: fd.get("lives_with_child") === "on",
      is_decision_maker: fd.get("is_decision_maker") === "on",
      is_fee_payer: fd.get("is_fee_payer") === "on",
      is_primary_contact: fd.get("is_primary_contact") === "on",
    };
    if (!body.name) return { error: "Enter a name." };
    const r = await submit(() =>
      g ? api.put(`/api/families/${parentId}/guardians/${g.id}`, body) : api.post(`/api/families/${parentId}/guardians`, body),
    );
    if (r.ok) onDone();
    return r;
  }, {});
  const remove = async () => {
    if (!g || !confirm(`Remove ${g.name} from this family?`)) return;
    const r = await submit(() => api.delete(`/api/families/${parentId}/guardians/${g.id}`));
    if (r.ok) onDone();
  };
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Relation" htmlFor="g-relation">
          <Select id="g-relation" name="relation" defaultValue={g?.relation ?? "father"}>
            {options.relation.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </Select>
        </Field>
        <Field label="Name" htmlFor="g-name">
          <Input id="g-name" name="name" required maxLength={120} defaultValue={g?.name ?? ""} />
        </Field>
        <Field label="Phone" htmlFor="g-phone">
          <Input id="g-phone" name="phone" inputMode="tel" defaultValue={g?.phone ?? ""} />
        </Field>
        <Choice name="occupation_type" label="Work" opts={options.occupation} value={g?.occupation_type} />
        <Choice name="education" label="Education" opts={options.education} value={g?.education} />
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {[
          ["lives_with_child", "Lives with the child", g?.lives_with_child ?? true],
          ["is_decision_maker", "Decides about the child", g?.is_decision_maker ?? false],
          ["is_fee_payer", "Pays the fees", g?.is_fee_payer ?? false],
          ["is_primary_contact", "Main contact", g?.is_primary_contact ?? false],
        ].map(([name, text, checked]) => (
          <label key={name as string} className="flex items-center gap-2 rounded-xl bg-fill-2 px-3 py-2 text-footnote text-ink">
            <input type="checkbox" name={name as string} defaultChecked={checked as boolean} className="size-4 accent-[var(--accent)]" />
            {text as string}
          </label>
        ))}
      </div>
      <FormError message={state.error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Saving…" : g ? "Save" : "Add"}
        </Button>
        {g && (
          <Button type="button" variant="ghost" onClick={remove} className="text-critical-ink">
            Remove
          </Button>
        )}
      </div>
    </form>
  );
}
