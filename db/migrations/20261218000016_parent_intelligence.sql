-- =============================================================================
-- Parent Intelligence
--
-- A second app (parent-intelligence/, deployed on its own URL) that builds one profile per family from
-- everything the school knows about the parents: how they pay, how they deal with the school, how involved
-- they are, what they want for the child, what worries them, how to talk to them.
--
-- Everything lives in the `pi` schema. It READS the fees tables (parents, students, payments, allocations,
-- calls, promises) and never writes to them, so neither app can break the other's data. The fees app reads
-- the result back through public.parent_intelligence_card().
--
--   pi.observation_codes   catalogue of things staff can observe, by domain, with a direction (+2 … -2)
--   pi.profiles            what the family told us / staff recorded (household, means, aspirations, channel, consent)
--   pi.guardians           father, mother, guardian: who decides, who pays, who picks up
--   pi.events              PTMs and school events; attendance is recorded as observations
--   pi.observations        the evidence stream: one row per thing seen or heard, with source and basis
--   pi.score_snapshots     the scores of every family on a day, for trends
--
--   pi.fee_sessions()      the payment fingerprint: per family and session, how much was paid on time, late,
--                          after the year, how late, and the behaviour that fits
--   pi.family_scores()     every family's scores (0-100) with confidence and the Can/Can't × Will/Won't quadrant
--   pi.parent_360()        one family, all domains, recommended approach and the gaps in what we know
--   pi.school_overview()   segments, risks and coverage for the whole school
--
-- Access: callers, accountants, principals and admins read profiles; teachers only log observations; admin,
-- accountant and principal edit profiles; only admin and principal see sensitive domains (home learning,
-- family stability, child health). Scores never print a label for a person: they summarise behaviour.
-- =============================================================================

create schema if not exists pi;

-- ---------------------------------------------------------------------------
-- Who may do what
-- ---------------------------------------------------------------------------
create function pi.can_read() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.current_app_role() in ('admin', 'accountant', 'principal', 'caller'), false)
$$;

-- may log observations (teachers too: PTM, diary, homework, the child)
create function pi.can_observe() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.current_app_role() in ('admin', 'accountant', 'principal', 'caller', 'teacher'), false)
$$;

create function pi.can_edit() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.current_app_role() in ('admin', 'accountant', 'principal'), false)
$$;

create function pi.sees_sensitive() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.current_app_role() in ('admin', 'principal'), false)
$$;

create function pi.assert(p_ok boolean, p_message text default 'You don''t have access to parent profiles') returns void
language plpgsql stable as $$
begin
  if not coalesce(p_ok, false) then raise exception '%', p_message using errcode = '42501'; end if;
end $$;

-- ---------------------------------------------------------------------------
-- Settings (single row)
-- ---------------------------------------------------------------------------
create table pi.settings (
  id                   smallint primary key default 1 check (id = 1),
  on_time_grace_days   smallint not null default 10 check (on_time_grace_days between 0 and 60),
  half_life_days       smallint not null default 365 check (half_life_days between 30 and 1460),
  risk_window_days     smallint not null default 180 check (risk_window_days between 30 and 730)
);
insert into pi.settings (id) values (1);

-- ---------------------------------------------------------------------------
-- Domains and the catalogue of observations
-- ---------------------------------------------------------------------------
create table pi.domains (
  key         text primary key,
  label       text not null,
  sort_order  smallint not null,
  sensitive   boolean not null default false
);
insert into pi.domains (key, label, sort_order, sensitive) values
  ('household',      'Identity & household',          1,  false),
  ('socio_economic', 'Socio-economic background',     2,  false),
  ('fees',           'Fee payment behaviour',         3,  false),
  ('involvement',    'Involvement in education',      4,  false),
  ('communication',  'Communication',                 5,  false),
  ('aspirations',    'Aspirations for the child',     6,  false),
  ('concerns',       'Concerns & priorities',         7,  false),
  ('relationship',   'Relationship with the school',  8,  false),
  ('responsibility', 'Responsibility & reliability',  9,  false),
  ('home_learning',  'Home learning environment',     10, true),
  ('stability',      'Stability & life events',       11, true),
  ('child',          'Child-linked signals',          12, false),
  ('influence',      'Influence & network',           13, false),
  ('digital',        'Digital adoption',              14, false);

create table pi.observation_codes (
  code        text primary key,
  domain      text not null references pi.domains (key),
  label       text not null,
  polarity    smallint not null check (polarity between -2 and 2),   -- what it says about the domain
  sensitive   boolean not null default false,
  needs_value boolean not null default false,                         -- e.g. a 0-10 survey score
  teacher_ok  boolean not null default false,                         -- a teacher may record it
  retention   boolean not null default false,                         -- a sign the family may leave
  sort_order  smallint not null default 100
);

insert into pi.observation_codes (code, domain, label, polarity, sensitive, needs_value, teacher_ok, retention, sort_order) values
  -- household
  ('joint_family_support',      'household',      'Grandparents or relatives help with the child',     1,  false, false, true,  false, 1),
  ('primary_contact_changed',   'household',      'Main contact person changed',                        0,  false, false, false, false, 2),
  -- socio-economic
  ('income_stable',             'socio_economic', 'Mentioned a steady income',                          1,  false, false, false, false, 1),
  ('business_growing',          'socio_economic', 'Business or work is growing',                        1,  false, false, false, false, 2),
  ('seasonal_cash',             'socio_economic', 'Money comes in seasonally (harvest, business season)', 0, false, false, false, false, 3),
  ('asked_concession',          'socio_economic', 'Asked for a concession or discount',                -1,  false, false, false, false, 4),
  -- fees
  ('paid_without_reminder',     'fees',           'Paid without a reminder',                            2,  false, false, false, false, 1),
  ('asked_installment_plan',    'fees',           'Asked to pay in smaller parts',                      0,  false, false, false, false, 2),
  ('disputed_fee_amount',       'fees',           'Disputed a fee amount',                             -1,  false, false, false, false, 3),
  ('negotiated_fees',           'fees',           'Negotiated the fees',                               -1,  false, false, false, false, 4),
  ('cheque_bounced',            'fees',           'A cheque bounced',                                  -2,  false, false, false, false, 5),
  ('prioritises_one_child',     'fees',           'Pays one child''s fees before the others''',         0,  false, false, false, false, 6),
  -- involvement
  ('ptm_attended',              'involvement',    'Came to the PTM',                                    2,  false, false, true,  false, 1),
  ('ptm_missed',                'involvement',    'Missed the PTM',                                    -2,  false, false, true,  false, 2),
  ('asked_about_progress',      'involvement',    'Asked about the child''s progress',                  2,  false, false, true,  false, 3),
  ('diary_signed',              'involvement',    'Signs the diary regularly',                          1,  false, false, true,  false, 4),
  ('diary_unsigned',            'involvement',    'Diary often unsigned',                              -1,  false, false, true,  false, 5),
  ('homework_followup',         'involvement',    'Follows up on homework',                             1,  false, false, true,  false, 6),
  ('checked_results',           'involvement',    'Checked the results',                                1,  false, false, true,  false, 7),
  ('event_participated',        'involvement',    'Took part in a school event',                        2,  false, false, true,  false, 8),
  ('event_skipped',             'involvement',    'Did not come to a school event',                    -1,  false, false, true,  false, 9),
  ('volunteered',               'involvement',    'Volunteered for the school',                         2,  false, false, true,  false, 10),
  ('acted_on_remark',           'involvement',    'Acted on a teacher''s remark',                       1,  false, false, true,  false, 11),
  ('ignored_remark',            'involvement',    'Did not respond to a teacher''s remark',            -2,  false, false, true,  false, 12),
  -- communication
  ('tone_cooperative',          'communication',  'Tone: cooperative',                                  2,  false, false, true,  false, 1),
  ('tone_neutral',              'communication',  'Tone: neutral',                                      0,  false, false, true,  false, 2),
  ('tone_defensive',            'communication',  'Tone: defensive',                                   -1,  false, false, true,  false, 3),
  ('tone_aggressive',           'communication',  'Tone: aggressive',                                  -2,  false, false, true,  false, 4),
  ('replied_quickly',           'communication',  'Replied quickly',                                    1,  false, false, true,  false, 5),
  ('slow_to_reply',             'communication',  'Slow to reply',                                     -1,  false, false, true,  false, 6),
  ('number_changed',            'communication',  'Changed number without telling the school',        -1,  false, false, false, false, 7),
  ('escalated_to_principal',    'communication',  'Went over staff to the principal',                 -1,  false, false, false, false, 8),
  -- aspirations
  ('talked_about_future',       'aspirations',    'Talked about the child''s future',                   1,  false, false, true,  false, 1),
  ('high_expectations',         'aspirations',    'Expects top marks or a rank',                        0,  false, false, true,  false, 2),
  ('supports_child_interest',   'aspirations',    'Supports the child''s own interests',                1,  false, false, true,  false, 3),
  ('pressure_on_marks',         'aspirations',    'Puts heavy pressure on marks',                      -1,  false, false, true,  false, 4),
  ('asked_about_coaching',      'aspirations',    'Asked about coaching or tuition',                    0,  false, false, true,  false, 5),
  -- concerns (information, no direction)
  ('concern_academics',         'concerns',       'Worried about studies in general',                   0,  false, false, true,  false, 1),
  ('concern_english',           'concerns',       'Worried about English',                              0,  false, false, true,  false, 2),
  ('concern_maths',             'concerns',       'Worried about maths',                                0,  false, false, true,  false, 3),
  ('concern_discipline',        'concerns',       'Worried about discipline',                           0,  false, false, true,  false, 4),
  ('concern_safety',            'concerns',       'Worried about safety',                               0,  false, false, true,  false, 5),
  ('concern_health',            'concerns',       'Worried about health',                               0,  false, false, true,  false, 6),
  ('concern_peers',             'concerns',       'Worried about friends and peers',                    0,  false, false, true,  false, 7),
  ('concern_teachers',          'concerns',       'Worried about teacher quality',                      0,  false, false, true,  false, 8),
  ('concern_transport',         'concerns',       'Worried about transport',                            0,  false, false, true,  false, 9),
  ('concern_fee_value',         'concerns',       'Unsure the fees are worth it',                       0,  false, false, true,  false, 10),
  ('concern_screen_time',       'concerns',       'Worried about screen time',                          0,  false, false, true,  false, 11),
  ('concern_career',            'concerns',       'Worried about the child''s career',                  0,  false, false, true,  false, 12),
  -- relationship
  ('praise',                    'relationship',   'Praised the school',                                 2,  false, false, true,  false, 1),
  ('complaint',                 'relationship',   'Made a complaint',                                  -2,  false, false, true,  false, 2),
  ('complaint_resolved',        'relationship',   'Complaint resolved to their satisfaction',           1,  false, false, false, false, 3),
  ('referred_family',           'relationship',   'Referred another family',                            2,  false, false, false, false, 4),
  ('compared_other_school',     'relationship',   'Compared us with another school',                   -1,  false, false, true,  true,  5),
  ('tc_enquiry',                'relationship',   'Asked about a TC / leaving',                        -2,  false, false, false, true,  6),
  ('survey_satisfaction',       'relationship',   'Satisfaction survey (0-10)',                         0,  false, true,  false, false, 7),
  -- responsibility
  ('documents_on_time',         'responsibility', 'Sends forms and documents on time',                  1,  false, false, true,  false, 1),
  ('documents_late',            'responsibility', 'Forms and documents late',                          -1,  false, false, true,  false, 2),
  ('books_uniform_ready',       'responsibility', 'Child comes with books and uniform',                 1,  false, false, true,  false, 3),
  ('books_uniform_missing',     'responsibility', 'Child often without books or uniform',              -1,  false, false, true,  false, 4),
  ('late_pickup',               'responsibility', 'Picks the child up late',                           -1,  false, false, true,  false, 5),
  ('kept_commitment',           'responsibility', 'Kept a commitment (not fees)',                       2,  false, false, true,  false, 6),
  ('missed_commitment',         'responsibility', 'Missed a commitment (not fees)',                    -2,  false, false, true,  false, 7),
  ('updated_details',           'responsibility', 'Updated contact or health details',                  1,  false, false, true,  false, 8),
  -- home learning (sensitive)
  ('study_help_at_home',        'home_learning',  'Someone at home helps with studies',                 1,  true,  false, true,  false, 1),
  ('no_study_help',             'home_learning',  'Nobody at home can help with studies',              -1,  true,  false, true,  false, 2),
  ('screen_time_issue',         'home_learning',  'Too much screen time at home',                      -1,  true,  false, true,  false, 3),
  ('supportive_in_trouble',     'home_learning',  'Supportive when the child was in trouble',           2,  true,  false, true,  false, 4),
  ('defensive_in_trouble',      'home_learning',  'Defensive when the child was in trouble',           -1,  true,  false, true,  false, 5),
  ('punitive_in_trouble',       'home_learning',  'Harsh with the child when in trouble',              -2,  true,  false, true,  false, 6),
  -- stability (sensitive)
  ('address_changed',           'stability',      'Moved house',                                        0,  true,  false, false, false, 1),
  ('job_changed',               'stability',      'Changed job',                                        0,  true,  false, false, false, 2),
  ('job_loss',                  'stability',      'Lost a job or income',                              -2,  true,  false, false, false, 3),
  ('crop_business_loss',        'stability',      'Crop or business loss',                             -2,  true,  false, false, false, 4),
  ('illness_in_family',         'stability',      'Illness in the family',                             -1,  true,  false, false, false, 5),
  ('family_hardship',           'stability',      'Other family hardship',                             -2,  true,  false, false, false, 6),
  ('relocation_planned',        'stability',      'Planning to move away',                             -2,  true,  false, false, true,  7),
  -- child
  ('child_attendance_good',     'child',          'Child''s attendance is good',                        1,  false, false, true,  false, 1),
  ('child_attendance_poor',     'child',          'Child often absent',                                -2,  false, false, true,  false, 2),
  ('child_marks_improving',     'child',          'Child''s marks improving',                           1,  false, false, true,  false, 3),
  ('child_marks_falling',       'child',          'Child''s marks falling',                            -1,  false, false, true,  false, 4),
  ('child_achievement',         'child',          'Child won or achieved something',                    1,  false, false, true,  false, 5),
  ('child_behaviour_issue',     'child',          'Behaviour issue at school',                         -1,  false, false, true,  false, 6),
  ('child_health_issue',        'child',          'Child health issue',                                -1,  true,  false, true,  false, 7),
  -- influence
  ('pta_active',                'influence',      'Active in the PTA / SMC',                            2,  false, false, false, false, 1),
  ('community_leader',          'influence',      'Respected in the community',                         1,  false, false, false, false, 2),
  ('positive_word_of_mouth',    'influence',      'Speaks well of the school to others',                2,  false, false, false, false, 3),
  ('negative_word_of_mouth',    'influence',      'Speaks badly of the school to others',              -2,  false, false, false, true,  4),
  ('brought_admission',         'influence',      'Brought a new admission',                            2,  false, false, false, false, 5),
  -- digital
  ('uses_app',                  'digital',        'Uses the school app',                                1,  false, false, false, false, 1),
  ('paid_online',               'digital',        'Paid online',                                        1,  false, false, false, false, 2),
  ('reads_whatsapp',            'digital',        'Reads and answers WhatsApp messages',                1,  false, false, true,  false, 3),
  ('ignores_messages',          'digital',        'Ignores messages',                                  -1,  false, false, true,  false, 4);

