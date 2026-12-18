// Shapes returned by the API (and the pi.* SQL functions behind it). Money is integer paise.

export type AppRole = "admin" | "accountant" | "principal" | "caller" | "teacher";

export type Viewer = { id: string; email: string; full_name: string | null; role: AppRole | null };

export type Behaviour =
  | "upfront" | "on_time" | "late_complete" | "carries_part" | "mostly_carried" | "next_year" | "multi_year_dues"
  | "unpaid" | "behind" | "nothing_yet" | "not_due" | "no_fees" | "new";

export type Quadrant = "can_will" | "can_wont" | "cant_will" | "cant_wont";
export type Trend = "improving" | "steady" | "worsening";
export type Confidence = "low" | "medium" | "high";

export type Child = { id: string; name: string; class_name: string | null; section: string | null; status?: string };

/** pi.family_scores() row */
export type FamilyScores = {
  parent_id: string;
  name: string;
  phone: string;
  children: number;
  children_list: Child[];
  class_names: string[];
  total_due: number;
  behaviour: Behaviour;
  behaviour_label: string;
  trend: Trend | null;
  sessions_seen: number;
  payment_reliability: number | null;
  capacity: number | null;
  capacity_tier: number | null;
  willingness: number | null;
  engagement: number | null;
  satisfaction: number | null;
  responsibility: number | null;
  advocacy: number | null;
  reachability: number | null;
  retention_risk: number | null;
  quadrant: Quadrant | null;
  evidence: number;
  confidence: Confidence;
  completeness: number;
  consent_status: ConsentStatus;
  risk_flags: string[];
  last_observed_on: string | null;
};

export type ConsentStatus = "not_asked" | "given" | "refused" | "withdrawn";

export type Profile = {
  parent_id: string;
  family_type: string | null;
  decision_maker: string | null;
  fee_payer: string | null;
  primary_contact: string | null;
  distance_km: number | null;
  transport_mode: string | null;
  home_languages: string[];
  occupation_type: string | null;
  income_band: string | null;
  income_seasonal: boolean | null;
  income_peak_months: number[];
  father_education: string | null;
  mother_education: string | null;
  capacity_tier: number | null;
  capacity_basis: string | null;
  fee_support: string | null;
  preferred_channel: string | null;
  preferred_language: string | null;
  best_time: string | null;
  career_goal: string | null;
  expected_level: string | null;
  wants_coaching: boolean | null;
  higher_ed_plan: string | null;
  pta_member: boolean;
  community_role: string | null;
  has_smartphone: boolean | null;
  uses_app: boolean | null;
  pays_online: boolean | null;
  whatsapp_ok: boolean | null;
  consent_status: ConsentStatus;
  consent_on: string | null;
  notes: string | null;
  updated_at: string;
};

export type Guardian = {
  id: string;
  parent_id: string;
  relation: string;
  name: string;
  phone: string | null;
  occupation_type: string | null;
  education: string | null;
  lives_with_child: boolean;
  is_decision_maker: boolean;
  is_fee_payer: boolean;
  is_primary_contact: boolean;
};

/** public.parents row (the fees app's family record; read only here) */
export type FeesParent = {
  id: string;
  name: string;
  phone: string;
  alt_phone: string | null;
  relation: string;
  email: string | null;
  address: string | null;
  occupation: string | null;
  economic_status: string | null;
  payment_behaviour: string | null;
  attitude: string | null;
  best_time_to_call: string | null;
  concerns: string | null;
  priorities: string | null;
  behaviour_notes: string | null;
};

export type FeeSession = {
  session_id: string;
  session_name: string;
  start_date: string;
  end_date: string;
  is_running: boolean;
  expected: number;
  due_till_today: number;
  paid_on_time: number;
  paid_upfront: number;
  paid_in_session: number;
  paid_after: number;
  paid_total: number;
  paid_of_due: number;
  remaining: number;
  avg_lag_days: number | null;
  payments: number;
  behaviour: Behaviour;
  behaviour_label: string;
};

