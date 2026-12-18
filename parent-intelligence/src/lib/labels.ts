// Every option list and word the screens use for profile fields, scores and behaviours. The keys match the
// CHECK constraints of pi.profiles / pi.guardians and the zod schemas in src/server/schemas.ts.
import type { Behaviour, Confidence, Quadrant, ScoreKey, Trend } from "@/lib/types";

export type Option = { value: string; label: string };
const opts = (o: Record<string, string>): Option[] => Object.entries(o).map(([value, label]) => ({ value, label }));

export const FAMILY_TYPE = { nuclear: "Nuclear family", joint: "Joint family", single_parent: "Single parent", guardian: "Guardian raises the child" };
export const PERSON = { father: "Father", mother: "Mother", both: "Both parents", guardian: "Guardian", grandparent: "Grandparent", other: "Someone else" };
export const CONTACT = { father: "Father", mother: "Mother", guardian: "Guardian", grandparent: "Grandparent", other: "Someone else" };
export const TRANSPORT = { school_bus: "School bus", van: "Private van", own_vehicle: "Own vehicle", walk: "Walks", public: "Public transport", other: "Other" };
export const OCCUPATION = {
  salaried_govt: "Government job", salaried_private: "Private job", business: "Business", self_employed: "Self-employed",
  agriculture: "Agriculture", daily_wage: "Daily wage", professional: "Professional (doctor, CA, lawyer…)", homemaker: "Homemaker",
  unemployed: "Not working", other: "Other",
};
export const INCOME = { lt_2l: "Under ₹2 L a year", "2_5l": "₹2–5 L", "5_10l": "₹5–10 L", "10_20l": "₹10–20 L", gt_20l: "Over ₹20 L", undisclosed: "Prefers not to say" };
export const EDUCATION = {
  none: "No schooling", primary: "Primary", secondary: "Secondary (10th)", higher_secondary: "Higher secondary (12th)",
  graduate: "Graduate", postgraduate: "Postgraduate", professional: "Professional degree",
};
export const CAPACITY_TIER: Record<string, string> = {
  "1": "1 · Well off — no money problem",
  "2": "2 · Not wealthy, pays easily",
  "3": "3 · Not well off, still pays in full",
  "4": "4 · Struggles to pay",
  "5": "5 · Severe difficulty paying",
};
export const CAPACITY_BASIS = { self_reported: "They told us", staff_judgement: "Staff judgement", observed: "Seen (home visit, documents)" };
export const FEE_SUPPORT = { none: "None", concession: "Concession", scholarship: "Scholarship", rte: "RTE seat", staff_ward: "Staff ward", sibling_discount: "Sibling discount" };
export const CHANNEL = { call: "Phone call", whatsapp: "WhatsApp", sms: "SMS", in_person: "In person", app: "School app" };
export const BEST_TIME = { morning: "Morning", afternoon: "Afternoon", evening: "Evening", late_evening: "Late evening", weekend: "Weekend" };
export const CAREER = {
  engineering: "Engineering (JEE)", medical: "Medical (NEET)", govt_job: "Government job", defence: "Defence", business: "Family business",
  teaching: "Teaching", arts: "Arts & humanities", sports: "Sports", abroad: "Study abroad", undecided: "Undecided", other: "Other",
};
export const EXPECTED_LEVEL = { top: "Top of class / rank", above_average: "Above average", pass: "Just pass", no_pressure: "No pressure on marks" };
export const HIGHER_ED = { india_top: "Top Indian institute", india_local: "Local college", abroad: "Abroad", undecided: "Undecided", not_planned: "Not planned" };
export const CONSENT = { not_asked: "Not asked yet", given: "Given", refused: "Refused", withdrawn: "Withdrawn" };
export const RELATION = { father: "Father", mother: "Mother", guardian: "Guardian", grandparent: "Grandparent", sibling: "Elder sibling", other: "Other" };
export const SOURCE = {
  call: "Phone call", ptm: "PTM", teacher: "Teacher", office: "Office", survey: "Survey", visit: "Home visit", event: "School event",
  form: "Form", other: "Other",
};
export const BASIS = { observed: "Seen by staff", reported: "Told by the parent" };
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const options = {
  family_type: opts(FAMILY_TYPE),
  person: opts(PERSON),
  contact: opts(CONTACT),
  transport: opts(TRANSPORT),
  occupation: opts(OCCUPATION),
  income: opts(INCOME),
  education: opts(EDUCATION),
  capacity_tier: opts(CAPACITY_TIER),
  capacity_basis: opts(CAPACITY_BASIS),
  fee_support: opts(FEE_SUPPORT),
  channel: opts(CHANNEL),
  best_time: opts(BEST_TIME),
  career: opts(CAREER),
  expected_level: opts(EXPECTED_LEVEL),
  higher_ed: opts(HIGHER_ED),
  consent: opts(CONSENT),
  relation: opts(RELATION),
  source: opts(SOURCE),
  basis: opts(BASIS),
};