-- ---------------------------------------------------------------------------
-- The family's profile (one row per parents row)
-- ---------------------------------------------------------------------------
create table pi.profiles (
  parent_id           uuid primary key references public.parents (id) on delete cascade,
  -- 1 household
  family_type         text check (family_type in ('nuclear', 'joint', 'single_parent', 'guardian')),
  decision_maker      text check (decision_maker in ('father', 'mother', 'both', 'guardian', 'grandparent', 'other')),
  fee_payer           text check (fee_payer in ('father', 'mother', 'both', 'guardian', 'grandparent', 'other')),
  primary_contact     text check (primary_contact in ('father', 'mother', 'guardian', 'grandparent', 'other')),
  distance_km         numeric(5, 1) check (distance_km is null or distance_km between 0 and 500),
  transport_mode      text check (transport_mode in ('school_bus', 'van', 'own_vehicle', 'walk', 'public', 'other')),
  home_languages      text[] not null default '{}',
  -- 2 socio-economic (self-reported where possible; never guessed)
  occupation_type     text check (occupation_type in ('salaried_govt', 'salaried_private', 'business', 'self_employed',
                                                      'agriculture', 'daily_wage', 'professional', 'homemaker', 'unemployed', 'other')),
  income_band         text check (income_band in ('lt_2l', '2_5l', '5_10l', '10_20l', 'gt_20l', 'undisclosed')),
  income_seasonal     boolean,
  income_peak_months  smallint[] not null default '{}' check (income_peak_months <@ array[1,2,3,4,5,6,7,8,9,10,11,12]::smallint[]),
  father_education    text check (father_education in ('none', 'primary', 'secondary', 'higher_secondary', 'graduate', 'postgraduate', 'professional')),
  mother_education    text check (mother_education in ('none', 'primary', 'secondary', 'higher_secondary', 'graduate', 'postgraduate', 'professional')),
  -- 1 rich, no money problem · 2 not wealthy, pays easily · 3 not well off, still pays in full · 4 struggles · 5 severe difficulty
  capacity_tier       smallint check (capacity_tier between 1 and 5),
  capacity_basis      text check (capacity_basis in ('self_reported', 'staff_judgement', 'observed')),
  fee_support         text check (fee_support in ('none', 'concession', 'scholarship', 'rte', 'staff_ward', 'sibling_discount')),
  -- 5 communication
  preferred_channel   text check (preferred_channel in ('call', 'whatsapp', 'sms', 'in_person', 'app')),
  preferred_language  text check (preferred_language is null or length(preferred_language) <= 40),
  best_time           text check (best_time in ('morning', 'afternoon', 'evening', 'late_evening', 'weekend')),
  -- 6 aspirations
  career_goal         text check (career_goal in ('engineering', 'medical', 'govt_job', 'defence', 'business', 'teaching',
                                                  'arts', 'sports', 'abroad', 'undecided', 'other')),
  expected_level      text check (expected_level in ('top', 'above_average', 'pass', 'no_pressure')),
  wants_coaching      boolean,
  higher_ed_plan      text check (higher_ed_plan in ('india_top', 'india_local', 'abroad', 'undecided', 'not_planned')),
  -- 13 influence
  pta_member          boolean not null default false,
  community_role      text check (community_role is null or length(community_role) <= 120),
  -- 14 digital
  has_smartphone      boolean,
  uses_app            boolean,
  pays_online         boolean,
  whatsapp_ok         boolean,
  -- 15 consent (DPDP Act 2023: notice + consent; the data also concerns a minor)
  consent_status      text not null default 'not_asked' check (consent_status in ('not_asked', 'given', 'refused', 'withdrawn')),
  consent_on          date,
  notes               text check (notes is null or length(notes) <= 2000),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  updated_by          uuid default public.current_user_id() references public.app_users (id) on delete set null
);

create table pi.guardians (
  id                  uuid primary key default gen_random_uuid(),
  parent_id           uuid not null references public.parents (id) on delete cascade,
  relation            text not null check (relation in ('father', 'mother', 'guardian', 'grandparent', 'sibling', 'other')),
  name                text not null check (length(trim(name)) between 1 and 120),
  phone               text check (phone ~ '^[0-9]{6,15}$'),
  occupation_type     text check (occupation_type in ('salaried_govt', 'salaried_private', 'business', 'self_employed',
                                                      'agriculture', 'daily_wage', 'professional', 'homemaker', 'unemployed', 'other')),
  education           text check (education in ('none', 'primary', 'secondary', 'higher_secondary', 'graduate', 'postgraduate', 'professional')),
  lives_with_child    boolean not null default true,
  is_decision_maker   boolean not null default false,
  is_fee_payer        boolean not null default false,
  is_primary_contact  boolean not null default false,
  created_at          timestamptz not null default now()
);
create index guardians_parent_idx on pi.guardians (parent_id);

-- PTMs and events; who came is recorded as observations (ptm_attended / ptm_missed …)
create table pi.events (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('ptm', 'event', 'workshop', 'survey')),
  name        text not null check (length(trim(name)) between 1 and 120),
  held_on     date not null,
  class_id    uuid references public.classes (id) on delete set null,
  created_by  uuid default public.current_user_id() references public.app_users (id) on delete set null,
  created_at  timestamptz not null default now()
);

