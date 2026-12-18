import "server-only";
import { z } from "zod";
import {
  BASIS, BEST_TIME, CAPACITY_BASIS, CAREER, CHANNEL, CONSENT, CONTACT, EDUCATION, EXPECTED_LEVEL, FAMILY_TYPE, FEE_SUPPORT,
  HIGHER_ED, INCOME, OCCUPATION, PERSON, RELATION, SOURCE, TRANSPORT,
} from "@/lib/labels";

export const Uuid = z.uuid();
const keys = (o: Record<string, string>) => z.enum(Object.keys(o) as [string, ...string[]]);
const nullable = <T extends z.ZodType>(t: T) => t.nullable().optional();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-07-25.");

/** A partial profile: only the fields sent are saved (pi.save_profile keeps the rest). */
export const ProfileBody = z
  .object({
    family_type: nullable(keys(FAMILY_TYPE)),
    decision_maker: nullable(keys(PERSON)),
    fee_payer: nullable(keys(PERSON)),
    primary_contact: nullable(keys(CONTACT)),
    distance_km: nullable(z.number().min(0).max(500)),
    transport_mode: nullable(keys(TRANSPORT)),
    home_languages: z.array(z.string().trim().min(1).max(30)).max(6).optional(),
    occupation_type: nullable(keys(OCCUPATION)),
    income_band: nullable(keys(INCOME)),
    income_seasonal: nullable(z.boolean()),
    income_peak_months: z.array(z.number().int().min(1).max(12)).max(12).optional(),
    father_education: nullable(keys(EDUCATION)),
    mother_education: nullable(keys(EDUCATION)),
    capacity_tier: nullable(z.number().int().min(1).max(5)),
    capacity_basis: nullable(keys(CAPACITY_BASIS)),
    fee_support: nullable(keys(FEE_SUPPORT)),
    preferred_channel: nullable(keys(CHANNEL)),
    preferred_language: nullable(z.string().trim().max(40)),
    best_time: nullable(keys(BEST_TIME)),
    career_goal: nullable(keys(CAREER)),
    expected_level: nullable(keys(EXPECTED_LEVEL)),
    wants_coaching: nullable(z.boolean()),
    higher_ed_plan: nullable(keys(HIGHER_ED)),
    pta_member: z.boolean().optional(),
    community_role: nullable(z.string().trim().max(120)),
    has_smartphone: nullable(z.boolean()),
    uses_app: nullable(z.boolean()),
    pays_online: nullable(z.boolean()),
    whatsapp_ok: nullable(z.boolean()),
    consent_status: keys(CONSENT).optional(),
    notes: nullable(z.string().trim().max(2000)),
  })
  .strict();

export const GuardianBody = z.object({
  relation: keys(RELATION),
  name: z.string().trim().min(1, "Enter a name.").max(120),
  phone: nullable(z.string().trim().max(20)),
  occupation_type: nullable(keys(OCCUPATION)),
  education: nullable(keys(EDUCATION)),
  lives_with_child: z.boolean().default(true),
  is_decision_maker: z.boolean().default(false),
  is_fee_payer: z.boolean().default(false),
  is_primary_contact: z.boolean().default(false),
});

export const ObservationBody = z.object({
  code: z.string().min(1, "Choose what you observed.").max(60),
  observed_on: date.optional(),
  source: keys(SOURCE).default("other"),
  basis: keys(BASIS).default("observed"),
  value: nullable(z.number().min(0).max(10)),
  note: nullable(z.string().trim().max(1000)),
  student_id: nullable(Uuid),
});

export const EventBody = z.object({
  kind: z.enum(["ptm", "event", "workshop"]),
  name: z.string().trim().min(1, "Give the event a name.").max(120),
  held_on: date,
  class_id: nullable(Uuid),
  attended: z.array(Uuid).max(2000).default([]),
  missed: z.array(Uuid).max(2000).default([]),
});

export const FamiliesQuery = z.object({
  q: z.string().trim().max(80).optional(),
  behaviour: z.string().max(30).optional(),
  quadrant: z.enum(["can_will", "can_wont", "cant_will", "cant_wont", "none"]).optional(),
  class: z.string().max(80).optional(),
  risk: z.enum(["high", "any"]).optional(),
  flag: z.string().max(40).optional(),
  sort: z.enum(["risk", "due", "reliability", "engagement", "name", "completeness"]).optional(),
});

export const FindQuery = z.object({
  q: z.string().trim().max(80).optional(),
  class: Uuid.optional(),
  id: Uuid.optional(),
});