export function label(map: Record<string, string>, key: string | null | undefined, fallback = "—") {
  return key ? (map[key] ?? key.replace(/_/g, " ")) : fallback;
}

// ---------------------------------------------------------------------------------------------------------
// Scores
// ---------------------------------------------------------------------------------------------------------

export const SCORES: { key: ScoreKey; label: string; short: string; info: string; inverse?: boolean }[] = [
  {
    key: "payment_reliability", label: "Payment reliability", short: "Pays",
    info: "Share of fees paid by each due date, how complete each year is, how many days late, and promises kept.",
  },
  {
    key: "capacity", label: "Capacity to pay", short: "Means",
    info: "From the 5-tier judgement (or income band / the fees app's economic status), nudged by money signals heard on calls.",
  },
  {
    key: "engagement", label: "Engagement", short: "Involved",
    info: "PTM attendance, diary and homework follow-up, events, and how the child is doing. Unknown until a PTM or teacher note is recorded.",
  },
  {
    key: "satisfaction", label: "Satisfaction & trust", short: "Trust",
    info: "Praise and complaints, survey scores, tone on calls and the attitude recorded in the fees app.",
  },
  {
    key: "responsibility", label: "Responsibility", short: "Reliable",
    info: "Documents on time, books and uniform, pickups, commitments kept (not fees), and the child's attendance.",
  },
  {
    key: "advocacy", label: "Advocacy", short: "Advocate",
    info: "Referrals, admissions brought in, word of mouth and PTA work. Unknown until there is a direct sign.",
  },
  {
    key: "retention_risk", label: "Risk of leaving", short: "Risk", inverse: true,
    info: "Higher is worse. TC enquiries, comparing schools, relocation, hardship, low trust or involvement, several years of dues.",
  },
];

export const BEHAVIOUR_TONE: Record<Behaviour, "good" | "accent" | "warning" | "serious" | "critical" | "neutral"> = {
  upfront: "good",
  on_time: "good",
  late_complete: "accent",
  carries_part: "warning",
  mostly_carried: "serious",
  next_year: "serious",
  multi_year_dues: "critical",
  unpaid: "critical",
  behind: "warning",
  nothing_yet: "serious",
  not_due: "neutral",
  no_fees: "neutral",
  new: "neutral",
};

export const BEHAVIOUR_ORDER: Behaviour[] = [
  "upfront", "on_time", "late_complete", "behind", "carries_part", "mostly_carried", "next_year", "nothing_yet", "multi_year_dues", "unpaid", "new",
];

export const QUADRANTS: Record<Quadrant, { label: string; hint: string; tone: "good" | "warning" | "accent" | "critical" }> = {
  can_will: { label: "Can pay · will pay", hint: "A light reminder is enough", tone: "good" },
  can_wont: { label: "Can pay · won't pay", hint: "Firm, specific, escalate if promises break", tone: "warning" },
  cant_will: { label: "Can't pay · wants to", hint: "Offer a plan or check concessions", tone: "accent" },
  cant_wont: { label: "Can't pay · won't pay", hint: "Meet in person; calls rarely work", tone: "critical" },
};

export const TREND: Record<Trend, { label: string; tone: "good" | "neutral" | "serious" }> = {
  improving: { label: "Improving", tone: "good" },
  steady: { label: "Steady", tone: "neutral" },
  worsening: { label: "Worsening", tone: "serious" },
};

export const CONFIDENCE: Record<Confidence, string> = {
  low: "Low confidence — little history",
  medium: "Medium confidence",
  high: "High confidence",
};

export const RISK_FLAGS: Record<string, string> = {
  tc_enquiry: "Asked about a TC",
  comparing_schools: "Comparing schools",
  negative_word_of_mouth: "Speaks badly of the school",
  relocation: "Planning to move",
  hardship: "Recent hardship",
};

/** A 0-100 score as a tone (inverse: higher is worse). */
export function scoreTone(v: number | null | undefined, inverse = false): "good" | "warning" | "serious" | "neutral" {
  if (v === null || v === undefined) return "neutral";
  const x = inverse ? 100 - v : v;
  if (x >= 65) return "good";
  if (x >= 45) return "warning";
  return "serious";
}