create table pi.observations (
  id           uuid primary key default gen_random_uuid(),
  parent_id    uuid not null references public.parents (id) on delete cascade,
  student_id   uuid references public.students (id) on delete set null,
  code         text not null references pi.observation_codes (code),
  observed_on  date not null,
  source       text not null check (source in ('call', 'ptm', 'teacher', 'office', 'survey', 'visit', 'event', 'form', 'other')),
  basis        text not null default 'observed' check (basis in ('observed', 'reported')),   -- seen by staff / told by the parent
  value        numeric check (value is null or value between 0 and 10),
  note         text check (note is null or length(note) <= 1000),
  event_id     uuid references pi.events (id) on delete cascade,
  created_by   uuid default public.current_user_id() references public.app_users (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index observations_parent_idx on pi.observations (parent_id, observed_on desc);
create index observations_code_idx on pi.observations (code, observed_on);
create unique index observations_event_once on pi.observations (event_id, parent_id) where event_id is not null;

create table pi.score_snapshots (
  parent_id  uuid not null references public.parents (id) on delete cascade,
  taken_on   date not null,
  scores     jsonb not null,
  primary key (parent_id, taken_on)
);

create trigger pi_profiles_touch before update on pi.profiles
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Row level security: reads for the roles above; every write goes through the functions below
-- ---------------------------------------------------------------------------
alter table pi.settings          enable row level security;
alter table pi.domains           enable row level security;
alter table pi.observation_codes enable row level security;
alter table pi.profiles          enable row level security;
alter table pi.guardians         enable row level security;
alter table pi.events            enable row level security;
alter table pi.observations      enable row level security;
alter table pi.score_snapshots   enable row level security;

create policy observer_read on pi.settings          for select to public using ((select pi.can_observe()));
create policy observer_read on pi.domains           for select to public using ((select pi.can_observe()));
create policy observer_read on pi.observation_codes for select to public using ((select pi.can_observe()));
create policy reader_read   on pi.profiles          for select to public using ((select pi.can_read()));
create policy reader_read   on pi.guardians         for select to public using ((select pi.can_read()));
create policy observer_read on pi.events            for select to public using ((select pi.can_observe()));
create policy reader_read   on pi.observations      for select to public
  using ((select pi.can_read()) and ((select pi.sees_sensitive())
         or not exists (select 1 from pi.observation_codes c where c.code = observations.code and c.sensitive)));
create policy reader_read   on pi.score_snapshots   for select to public using ((select pi.can_read()));

-- =============================================================================
-- Labels (one place, used by every function and both apps)
-- =============================================================================
create function pi.behaviour_label(p_key text) returns text
language sql immutable as $$
  select case p_key
           when 'upfront'         then 'Pays in full upfront'
           when 'on_time'         then 'Pays installment-wise on time'
           when 'late_complete'   then 'Pays fully, but late or at year end'
           when 'carries_part'    then 'Pays part, carries the rest to next year'
           when 'mostly_carried'  then 'Pays half or less; the rest rolls over'
           when 'next_year'       then 'Pays this year''s fees next year'
           when 'multi_year_dues' then 'Dues across several years'
           when 'unpaid'          then 'Has not paid'
           when 'behind'          then 'Behind on what is due'
           when 'nothing_yet'     then 'Nothing paid of what is due'
           when 'not_due'         then 'Nothing due yet'
           when 'no_fees'         then 'No fees'
           when 'new'             then 'Too new to tell'
         end
$$;

create function pi.capacity_label(p_tier integer) returns text
language sql immutable as $$
  select case p_tier
           when 1 then 'Well off — no money problem'
           when 2 then 'Not wealthy, pays easily'
           when 3 then 'Not well off, still pays in full'
           when 4 then 'Struggles to pay'
           when 5 then 'Severe difficulty paying'
         end
$$;

create function pi.quadrant_label(p_key text) returns text
language sql immutable as $$
  select case p_key
           when 'can_will'   then 'Can pay · will pay'
           when 'can_wont'   then 'Can pay · won''t pay'
           when 'cant_will'  then 'Can''t pay · wants to'
           when 'cant_wont'  then 'Can''t pay · won''t pay'
         end
$$;

-- 0..100 from evidence weights: 50 is neutral; few observations stay close to 50 (shrinkage)
create function pi.evidence_score(p_pos numeric, p_neg numeric) returns integer
language sql immutable as $$
  select case when coalesce(p_pos, 0) + coalesce(p_neg, 0) = 0 then null
              else round(50 + 50 * (coalesce(p_pos, 0) - coalesce(p_neg, 0)) / (coalesce(p_pos, 0) + coalesce(p_neg, 0) + 1.5))::integer end
$$;

-- weighted mean of the parts that exist (pairs of value, weight); null when none
create function pi.blend(variadic p_parts numeric[]) returns integer
language sql immutable as $$
  select case when sum(w) filter (where v is not null) > 0
              then round(sum(v * w) filter (where v is not null) / sum(w) filter (where v is not null))::integer end
    from (select p_parts[i] as v, p_parts[i + 1] as w
            from generate_series(1, coalesce(array_length(p_parts, 1), 0), 2) i) x
$$;

create function pi.clamp(p numeric) returns integer
language sql immutable as $$ select case when p is null then null else greatest(0, least(100, round(p)))::integer end $$;

-- =============================================================================
-- The payment fingerprint: per family and session
-- =============================================================================
create function pi.fee_sessions(p_parent uuid default null)
returns table (
  parent_id        uuid,
  session_id       uuid,
  session_name     text,
  start_date       date,
  end_date         date,
  is_running       boolean,
  expected         bigint,    -- the family's fees of this session (after concessions)
  due_till_today   bigint,    -- of them, installments already due
  paid_on_time     bigint,    -- paid by each installment's due date (+ grace)
  paid_upfront     bigint,    -- paid by the first installment's due date (+ grace)
  paid_in_session  bigint,    -- paid before the session ended
  paid_after       bigint,    -- paid for this session after it ended
  paid_total       bigint,
  paid_of_due      bigint,    -- paid towards installments already due
  remaining        bigint,
  avg_lag_days     integer,   -- amount-weighted days after the due date
  payments         integer,   -- receipts dated in this session (any child)
  behaviour        text
)
language plpgsql stable security definer set search_path = public, pi as $$
#variable_conflict use_column
declare
  v_today date := public.fees_today();
  v_grace integer := (select on_time_grace_days from pi.settings where id = 1);
begin
  perform pi.assert(pi.can_read());
  return query
  with fam as (
    select st.id as sid, st.parent_id as pid from public.students st
     where st.parent_id is not null and (p_parent is null or st.parent_id = p_parent)
  ),
  ch as (
    select f.pid, c.id as cid, c.session_id as sess, c.net_amount as amt, i.due_date as due,
           min(i.due_date) over (partition by c.session_id) as first_due
      from public.student_charges c
      join fam f on f.sid = c.student_id
      join public.installments i on i.id = c.installment_id
  ),
  al as (
    select ch.pid, ch.sess, ch.due, ch.first_due, a.paid_on, a.amount
      from public.allocations a join ch on ch.cid = a.charge_id
  ),
  exp as (
    select pid, sess, sum(amt)::bigint as e, coalesce(sum(amt) filter (where due <= v_today), 0)::bigint as d
      from ch group by pid, sess
  ),
  paid as (
    select al.pid, al.sess,
           coalesce(sum(al.amount) filter (where al.paid_on <= al.due + v_grace), 0)::bigint as on_time,
           coalesce(sum(al.amount) filter (where al.paid_on <= al.first_due + v_grace), 0)::bigint as upfront,
           coalesce(sum(al.amount) filter (where al.paid_on <= s.end_date), 0)::bigint as in_sess,
           coalesce(sum(al.amount) filter (where al.paid_on > s.end_date), 0)::bigint as after,
           coalesce(sum(al.amount), 0)::bigint as total,
           coalesce(sum(al.amount) filter (where al.due <= v_today), 0)::bigint as of_due,
           round(sum(al.amount * greatest(0, al.paid_on - al.due)) / nullif(sum(al.amount), 0))::integer as lag
      from al join public.academic_sessions s on s.id = al.sess
     group by al.pid, al.sess
  ),
  rc as (
    select f.pid, p.session_id as sess, count(*)::integer as n
      from public.payments p join fam f on f.sid = p.student_id
     where p.amount > 0 and not exists (select 1 from public.payments r where r.reverses_payment_id = p.id)
     group by f.pid, p.session_id
  ),
  x as (
    select e.pid, s.id as sess, s.name, s.start_date as sd, s.end_date as ed, (v_today <= s.end_date) as running,
           e.e, e.d, coalesce(p.on_time, 0) as ot, coalesce(p.upfront, 0) as up, coalesce(p.in_sess, 0) as ins,
           coalesce(p.after, 0) as aft, coalesce(p.total, 0) as tot, coalesce(p.of_due, 0) as od, p.lag,
           coalesce(rc.n, 0) as n
      from exp e
      join public.academic_sessions s on s.id = e.sess
      left join paid p on p.pid = e.pid and p.sess = e.sess
      left join rc on rc.pid = e.pid and rc.sess = e.sess
     where s.start_date <= v_today
  )
  select x.pid, x.sess, x.name, x.sd, x.ed, x.running, x.e, x.d, x.ot, x.up, x.ins, x.aft, x.tot, x.od,
         greatest(x.e - x.tot, 0), x.lag, x.n,
         case
           when x.e = 0 then 'no_fees'
           when not x.running then
             case when x.up >= 0.9 * x.e then 'upfront'
                  when x.ot >= 0.85 * x.e then 'on_time'
                  when x.ins >= 0.95 * x.e then 'late_complete'
                  when x.ins >= 0.5 * x.e then 'carries_part'
                  when x.ins > 0 then 'mostly_carried'
                  when x.aft > 0 then 'next_year'
                  else 'unpaid' end
           when x.d = 0 then 'not_due'
           when x.up >= 0.9 * x.e then 'upfront'
           when x.ot >= 0.85 * x.d then 'on_time'
           when x.od >= 0.95 * x.d then 'late_complete'
           when x.od > 0 then 'behind'
           else 'nothing_yet'
         end
    from x;
end $$;

-- Receipts of a family with how much went to this year and to past years (the dots of the fingerprint)
create function pi.fee_receipts(p_parent uuid)
returns table (
  payment_id   uuid,
  paid_on      date,
  session_id   uuid,
  student_id   uuid,
  student_name text,
  amount       bigint,
  to_current   bigint,
  to_past      bigint,
  mode         text,
  cancelled    boolean
)
language plpgsql stable security definer set search_path = public, pi as $$
#variable_conflict use_column
begin
  perform pi.assert(pi.can_read());
  return query
  select p.id, p.paid_on, p.session_id, st.id, st.full_name, p.amount,
         coalesce((select sum(a.amount) from public.allocations a where a.payment_id = p.id and a.session_id = p.session_id), 0)::bigint,
         coalesce((select sum(a.amount) from public.allocations a
                    join public.academic_sessions s on s.id = a.session_id
                   where a.payment_id = p.id and s.end_date < (select start_date from public.academic_sessions where id = p.session_id)), 0)::bigint,
         p.mode::text,
         exists (select 1 from public.payments r where r.reverses_payment_id = p.id)
    from public.payments p
    join public.students st on st.id = p.student_id
   where st.parent_id = p_parent and p.amount > 0
   order by p.paid_on, p.created_at;
end $$;

-- =============================================================================
-- Every family's scores
-- =============================================================================
create function pi.family_scores(p_parent uuid default null)
returns table (
  parent_id            uuid,
  name                 text,
  phone                text,
  children             integer,
  children_list        jsonb,      -- [{id, name, class_name, section}]
  class_names          text[],
  total_due            bigint,     -- due till today incl. past years
  behaviour            text,       -- family-level payment behaviour
  behaviour_label      text,
  trend                text,       -- improving | steady | worsening | null
  sessions_seen        integer,
  payment_reliability  integer,
  capacity             integer,
  capacity_tier        integer,
  willingness          integer,
  engagement           integer,
  satisfaction         integer,
  responsibility       integer,
  advocacy             integer,
  reachability         integer,
  retention_risk       integer,
  quadrant             text,
  evidence             integer,    -- observations + calls + PTMs behind the scores
  confidence           text,       -- low | medium | high
  completeness         integer,    -- % of the profile's key facts known
  consent_status       text,
  risk_flags           text[],
  last_observed_on     date
)
language plpgsql stable security definer set search_path = public, pi as $$
#variable_conflict use_column
declare
  v_today date := public.fees_today();
  v_run   uuid := public.running_session();
  v_half  numeric := (select half_life_days from pi.settings where id = 1);
  v_win   integer := (select risk_window_days from pi.settings where id = 1);
  v_sens  boolean := pi.sees_sensitive();
begin
  perform pi.assert(pi.can_read());
  return query
  with par as (
    select p.* from public.parents p where p_parent is null or p.id = p_parent
  ),
  kids as (
    select st.parent_id as pid, count(*)::integer as n,
           jsonb_agg(jsonb_build_object('id', st.id, 'name', st.full_name, 'class_name', c.name, 'section', e.section,
                                        'status', st.status) order by c.sort_order, st.full_name) as list,
           array_agg(distinct c.name) filter (where c.name is not null) as classes
      from public.students st
      left join public.enrollments e on e.student_id = st.id and e.session_id = v_run
      left join public.classes c on c.id = e.class_id
     where st.parent_id in (select id from par)
     group by st.parent_id
  ),
  bal as (
    select b.parent_id as pid, b.total_overdue as due, b.payment_behaviour as staff_behaviour,
           b.economic_status as econ, b.attitude
      from public.parent_balances(v_run) b
     where b.parent_id in (select id from par)
  ),
  fs as (select * from pi.fee_sessions(p_parent)),
  fam_fee as (
    select f.parent_id as fpid,
           count(*) filter (where not f.is_running and f.expected > 0)::integer as ended,
           count(*) filter (where f.expected > 0)::integer as seen,
           count(*) filter (where not f.is_running and f.remaining > 0)::integer as sessions_owing,
           (array_agg(f.behaviour order by f.start_date desc) filter (where not f.is_running and f.expected > 0))[1] as last_closed,
           (array_agg(f.behaviour order by f.start_date desc) filter (where f.is_running))[1] as running_beh,
           -- on-time share of the last two sessions (running one measured against what is due)
           avg(case when f.is_running then f.paid_on_time::numeric / nullif(f.due_till_today, 0)
                    else f.paid_on_time::numeric / nullif(f.expected, 0) end)
             filter (where f.start_date >= (select coalesce(max(s2.start_date), v_today) from public.academic_sessions s2
                                             where s2.start_date <= v_today) - 400) as on_time_share,
           avg(case when f.is_running then f.paid_of_due::numeric / nullif(f.due_till_today, 0)
                    else f.paid_in_session::numeric / nullif(f.expected, 0) end) as complete_share,
           avg(f.avg_lag_days) as lag,
           (array_agg(f.avg_lag_days order by f.start_date desc) filter (where not f.is_running and f.expected > 0))[1] as lag_prev,
           (array_agg(f.avg_lag_days order by f.start_date desc) filter (where f.is_running and f.due_till_today > 0))[1] as lag_now,
           (array_agg(f.paid_on_time::numeric / nullif(f.expected, 0) order by f.start_date desc)
              filter (where not f.is_running and f.expected > 0))[1] as ot_prev,
           (array_agg(f.paid_on_time::numeric / nullif(f.due_till_today, 0) order by f.start_date desc)
              filter (where f.is_running and f.due_till_today > 0))[1] as ot_now,
           bool_or(f.behaviour = 'upfront') as any_upfront
      from fs f group by f.parent_id
  ),
  prom as (
    select pr.parent_id as pid,
           count(*) filter (where pr.status in ('kept', 'partial', 'broken'))::integer as judged,
           count(*) filter (where pr.status = 'kept')::integer as kept,
           count(*) filter (where pr.status = 'partial')::integer as partial
      from public.parent_promises(p_parent) pr group by pr.parent_id
  ),
  calls as (
    select c.parent_id as cpid,
           count(*)::integer as calls_n,
           count(*) filter (where c.call_date >= v_today - 180)::integer as recent,
           count(*) filter (where c.call_date >= v_today - 180 and c.outcome = 'connected')::integer as recent_ok,
           count(*) filter (where c.outcome = 'wrong_number')::integer as wrong,
           count(*) filter (where c.response = 'refused')::integer as refused,
           count(*) filter (where c.response = 'financial_issue')::integer as fin_issue,
           count(*) filter (where c.response = 'complaint')::integer as complaints,
           count(*) filter (where c.response in ('will_pay', 'already_paid'))::integer as positive,
           count(*) filter (where c.purpose = 'ptm' and c.outcome = 'connected')::integer as ptm_calls
      from public.parent_calls c where c.parent_id in (select id from par) group by c.parent_id
  ),
  ob as (
    select o.parent_id as pid, k.domain, k.code, k.polarity, k.retention, o.observed_on, o.value,
           power(0.5, greatest(v_today - o.observed_on, 0) / v_half) as decay,
           -- a survey score turns into a direction: 9-10 +2, 7-8 +1, 5-6 -1, 0-4 -2
           case when k.code = 'survey_satisfaction' then
                  case when o.value >= 9 then 2 when o.value >= 7 then 1 when o.value >= 5 then -1 else -2 end
                else k.polarity end as dir
      from pi.observations o join pi.observation_codes k on k.code = o.code
     where o.parent_id in (select id from par)
  ),
  dom as (
    select pid, domain,
           sum(dir * decay) filter (where dir > 0) as pos,
           -sum(dir * decay) filter (where dir < 0) as neg,
           count(*)::integer as n
      from ob group by pid, domain
  ),
  dsc as (
    select pid,
           max(pi.evidence_score(pos, neg)) filter (where domain = 'involvement') as involvement,
           max(pi.evidence_score(pos, neg)) filter (where domain = 'relationship') as relationship,
           max(pi.evidence_score(pos, neg)) filter (where domain = 'communication') as communication,
           max(pi.evidence_score(pos, neg)) filter (where domain = 'responsibility') as responsibility,
           max(pi.evidence_score(pos, neg)) filter (where domain = 'child') as child,
           max(pi.evidence_score(pos, neg)) filter (where domain = 'influence') as influence,
           max(pi.evidence_score(pos, neg)) filter (where domain = 'socio_economic') as socio,
           max(pi.evidence_score(pos, neg)) filter (where domain = 'fees') as fees_obs,
           sum(n)::integer as n
      from dom group by pid
  ),
  obx as (
    select pid,
           count(*) filter (where code = 'ptm_attended')::integer as ptm_in,
           count(*) filter (where code = 'ptm_missed')::integer as ptm_out,
           count(*) filter (where code in ('referred_family', 'brought_admission'))::integer as referrals,
           array_remove(array[
             case when bool_or(retention and observed_on >= v_today - v_win and code = 'tc_enquiry') then 'tc_enquiry' end,
             case when bool_or(retention and observed_on >= v_today - v_win and code = 'compared_other_school') then 'comparing_schools' end,
             case when bool_or(retention and observed_on >= v_today - v_win and code = 'negative_word_of_mouth') then 'negative_word_of_mouth' end,
             case when bool_or(retention and observed_on >= v_today - v_win and code = 'relocation_planned') then 'relocation' end,
             case when bool_or(domain = 'stability' and dir < 0 and observed_on >= v_today - v_win and code <> 'relocation_planned') then 'hardship' end
           ], null) as flags,
           max(observed_on) as last_on
      from ob group by pid
  ),
  pro as (select * from pi.profiles where parent_id in (select id from par)),
  base as (
    select p.id as pid, p.name, p.phone, coalesce(k.n, 0) as n, coalesce(k.list, '[]'::jsonb) as list,
           coalesce(k.classes, '{}') as classes, coalesce(b.due, 0)::bigint as due, b.econ, b.attitude,
           ff.*, pr.judged, pr.kept, pr.partial, ca.*, d.involvement, d.relationship, d.communication,
           d.responsibility as resp, d.child, d.influence, d.socio, d.fees_obs, coalesce(d.n, 0) as obs_n,
           coalesce(x.ptm_in, 0) as ptm_in, coalesce(x.ptm_out, 0) as ptm_out, coalesce(x.referrals, 0) as referrals,
           coalesce(x.flags, '{}') as flags, x.last_on,
           pf.capacity_tier as tier, pf.income_band, pf.occupation_type, pf.pta_member, pf.consent_status,
           pf.family_type, pf.decision_maker, pf.preferred_channel, pf.best_time, pf.career_goal, pf.has_smartphone,
           pf.fee_payer, pf.father_education, pf.transport_mode
      from par p
      left join kids k on k.pid = p.id
      left join bal b on b.pid = p.id
      left join fam_fee ff on ff.fpid = p.id
      left join prom pr on pr.pid = p.id
      left join calls ca on ca.cpid = p.id
      left join dsc d on d.pid = p.id
      left join obx x on x.pid = p.id
      left join pro pf on pf.parent_id = p.id
  ),
  s1 as (
    select base.*,
           -- payment reliability: on time (45), complete (25), promptness (10), promises kept (20)
           case when coalesce(seen, 0) = 0 then null else pi.blend(
             100 * least(on_time_share, 1), 45,
             100 * least(complete_share, 1), 25,
             100 - least(coalesce(lag, 0), 180) / 1.8, 10,
             case when judged > 0 then 100.0 * (kept + 0.5 * partial) / judged end, 20,
             fees_obs, 10) end as reliability,
           -- capacity: the 5-tier judgement, else the fees app's economic status, else the income band,
           -- nudged by money signals (financial issue on calls, upfront payment, observations)
           coalesce(
             case tier when 1 then 95 when 2 then 80 when 3 then 60 when 4 then 35 when 5 then 15 end,
             case econ when 'high' then 90 when 'upper_middle' then 75 when 'middle' then 60 when 'lower_middle' then 40 when 'low' then 20 end,
             case income_band when 'gt_20l' then 90 when '10_20l' then 78 when '5_10l' then 62 when '2_5l' then 42 when 'lt_2l' then 22 end,
             case when any_upfront then 75 end
           ) as cap_base
      from base
  ),
  s2 as (
    select s1.*,
           pi.clamp(cap_base - 6 * least(coalesce(fin_issue, 0), 3) + case when any_upfront then 5 else 0 end
                    + coalesce((socio - 50) / 5.0, 0)) as cap,
           -- engagement: PTM attendance, involvement evidence, reachability on calls
           -- (picking up the phone alone is not involvement: needs PTM, involvement or child evidence)
           case when ptm_in + ptm_out = 0 and involvement is null and child is null then null
                else pi.blend(case when ptm_in + ptm_out > 0 then 100.0 * ptm_in / (ptm_in + ptm_out) end, 40,
                              involvement, 40,
                              child, 10,
                              case when coalesce(recent, 0) >= 2 then 100.0 * recent_ok / recent end, 10) end as eng,
           -- satisfaction & trust: relationship evidence, tone, the fees app's attitude, complaints on calls
           pi.blend(relationship, 45,
                    communication, 20,
                    case attitude when 'cooperative' then 80 when 'neutral' then 60 when 'demanding' then 40 when 'difficult' then 25 end, 25,
                    case when coalesce(calls_n, 0) > 0 then greatest(20, 70 - 15 * coalesce(complaints, 0)) end, 10) as sat,
           pi.blend(resp, 70, child, 30) as resp_score,
           case when coalesce(recent, 0) >= 2
                then pi.clamp(100.0 * recent_ok / recent - 20 * least(coalesce(wrong, 0), 2)) end as reach
      from s1
  ),
  s3 as (
    select s2.*,
           -- willingness to pay: reliability, promises and refusals
           case when reliability is null and coalesce(judged, 0) = 0 then null
                else pi.clamp(coalesce(reliability, 50)
                              + case when judged > 0 then 20.0 * (kept + 0.5 * partial) / judged - 10 else 0 end
                              - 12 * least(coalesce(refused, 0), 3)) end as will,
           -- advocacy needs a direct sign (influence, PTA, referrals); satisfaction only shades it
           case when influence is null and not coalesce(pta_member, false) and referrals = 0 then null
                else pi.blend(influence, 50,
                              case when pta_member then 85 end, 15,
                              case when referrals > 0 then least(100, 70 + 10 * referrals) end, 20,
                              sat, 15) end as adv
      from s2
  )
  select s3.pid, s3.name, s3.phone, s3.n, s3.list, s3.classes, s3.due,
         case when coalesce(s3.sessions_owing, 0) >= 2 then 'multi_year_dues'
              when s3.seen is null or s3.seen = 0 then 'new'
              when s3.last_closed is not null then s3.last_closed
              else coalesce(s3.running_beh, 'new') end,
         pi.behaviour_label(case when coalesce(s3.sessions_owing, 0) >= 2 then 'multi_year_dues'
                                 when s3.seen is null or s3.seen = 0 then 'new'
                                 when s3.last_closed is not null then s3.last_closed
                                 else coalesce(s3.running_beh, 'new') end),
         case when s3.ot_prev is null or s3.ot_now is null then null
              when s3.ot_now - s3.ot_prev >= 0.15 or coalesce(s3.lag_prev - s3.lag_now, 0) >= 30 then 'improving'
              when s3.ot_prev - s3.ot_now >= 0.15 or coalesce(s3.lag_now - s3.lag_prev, 0) >= 30 then 'worsening'
              else 'steady' end,
         coalesce(s3.seen, 0),
         s3.reliability, s3.cap,
         coalesce(s3.tier, case when s3.cap >= 88 then 1 when s3.cap >= 70 then 2 when s3.cap >= 50 then 3
                                when s3.cap >= 28 then 4 when s3.cap is not null then 5 end)::integer,
         s3.will, s3.eng, s3.sat, s3.resp_score, s3.adv, s3.reach,
         -- retention risk (higher = more likely to leave)
         pi.clamp(10
                  + case when 'tc_enquiry' = any(s3.flags) or 'relocation' = any(s3.flags) then 45 else 0 end
                  + case when 'comparing_schools' = any(s3.flags) or 'negative_word_of_mouth' = any(s3.flags) then 20 else 0 end
                  + case when 'hardship' = any(s3.flags) then 10 else 0 end
                  + case when s3.sat < 60 then (60 - s3.sat) * 0.6 else 0 end
                  + case when s3.eng < 50 then (50 - s3.eng) * 0.3 else 0 end
                  + case when coalesce(s3.sessions_owing, 0) >= 2 then 12 else 0 end
                  + case when s3.reliability < 40 then 8 else 0 end),
         case when s3.cap is null or s3.will is null then null
              when s3.cap >= 50 and s3.will >= 50 then 'can_will'
              when s3.cap >= 50 then 'can_wont'
              when s3.will >= 50 then 'cant_will'
              else 'cant_wont' end,
         (s3.obs_n + coalesce(s3.calls_n, 0) + coalesce(s3.judged, 0))::integer,
         case when coalesce(s3.seen, 0) >= 2 and s3.obs_n + coalesce(s3.calls_n, 0) >= 8 then 'high'
              when coalesce(s3.seen, 0) >= 1 and s3.obs_n + coalesce(s3.calls_n, 0) >= 3 then 'medium'
              else 'low' end,
         (100 * (  (s3.family_type is not null)::int + (s3.decision_maker is not null)::int + (s3.fee_payer is not null)::int
                 + (s3.occupation_type is not null)::int + (s3.income_band is not null or s3.tier is not null)::int
                 + (s3.father_education is not null)::int + (s3.preferred_channel is not null)::int
                 + (s3.best_time is not null)::int + (s3.career_goal is not null)::int + (s3.has_smartphone is not null)::int
                 + (s3.transport_mode is not null)::int + (coalesce(s3.consent_status, 'not_asked') <> 'not_asked')::int) / 12)::integer,
         coalesce(s3.consent_status, 'not_asked'),
         case when v_sens then s3.flags else array_remove(array_remove(s3.flags, 'hardship'), 'relocation') end,
         s3.last_on
    from s3;
end $$;

-- =============================================================================
-- One family: everything, plus the approach and the gaps
-- =============================================================================
create function pi.parent_360(p_parent uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pi as $$
declare
  v_sens   boolean := pi.sees_sensitive();
  v_today  date := public.fees_today();
  v_half   numeric := (select half_life_days from pi.settings where id = 1);
  v_par    public.parents;
  v_prof   pi.profiles;
  v_sc     record;
  v_fs     jsonb;
  v_rc     jsonb;
  v_inst   jsonb;
  v_dom    jsonb;
  v_calls  jsonb;
  v_prom   jsonb;
  v_obs    jsonb;
  v_conc   jsonb;
  v_hist   jsonb;
  v_gaps   jsonb := '[]';
  v_appr   jsonb := '[]';
  v_chan   text;
  v_time   text;
begin
  perform pi.assert(pi.can_read());
  select * into v_par from public.parents where id = p_parent;
  if not found then return null; end if;
  select * into v_prof from pi.profiles where parent_id = p_parent;
  select * into v_sc from pi.family_scores(p_parent);

  select coalesce(jsonb_agg(to_jsonb(f) - 'parent_id' || jsonb_build_object('behaviour_label', pi.behaviour_label(f.behaviour))
                            order by f.start_date), '[]')
    into v_fs from pi.fee_sessions(p_parent) f;
  select coalesce(jsonb_agg(to_jsonb(r) order by r.paid_on), '[]') into v_rc from pi.fee_receipts(p_parent) r;
  select coalesce(jsonb_agg(jsonb_build_object('session_id', i.session_id, 'number', i.number, 'name', i.name, 'due_date', i.due_date)
                            order by i.due_date), '[]')
    into v_inst from public.installments i
   where i.session_id in (select (e->>'session_id')::uuid from jsonb_array_elements(v_fs) e);

  -- per domain: score from evidence, count, latest date (sensitive domains only for admin / principal)
  select coalesce(jsonb_agg(jsonb_build_object(
           'key', d.key, 'label', d.label, 'sensitive', d.sensitive, 'hidden', d.sensitive and not v_sens,
           'score', case when d.sensitive and not v_sens then null else x.score end,
           'count', case when d.sensitive and not v_sens then null else coalesce(x.n, 0) end,
           'last_on', case when d.sensitive and not v_sens then null else x.last_on end)
         order by d.sort_order), '[]')
    into v_dom
    from pi.domains d
    left join lateral (
      select pi.evidence_score(sum(dir * w) filter (where dir > 0), -sum(dir * w) filter (where dir < 0)) as score,
             count(*)::integer as n, max(o.observed_on) as last_on
        from (select o.observed_on, power(0.5, greatest(v_today - o.observed_on, 0) / v_half) as w,
                     case when k.code = 'survey_satisfaction' then
                            case when o.value >= 9 then 2 when o.value >= 7 then 1 when o.value >= 5 then -1 else -2 end
                          else k.polarity end as dir
                from pi.observations o join pi.observation_codes k on k.code = o.code
               where o.parent_id = p_parent and k.domain = d.key) o
    ) x on true;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', o.id, 'code', o.code, 'label', k.label, 'domain', k.domain, 'polarity', k.polarity,
           'observed_on', o.observed_on, 'source', o.source, 'basis', o.basis, 'value', o.value, 'note', o.note,
           'student_id', o.student_id, 'student_name', st.full_name, 'by', pr.full_name, 'created_by', o.created_by,
           'created_at', o.created_at, 'event', ev.name)
         order by o.observed_on desc, o.created_at desc), '[]')
    into v_obs
    from pi.observations o
    join pi.observation_codes k on k.code = o.code
    left join public.students st on st.id = o.student_id
    left join public.profiles pr on pr.id = o.created_by
    left join pi.events ev on ev.id = o.event_id
   where o.parent_id = p_parent and (v_sens or not k.sensitive);

  -- what worries them, most mentioned first
  select coalesce(jsonb_agg(jsonb_build_object('code', code, 'label', label, 'count', n, 'last_on', last_on) order by n desc, last_on desc), '[]')
    into v_conc
    from (select k.code, k.label, count(*)::integer as n, max(o.observed_on) as last_on
            from pi.observations o join pi.observation_codes k on k.code = o.code
           where o.parent_id = p_parent and k.domain = 'concerns'
           group by k.code, k.label) c;

  select jsonb_build_object(
           'total', count(*), 'connected', count(*) filter (where outcome = 'connected'),
           'last_on', max(call_date),
           'by_purpose', coalesce(jsonb_object_agg(purpose, n) filter (where purpose is not null), '{}'),
           'responses', (select coalesce(jsonb_object_agg(response, n2), '{}') from (
                           select response, count(*) as n2 from public.parent_calls
                            where parent_id = p_parent and response is not null group by response) r),
           'recent', (select coalesce(jsonb_agg(jsonb_build_object('call_date', c.call_date, 'outcome', c.outcome, 'purpose', c.purpose,
                                                                   'response', c.response, 'summary', c.summary, 'picked_by', c.picked_by)
                                                order by c.called_at desc), '[]')
                        from (select * from public.parent_calls where parent_id = p_parent order by called_at desc limit 8) c))
    into v_calls
    from (select c.*, count(*) over (partition by c.purpose) as n from public.parent_calls c where c.parent_id = p_parent) c;

  select jsonb_build_object('total', count(*),
                            'kept', count(*) filter (where status = 'kept'),
                            'partial', count(*) filter (where status = 'partial'),
                            'broken', count(*) filter (where status = 'broken'),
                            'pending', count(*) filter (where status = 'pending'),
                            'list', coalesce(jsonb_agg(jsonb_build_object('made_on', made_on, 'promised_date', promised_date,
                                                       'promised_amount', promised_amount, 'paid', paid, 'status', status, 'timing', timing)
                                                       order by made_on desc), '[]'))
    into v_prom from public.parent_promises(p_parent);

  select coalesce(jsonb_agg(jsonb_build_object('taken_on', taken_on, 'scores', scores) order by taken_on), '[]')
    into v_hist from pi.score_snapshots where parent_id = p_parent;

  -- what we can't tell yet
  if coalesce(v_sc.sessions_seen, 0) < 2 then
    v_gaps := v_gaps || jsonb_build_array(jsonb_build_object('domain', 'fees', 'text',
      case when coalesce(v_sc.sessions_seen, 0) = 0 then 'No fee history yet: payment behaviour is unknown.'
           else 'Only one year of fee history: the behaviour may not be typical.' end));
  end if;
  if v_prof.parent_id is null or (v_prof.capacity_tier is null and v_prof.income_band is null and v_par.economic_status is null) then
    v_gaps := v_gaps || jsonb_build_array(jsonb_build_object('domain', 'socio_economic', 'text', 'Means not recorded: capacity to pay is a guess from payments.'));
  end if;
  if not exists (select 1 from pi.observations o join pi.observation_codes k on k.code = o.code
                  where o.parent_id = p_parent and k.code in ('ptm_attended', 'ptm_missed')) then
    v_gaps := v_gaps || jsonb_build_array(jsonb_build_object('domain', 'involvement', 'text', 'No PTM attendance recorded.'));
  end if;
  if v_prof.career_goal is null then
    v_gaps := v_gaps || jsonb_build_array(jsonb_build_object('domain', 'aspirations', 'text', 'We don''t know what they want for the child.'));
  end if;
  if jsonb_array_length(v_conc) = 0 and v_par.concerns is null then
    v_gaps := v_gaps || jsonb_build_array(jsonb_build_object('domain', 'concerns', 'text', 'Their concerns about the child are not recorded.'));
  end if;
  if v_prof.preferred_channel is null and v_par.best_time_to_call is null then
    v_gaps := v_gaps || jsonb_build_array(jsonb_build_object('domain', 'communication', 'text', 'Preferred channel and time are unknown.'));
  end if;
  if coalesce(v_prof.consent_status, 'not_asked') = 'not_asked' then
    v_gaps := v_gaps || jsonb_build_array(jsonb_build_object('domain', 'meta', 'text', 'Consent not asked yet: tell the family what is recorded and why.'));
  end if;

  -- how to approach them
  v_chan := coalesce(v_prof.preferred_channel, case when v_prof.whatsapp_ok then 'whatsapp' end, 'call');
  v_time := coalesce(v_prof.best_time, v_par.best_time_to_call);
  v_appr := v_appr || jsonb_build_array(jsonb_build_object('kind', 'channel', 'text',
    'Reach them by ' || case v_chan when 'whatsapp' then 'WhatsApp' when 'sms' then 'SMS' when 'in_person' then 'meeting in person'
                                    when 'app' then 'the school app' else 'phone call' end
    || coalesce(', ' || case v_time when 'morning' then 'in the morning' when 'afternoon' then 'in the afternoon'
                                    when 'evening' then 'in the evening' when 'late_evening' then 'late evening'
                                    when 'weekend' then 'at the weekend' else v_time end, '')
    || coalesce(' in ' || v_prof.preferred_language, '')
    || coalesce(case when v_prof.primary_contact is not null then '; ask for the ' || v_prof.primary_contact end, '') || '.'));
  if v_sc.quadrant is not null then
    v_appr := v_appr || jsonb_build_array(jsonb_build_object('kind', 'fees', 'text', case v_sc.quadrant
      when 'can_will'  then 'A light reminder is enough; thank them when they pay. Don''t over-call.'
      when 'can_wont'  then 'Be clear and firm: name the amount and a date. If promises keep breaking, involve the principal.'
      when 'cant_will' then 'Offer a plan in smaller parts or check concession eligibility; agree dates they can actually keep.'
      when 'cant_wont' then 'Fee calls rarely work here. Meet in person, understand the situation, and decide on support or next steps.'
    end));
  end if;
  if v_sc.satisfaction is not null and v_sc.satisfaction < 45 then
    v_appr := v_appr || jsonb_build_array(jsonb_build_object('kind', 'relationship', 'text',
      'Trust is low: listen first and settle open complaints before asking for anything.'));
  end if;
  if v_sc.retention_risk >= 50 then
    v_appr := v_appr || jsonb_build_array(jsonb_build_object('kind', 'retention', 'text',
      'Signs they may leave: have the class teacher or principal meet them about the child''s progress.'));
  end if;
  if v_sc.engagement is not null and v_sc.engagement < 40 then
    v_appr := v_appr || jsonb_build_array(jsonb_build_object('kind', 'involvement', 'text',
      'Low involvement: invite them personally to the next PTM and share one specific thing about the child.'));
  end if;
  if jsonb_array_length(v_conc) > 0 then
    v_appr := v_appr || jsonb_build_array(jsonb_build_object('kind', 'concerns', 'text',
      'Open with their main concern — ' || (v_conc->0->>'label') || '.'));
  end if;
  if v_prof.career_goal is not null and v_prof.career_goal not in ('undecided', 'other') then
    v_appr := v_appr || jsonb_build_array(jsonb_build_object('kind', 'aspirations', 'text',
      'Connect the conversation to their goal for the child (' || replace(v_prof.career_goal, '_', ' ') || ').'));
  end if;

  return jsonb_build_object(
    'parent', to_jsonb(v_par),
    'profile', case when v_prof.parent_id is null then null else to_jsonb(v_prof) end,
    'guardians', (select coalesce(jsonb_agg(to_jsonb(g) order by g.relation, g.created_at), '[]') from pi.guardians g where g.parent_id = p_parent),
    'scores', to_jsonb(v_sc),
    'capacity_label', pi.capacity_label(v_sc.capacity_tier),
    'quadrant_label', pi.quadrant_label(v_sc.quadrant),
    'fee_sessions', v_fs,
    'receipts', v_rc,
    'installments', v_inst,
    'domains', v_dom,
    'observations', v_obs,
    'concerns', v_conc,
    'calls', v_calls,
    'promises', v_prom,
    'history', v_hist,
    'gaps', v_gaps,
    'approach', v_appr,
    'sees_sensitive', v_sens,
    'can_edit', pi.can_edit()
  );