export type Receipt = {
  payment_id: string;
  paid_on: string;
  session_id: string;
  student_id: string;
  student_name: string;
  amount: number;
  to_current: number;
  to_past: number;
  mode: string;
  cancelled: boolean;
};

export type DomainSummary = {
  key: string;
  label: string;
  sensitive: boolean;
  hidden: boolean;
  score: number | null;
  count: number | null;
  last_on: string | null;
};

export type Observation = {
  id: string;
  code: string;
  label: string;
  domain: string;
  polarity: number;
  observed_on: string;
  source: string;
  basis: "observed" | "reported";
  value: number | null;
  note: string | null;
  student_id: string | null;
  student_name: string | null;
  by: string | null;
  created_by: string | null;
  created_at: string;
  event: string | null;
};

export type Parent360 = {
  parent: FeesParent;
  profile: Profile | null;
  guardians: Guardian[];
  scores: FamilyScores;
  capacity_label: string | null;
  quadrant_label: string | null;
  fee_sessions: FeeSession[];
  receipts: Receipt[];
  installments: { session_id: string; number: number; name: string; due_date: string }[];
  domains: DomainSummary[];
  observations: Observation[];
  concerns: { code: string; label: string; count: number; last_on: string }[];
  calls: {
    total: number;
    connected: number;
    last_on: string | null;
    by_purpose: Record<string, number>;
    responses: Record<string, number>;
    recent: { call_date: string; outcome: string; purpose: string; response: string | null; summary: string | null; picked_by: string | null }[];
  };
  promises: {
    total: number;
    kept: number;
    partial: number;
    broken: number;
    pending: number;
    list: { made_on: string; promised_date: string; promised_amount: number | null; paid: number; status: string; timing: string | null }[];
  };
  history: { taken_on: string; scores: Partial<Record<ScoreKey, number | null>> & { behaviour?: string; quadrant?: string } }[];
  gaps: { domain: string; text: string }[];
  approach: { kind: string; text: string }[];
  sees_sensitive: boolean;
  can_edit: boolean;
};

export type ScoreKey =
  | "payment_reliability" | "capacity" | "engagement" | "satisfaction" | "responsibility" | "advocacy" | "retention_risk";

export type ObservationCode = {
  code: string;
  domain: string;
  label: string;
  polarity: number;
  sensitive: boolean;
  needs_value: boolean;
  teacher_ok: boolean;
  retention: boolean;
  sort_order: number;
};

export type Domain = { key: string; label: string; sort_order: number; sensitive: boolean };

export type Catalog = { domains: Domain[]; codes: ObservationCode[] };

export type SchoolClass = { id: string; name: string; sort_order: number };

export type FoundFamily = { parent_id: string; name: string; phone: string | null; children: Child[] };

export type EventRow = {
  id: string;
  kind: "ptm" | "event" | "workshop";
  name: string;
  held_on: string;
  class_name: string | null;
  attended: number;
  missed: number;
};

/** pi.school_overview() */
export type Overview = {
  families: number;
  profiled: number;
  with_consent: number;
  observations_90d: number;
  avg: Record<ScoreKey | "completeness", number | null>;
  behaviours: { key: Behaviour; label: string; families: number; due: number }[];
  quadrants: { key: Quadrant | null; label: string; families: number; due: number }[];
  capacity_tiers: { tier: number | null; label: string; families: number; due: number }[];
  trends: Partial<Record<Trend | "unknown", number>>;
  at_risk: { parent_id: string; name: string; children_list: Child[]; retention_risk: number; satisfaction: number | null; risk_flags: string[]; total_due: number }[];
  champions: { parent_id: string; name: string; children_list: Child[]; advocacy: number; satisfaction: number | null }[];
  classes: { class_name: string; families: number; payment_reliability: number | null; engagement: number | null; satisfaction: number | null; retention_risk: number | null; due: number }[];
  concerns: { code: string; label: string; families: number }[];
  career_goals: { key: string; families: number }[];
  channels: { key: string; families: number }[];
  coverage: { key: string; label: string; families: number }[];
  events: EventRow[];
};