end $$;

-- =============================================================================
-- The whole school
-- =============================================================================
create function pi.school_overview()
returns jsonb
language plpgsql stable security definer set search_path = public, pi as $$
declare
  v jsonb;
  v_today date := public.fees_today();
  v_run uuid := public.running_session();
begin
  perform pi.assert(pi.can_edit(), 'Only admin, accountant and principal see school-wide parent analytics');
  with _pi_fs as materialized (select * from pi.family_scores())
  select jsonb_build_object(
    'families', (select count(*) from _pi_fs where children > 0),
    'profiled', (select count(*) from pi.profiles),
    'with_consent', (select count(*) from pi.profiles where consent_status = 'given'),
    'observations_90d', (select count(*) from pi.observations where observed_on >= v_today - 90),
    'avg', (select jsonb_build_object(
              'payment_reliability', round(avg(payment_reliability)), 'capacity', round(avg(capacity)),
              'engagement', round(avg(engagement)), 'satisfaction', round(avg(satisfaction)),
              'responsibility', round(avg(responsibility)), 'advocacy', round(avg(advocacy)),
              'retention_risk', round(avg(retention_risk)), 'completeness', round(avg(completeness)))
              from _pi_fs where children > 0),
    'behaviours', (select coalesce(jsonb_agg(jsonb_build_object('key', behaviour, 'label', pi.behaviour_label(behaviour),
                                                                'families', n, 'due', due) order by n desc), '[]')
                     from (select behaviour, count(*) as n, sum(total_due) as due from _pi_fs where children > 0 group by behaviour) b),
    'quadrants', (select coalesce(jsonb_agg(jsonb_build_object('key', quadrant, 'label', coalesce(pi.quadrant_label(quadrant), 'Not enough data'),
                                                               'families', n, 'due', due)), '[]')
                    from (select quadrant, count(*) as n, sum(total_due) as due from _pi_fs where children > 0 group by quadrant) q),
    'capacity_tiers', (select coalesce(jsonb_agg(jsonb_build_object('tier', capacity_tier, 'label', coalesce(pi.capacity_label(capacity_tier), 'Unknown'),
                                                                    'families', n, 'due', due) order by capacity_tier nulls last), '[]')
                         from (select capacity_tier, count(*) as n, sum(total_due) as due from _pi_fs where children > 0 group by capacity_tier) t),
    'trends', (select coalesce(jsonb_object_agg(coalesce(trend, 'unknown'), n), '{}')
                 from (select trend, count(*) as n from _pi_fs where children > 0 group by trend) t),
    'at_risk', (select coalesce(jsonb_agg(jsonb_build_object('parent_id', parent_id, 'name', name, 'children_list', children_list,
                                                             'retention_risk', retention_risk, 'satisfaction', satisfaction,
                                                             'risk_flags', risk_flags, 'total_due', total_due)
                                          order by retention_risk desc, total_due desc), '[]')
                  from (select * from _pi_fs where children > 0 and retention_risk >= 40 order by retention_risk desc, total_due desc limit 15) r),
    'champions', (select coalesce(jsonb_agg(jsonb_build_object('parent_id', parent_id, 'name', name, 'children_list', children_list,
                                                               'advocacy', advocacy, 'satisfaction', satisfaction) order by advocacy desc), '[]')
                    from (select * from _pi_fs where children > 0 and advocacy >= 65 order by advocacy desc limit 10) c),
    'classes', (select coalesce(jsonb_agg(jsonb_build_object('class_name', cls, 'families', n,
                                                             'payment_reliability', rel, 'engagement', eng, 'satisfaction', sat,
                                                             'retention_risk', risk, 'due', due) order by ord), '[]')
                  from (select c.name as cls, min(c.sort_order) as ord, count(distinct f.parent_id) as n,
                               round(avg(f.payment_reliability)) as rel, round(avg(f.engagement)) as eng,
                               round(avg(f.satisfaction)) as sat, round(avg(f.retention_risk)) as risk,
                               sum(f.total_due) as due
                          from _pi_fs f
                          join public.students st on st.parent_id = f.parent_id
                          join public.enrollments e on e.student_id = st.id and e.session_id = v_run
                          join public.classes c on c.id = e.class_id
                         group by c.name) k),
    'concerns', (select coalesce(jsonb_agg(jsonb_build_object('code', code, 'label', label, 'families', n) order by n desc), '[]')
                   from (select k.code, k.label, count(distinct o.parent_id) as n
                           from pi.observations o join pi.observation_codes k on k.code = o.code
                          where k.domain = 'concerns' and o.observed_on >= v_today - 365
                          group by k.code, k.label) c),
    'career_goals', (select coalesce(jsonb_agg(jsonb_build_object('key', career_goal, 'families', n) order by n desc), '[]')
                       from (select career_goal, count(*) as n from pi.profiles where career_goal is not null group by career_goal) g),
    'channels', (select coalesce(jsonb_agg(jsonb_build_object('key', preferred_channel, 'families', n) order by n desc), '[]')
                   from (select preferred_channel, count(*) as n from pi.profiles where preferred_channel is not null group by preferred_channel) g),
    'coverage', (select coalesce(jsonb_agg(jsonb_build_object('key', d.key, 'label', d.label,
                                                              'families', (select count(distinct o.parent_id) from pi.observations o
                                                                             join pi.observation_codes k on k.code = o.code
                                                                            where k.domain = d.key)) order by d.sort_order), '[]')
                   from pi.domains d where pi.sees_sensitive() or not d.sensitive),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'name', e.name, 'held_on', e.held_on,
                                                            'class_name', c.name,
                                                            'attended', (select count(*) from pi.observations o where o.event_id = e.id
                                                                          and o.code in ('ptm_attended', 'event_participated')),
                                                            'missed', (select count(*) from pi.observations o where o.event_id = e.id
                                                                        and o.code in ('ptm_missed', 'event_skipped')))
                                         order by e.held_on desc), '[]')
                 from (select * from pi.events order by held_on desc limit 10) e left join public.classes c on c.id = e.class_id)
  ) into v;
  return v;
end $$;

-- Families a teacher may log observations for (names and classes only, no fee data)
create function pi.find_families(p_query text default null, p_class uuid default null, p_limit integer default 30,
                                 p_parent uuid default null)
returns table (parent_id uuid, name text, phone text, children jsonb)
language plpgsql stable security definer set search_path = public, pi as $$
#variable_conflict use_column
declare v_run uuid := public.running_session();
        q text := lower(trim(coalesce(p_query, '')));
begin
  perform pi.assert(pi.can_observe());
  return query
  select p.id, p.name, case when pi.can_read() then p.phone end,
         jsonb_agg(jsonb_build_object('id', st.id, 'name', st.full_name, 'class_name', c.name, 'section', e.section)
                   order by c.sort_order, st.full_name)
    from public.parents p
    join public.students st on st.parent_id = p.id and st.status = 'active'
    left join public.enrollments e on e.student_id = st.id and e.session_id = v_run
    left join public.classes c on c.id = e.class_id
   where (p_parent is null or p.id = p_parent)
     and (p_class is null or exists (select 1 from public.students s2 join public.enrollments e2 on e2.student_id = s2.id
                                      where s2.parent_id = p.id and e2.session_id = v_run and e2.class_id = p_class))
     and (q = '' or lower(p.name) like '%' || q || '%' or p.phone like '%' || regexp_replace(q, '\D', '', 'g') || '%' and regexp_replace(q, '\D', '', 'g') <> ''
          or exists (select 1 from public.students s3 where s3.parent_id = p.id and s3.search_text like '%' || q || '%'))
   group by p.id, p.name, p.phone
   order by p.name
   limit greatest(1, least(coalesce(p_limit, 30), 200));
end $$;

-- What every signed-in screen needs: the school's name and its classes (teachers cannot read fee tables)
create function pi.bootstrap()
returns jsonb
language plpgsql stable security definer set search_path = public, pi as $$
begin
  perform pi.assert(pi.can_observe());
  return jsonb_build_object(
    'school_name', (select school_name from public.school_settings where id = 1),
    'classes', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'sort_order', sort_order)
                                          order by sort_order, name), '[]')
                  from public.classes where is_active));
end $$;

-- PTMs and events, newest first, with how many came
create function pi.event_list(p_limit integer default 50)
returns table (id uuid, kind text, name text, held_on date, class_name text, attended integer, missed integer)
language plpgsql stable security definer set search_path = public, pi as $$
#variable_conflict use_column
begin
  perform pi.assert(pi.can_observe());
  return query
  select e.id, e.kind, e.name, e.held_on, c.name,
         (select count(*)::integer from pi.observations o where o.event_id = e.id and o.code in ('ptm_attended', 'event_participated')),
         (select count(*)::integer from pi.observations o where o.event_id = e.id and o.code in ('ptm_missed', 'event_skipped'))
    from pi.events e left join public.classes c on c.id = e.class_id
   order by e.held_on desc, e.created_at desc
   limit greatest(1, least(coalesce(p_limit, 50), 500));
end $$;

-- Audit rows for writes made here. public.audit() is for fee writers only (hardening migration); these writes
-- are made by principals, callers and teachers too. Not SECURITY DEFINER: it runs inside the pi.* functions
-- below, which already run as the owner.
create function pi.audit(p_action text, p_entity text, p_entity_id text, p_details jsonb default null)
returns void language sql set search_path = public as $$
  insert into public.audit_log (action, entity, entity_id, details) values (p_action, p_entity, p_entity_id, p_details)
$$;

-- =============================================================================
-- Writes
-- =============================================================================
create function pi.save_profile(p_parent uuid, p_data jsonb)
returns void
language plpgsql security definer set search_path = public, pi as $$
declare
  v_row pi.profiles;
  v_bad text;
begin
  perform pi.assert(pi.can_edit(), 'Only admin, accountant and principal can edit a family profile');
  if not exists (select 1 from public.parents where id = p_parent) then raise exception 'Family not found'; end if;
  select k into v_bad from jsonb_object_keys(coalesce(p_data, '{}')) k
   where k in ('parent_id', 'created_at', 'updated_at', 'updated_by') limit 1;
  if v_bad is not null then raise exception 'Cannot change %', v_bad; end if;

  insert into pi.profiles (parent_id) values (p_parent) on conflict (parent_id) do nothing;
  select * into v_row from pi.profiles where parent_id = p_parent;
  v_row := jsonb_populate_record(v_row, p_data);
  if p_data ? 'consent_status' and v_row.consent_status <> 'not_asked' and not (p_data ? 'consent_on') then
    v_row.consent_on := public.fees_today();
  end if;
  update pi.profiles set
    family_type = v_row.family_type, decision_maker = v_row.decision_maker, fee_payer = v_row.fee_payer,
    primary_contact = v_row.primary_contact, distance_km = v_row.distance_km, transport_mode = v_row.transport_mode,
    home_languages = coalesce(v_row.home_languages, '{}'), occupation_type = v_row.occupation_type,
    income_band = v_row.income_band, income_seasonal = v_row.income_seasonal,
    income_peak_months = coalesce(v_row.income_peak_months, '{}'), father_education = v_row.father_education,
    mother_education = v_row.mother_education, capacity_tier = v_row.capacity_tier, capacity_basis = v_row.capacity_basis,
    fee_support = v_row.fee_support, preferred_channel = v_row.preferred_channel,
    preferred_language = nullif(trim(v_row.preferred_language), ''), best_time = v_row.best_time,
    career_goal = v_row.career_goal, expected_level = v_row.expected_level, wants_coaching = v_row.wants_coaching,
    higher_ed_plan = v_row.higher_ed_plan, pta_member = coalesce(v_row.pta_member, false),
    community_role = nullif(trim(v_row.community_role), ''), has_smartphone = v_row.has_smartphone,
    uses_app = v_row.uses_app, pays_online = v_row.pays_online, whatsapp_ok = v_row.whatsapp_ok,
    consent_status = coalesce(v_row.consent_status, 'not_asked'), consent_on = v_row.consent_on,
    notes = nullif(trim(v_row.notes), ''), updated_by = public.current_user_id()
  where parent_id = p_parent;
  perform pi.audit('pi.save_profile', 'parent', p_parent::text, p_data);
end $$;

create function pi.save_guardian(p_parent uuid, p_data jsonb, p_id uuid default null)
returns uuid
language plpgsql security definer set search_path = public, pi as $$
declare v_id uuid;
begin
  perform pi.assert(pi.can_edit(), 'Only admin, accountant and principal can edit a family profile');
  if p_id is null then
    insert into pi.guardians (parent_id, relation, name, phone, occupation_type, education, lives_with_child,
                              is_decision_maker, is_fee_payer, is_primary_contact)
    values (p_parent, p_data->>'relation', trim(p_data->>'name'), public.normalize_phone(p_data->>'phone'),
            nullif(p_data->>'occupation_type', ''), nullif(p_data->>'education', ''),
            coalesce((p_data->>'lives_with_child')::boolean, true), coalesce((p_data->>'is_decision_maker')::boolean, false),
            coalesce((p_data->>'is_fee_payer')::boolean, false), coalesce((p_data->>'is_primary_contact')::boolean, false))
    returning id into v_id;
  else
    update pi.guardians set
      relation = p_data->>'relation', name = trim(p_data->>'name'), phone = public.normalize_phone(p_data->>'phone'),
      occupation_type = nullif(p_data->>'occupation_type', ''), education = nullif(p_data->>'education', ''),
      lives_with_child = coalesce((p_data->>'lives_with_child')::boolean, true),
      is_decision_maker = coalesce((p_data->>'is_decision_maker')::boolean, false),
      is_fee_payer = coalesce((p_data->>'is_fee_payer')::boolean, false),
      is_primary_contact = coalesce((p_data->>'is_primary_contact')::boolean, false)
    where id = p_id and parent_id = p_parent returning id into v_id;
    if v_id is null then raise exception 'Family member not found'; end if;
  end if;
  perform pi.audit('pi.save_guardian', 'parent', p_parent::text, p_data);
  return v_id;
end $$;

create function pi.delete_guardian(p_id uuid)
returns void
language plpgsql security definer set search_path = public, pi as $$
begin
  perform pi.assert(pi.can_edit(), 'Only admin, accountant and principal can edit a family profile');
  delete from pi.guardians where id = p_id;
  if not found then raise exception 'Family member not found'; end if;
end $$;

create function pi.add_observation(p_parent uuid, p_code text, p_observed_on date default null, p_source text default 'other',
                                   p_basis text default 'observed', p_value numeric default null, p_note text default null,
                                   p_student uuid default null, p_event uuid default null)
returns uuid
language plpgsql security definer set search_path = public, pi as $$
declare
  k pi.observation_codes;
  v_id uuid;
  v_role public.app_role := public.current_app_role();
begin
  perform pi.assert(pi.can_observe(), 'You can''t record observations');
  select * into k from pi.observation_codes where code = p_code;
  if not found then raise exception 'Unknown observation "%"', p_code using errcode = 'P0001'; end if;
  if v_role = 'teacher' and not k.teacher_ok then
    raise exception 'Teachers can''t record this observation' using errcode = '42501';
  end if;
  if not exists (select 1 from public.parents where id = p_parent) then raise exception 'Family not found' using errcode = 'P0001'; end if;
  if p_student is not null and not exists (select 1 from public.students where id = p_student and parent_id = p_parent) then
    raise exception 'That child is not in this family' using errcode = 'P0001';
  end if;
  if coalesce(p_observed_on, public.fees_today()) > public.fees_today() then
    raise exception 'The date can''t be in the future' using errcode = 'P0001';
  end if;
  if k.needs_value and p_value is null then raise exception 'Enter a score from 0 to 10' using errcode = 'P0001'; end if;
  insert into pi.observations (parent_id, student_id, code, observed_on, source, basis, value, note, event_id)
  values (p_parent, p_student, p_code, coalesce(p_observed_on, public.fees_today()), coalesce(p_source, 'other'),
          coalesce(p_basis, 'observed'), case when k.needs_value then p_value end, nullif(trim(p_note), ''), p_event)
  returning id into v_id;
  return v_id;
end $$;

-- Remove an observation: its author on the same day, or admin / accountant / principal
create function pi.delete_observation(p_id uuid)
returns void
language plpgsql security definer set search_path = public, pi as $$
declare o pi.observations;
begin
  select * into o from pi.observations where id = p_id;
  if not found then raise exception 'Observation not found' using errcode = 'P0001'; end if;
  perform pi.assert(pi.can_edit() or (o.created_by = public.current_user_id() and o.created_at > now() - interval '1 day'),
                    'You can only remove your own observations on the day you made them');
  delete from pi.observations where id = p_id;
  perform pi.audit('pi.delete_observation', 'parent', o.parent_id::text, to_jsonb(o));
end $$;

-- A PTM or event with who came and who did not (each family once per event)
create function pi.record_event(p_kind text, p_name text, p_held_on date, p_class uuid default null,
                                p_attended uuid[] default '{}', p_missed uuid[] default '{}')
returns uuid
language plpgsql security definer set search_path = public, pi as $$
declare
  v_id uuid;
  v_in text := case p_kind when 'ptm' then 'ptm_attended' else 'event_participated' end;
  v_out text := case p_kind when 'ptm' then 'ptm_missed' else 'event_skipped' end;
begin
  perform pi.assert(pi.can_observe(), 'You can''t record events');
  if p_kind not in ('ptm', 'event', 'workshop') then raise exception 'Choose PTM, event or workshop' using errcode = 'P0001'; end if;
  if p_held_on > public.fees_today() then raise exception 'The date can''t be in the future' using errcode = 'P0001'; end if;
  if coalesce(array_length(p_attended, 1), 0) + coalesce(array_length(p_missed, 1), 0) = 0 then
    raise exception 'Mark at least one family' using errcode = 'P0001';
  end if;
  if p_attended && p_missed then raise exception 'A family can''t both come and miss' using errcode = 'P0001'; end if;
  insert into pi.events (kind, name, held_on, class_id) values (p_kind, trim(p_name), p_held_on, p_class) returning id into v_id;
  insert into pi.observations (parent_id, code, observed_on, source, basis, event_id)
  select distinct x, v_in, p_held_on, case when p_kind = 'ptm' then 'ptm' else 'event' end, 'observed', v_id
    from unnest(p_attended) x where exists (select 1 from public.parents where id = x);
  insert into pi.observations (parent_id, code, observed_on, source, basis, event_id)
  select distinct x, v_out, p_held_on, case when p_kind = 'ptm' then 'ptm' else 'event' end, 'observed', v_id
    from unnest(p_missed) x where exists (select 1 from public.parents where id = x);
  perform pi.audit('pi.record_event', 'event', v_id::text,
                       jsonb_build_object('kind', p_kind, 'name', p_name, 'attended', coalesce(array_length(p_attended, 1), 0),
                                          'missed', coalesce(array_length(p_missed, 1), 0)));
  return v_id;
end $$;

-- Today's scores of every family, kept for trends (once a day; a second run replaces today's)
create function pi.take_snapshot()
returns integer
language plpgsql security definer set search_path = public, pi as $$
declare n integer;
begin
  perform pi.assert(pi.can_edit(), 'Only admin, accountant and principal can save a snapshot');
  insert into pi.score_snapshots (parent_id, taken_on, scores)
  select f.parent_id, public.fees_today(),
         jsonb_build_object('payment_reliability', f.payment_reliability, 'capacity', f.capacity, 'engagement', f.engagement,
                            'satisfaction', f.satisfaction, 'responsibility', f.responsibility, 'advocacy', f.advocacy,
                            'retention_risk', f.retention_risk, 'behaviour', f.behaviour, 'quadrant', f.quadrant)
    from pi.family_scores() f
   where f.children > 0
  on conflict (parent_id, taken_on) do update set scores = excluded.scores;
  get diagnostics n = row_count;
  perform pi.audit('pi.take_snapshot', 'pi', null, jsonb_build_object('families', n));
  return n;
end $$;

-- =============================================================================
-- For the fees app: the short version of a family's profile (callers see it on the call page)
-- =============================================================================
create function public.parent_intelligence_card(p_parent uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pi as $$
declare
  f record;
  v jsonb;
  v_conc jsonb;
begin
  perform public.assert_staff();
  select * into f from pi.family_scores(p_parent);
  if f.parent_id is null then return null; end if;
  select coalesce(jsonb_agg(label order by n desc), '[]') into v_conc
    from (select k.label, count(*) as n from pi.observations o join pi.observation_codes k on k.code = o.code
           where o.parent_id = p_parent and k.domain = 'concerns' group by k.label order by 2 desc limit 3) c;
  v := pi.parent_360(p_parent);
  return jsonb_build_object(
    'behaviour', f.behaviour, 'behaviour_label', f.behaviour_label, 'trend', f.trend,
    'sessions_seen', f.sessions_seen, 'confidence', f.confidence,
    'payment_reliability', f.payment_reliability, 'capacity', f.capacity, 'capacity_tier', f.capacity_tier,
    'capacity_label', pi.capacity_label(f.capacity_tier),
    'engagement', f.engagement, 'satisfaction', f.satisfaction, 'retention_risk', f.retention_risk,
    'quadrant', f.quadrant, 'quadrant_label', pi.quadrant_label(f.quadrant),
    'risk_flags', f.risk_flags, 'concerns', v_conc,
    'approach', v->'approach',
    'fee_sessions', (select coalesce(jsonb_agg(jsonb_build_object(
                       'session_name', e->>'session_name', 'is_running', (e->>'is_running')::boolean,
                       'behaviour', e->>'behaviour', 'behaviour_label', e->>'behaviour_label',
                       'expected', (e->>'expected')::bigint, 'paid_on_time', (e->>'paid_on_time')::bigint,
                       'paid_in_session', (e->>'paid_in_session')::bigint, 'paid_after', (e->>'paid_after')::bigint,
                       'due_till_today', (e->>'due_till_today')::bigint, 'paid_of_due', (e->>'paid_of_due')::bigint,
                       'avg_lag_days', (e->>'avg_lag_days')::integer)), '[]')
                      from jsonb_array_elements(v->'fee_sessions') e)
  );
end $$;

-- =============================================================================
-- Privileges for the least-privilege app role (re-run grant_app_access after this migration)
-- =============================================================================
create or replace function public.grant_app_access(p_role name) returns void
language plpgsql set search_path = public as $$
begin
  execute format('grant usage on schema public, extensions, pi to %I', p_role);
  execute format('grant select, insert, update, delete on all tables in schema public to %I', p_role);
  execute format('grant usage, select on all sequences in schema public to %I', p_role);
  execute format('grant execute on all functions in schema public to %I', p_role);
  -- parent intelligence: read the tables (RLS decides the rows), write only through its functions
  execute format('grant select on all tables in schema pi to %I', p_role);
  execute format('grant execute on all functions in schema pi to %I', p_role);
  execute format('revoke execute on function pi.audit(text, text, text, jsonb) from %I', p_role);

  -- bookkeeping and internal helpers stay with the owner
  if to_regclass('public.schema_migrations') is not null then
    execute format('revoke all on table public.schema_migrations from %I', p_role);
  end if;
  execute format('revoke execute on function public.next_receipt_no(uuid), public.reallocate_student(uuid), '
                 'public.reallocate_all(), public.month_target_charges(date, boolean, boolean), '
                 'public.set_skip_realloc(boolean), public.profiles_keep_one_admin(), '
                 'public.students_link_parent(), public.link_parents_by_phone(), public.running_session(), '
                 'public.family_fee_status(integer, boolean, bigint, bigint, bigint, bigint), '
                 'public.activity_participant_figures(uuid, uuid), '
                 'public.activity_verdict(bigint, integer, bigint, bigint, bigint, bigint), '
                 'public.grant_app_access(name) from %I', p_role);
end $$;

revoke execute on all functions in schema pi from public;
revoke execute on function public.parent_intelligence_card(uuid) from public;
revoke execute on function public.grant_app_access(name) from public;
