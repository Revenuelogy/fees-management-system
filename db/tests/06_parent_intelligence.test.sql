-- Parent Intelligence: the payment fingerprint, family behaviour, scores, who may read and write what,
-- events, profiles and the card the fees app shows.  Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'fees_api_test') then create role fees_api_test nologin; end if;
end $$;
select public.grant_app_access('fees_api_test');
select plan(47);

insert into public.app_users (id, email, password_hash) values
  ('66666666-0000-0000-0000-000000000001', 'pgtap-pi-admin@school.test', 'x'),
  ('66666666-0000-0000-0000-000000000002', 'pgtap-pi-caller@school.test', 'x'),
  ('66666666-0000-0000-0000-000000000003', 'pgtap-pi-teacher@school.test', 'x'),
  ('66666666-0000-0000-0000-000000000004', 'pgtap-pi-acct@school.test', 'x'),
  ('66666666-0000-0000-0000-000000000005', 'pgtap-pi-principal@school.test', 'x')
on conflict (id) do nothing;
update public.profiles set role = 'admin'      where id = '66666666-0000-0000-0000-000000000001';
update public.profiles set role = 'caller'     where id = '66666666-0000-0000-0000-000000000002';
update public.profiles set role = 'teacher'    where id = '66666666-0000-0000-0000-000000000003';
update public.profiles set role = 'accountant' where id = '66666666-0000-0000-0000-000000000004';
update public.profiles set role = 'principal'  where id = '66666666-0000-0000-0000-000000000005';
select set_config('app.user_id', '66666666-0000-0000-0000-000000000001', true);

-- fixtures: two closed sessions long ago (2001-02, 2002-03), two installments each, one family per behaviour
create temp table fx (k text primary key, id uuid);
grant select on fx to fees_api_test;
insert into fx select 's0', public.create_session('PGTAP6 2001-02', date '2001-04-01', date '2002-03-31',
  '[{"number":1,"name":"I1","due_date":"2001-04-10"},{"number":2,"name":"I2","due_date":"2001-10-10"}]'::jsonb);
insert into fx select 's1', public.create_session('PGTAP6 2002-03', date '2002-04-01', date '2003-03-31',
  '[{"number":1,"name":"I1","due_date":"2002-04-10"},{"number":2,"name":"I2","due_date":"2002-10-10"}]'::jsonb);
insert into public.fee_heads (name, priority) values ('PGTAP6 Fee', 4);

insert into public.students (admission_no, full_name, father_name, phone) values
  ('PGTAP6-ON', 'Ontime Kid', 'Ontime Dad', '9100000001'),
  ('PGTAP6-UP', 'Upfront Kid', 'Upfront Dad', '9100000002'),
  ('PGTAP6-LT', 'Late Kid', 'Late Dad', '9100000003'),
  ('PGTAP6-CA', 'Carry Kid', 'Carry Dad', '9100000004'),
  ('PGTAP6-NY', 'Nextyear Kid', 'Nextyear Dad', '9100000005'),
  ('PGTAP6-MU', 'Multi Kid', 'Multi Dad', '9100000006');
insert into fx select 'p' || right(admission_no, 2), parent_id from public.students where admission_no like 'PGTAP6-%';
insert into fx select 'k' || right(admission_no, 2), id from public.students where admission_no like 'PGTAP6-%';

-- ₹500 on each installment of 2001-02 for everybody; the multi-year family also owes 2002-03
insert into public.student_charges (student_id, session_id, installment_id, fee_head_id, amount, source)
select st.id, i.session_id, i.id, (select id from public.fee_heads where name = 'PGTAP6 Fee'), 50000, 'manual'
  from public.students st
  join public.installments i on i.session_id = (select id from fx where k = 's0')
 where st.admission_no like 'PGTAP6-%';
insert into public.student_charges (student_id, session_id, installment_id, fee_head_id, amount, source)
select (select id from fx where k = 'kMU'), i.session_id, i.id, (select id from public.fee_heads where name = 'PGTAP6 Fee'), 50000, 'manual'
  from public.installments i where i.session_id = (select id from fx where k = 's1');

insert into public.payments (receipt_no, student_id, session_id, paid_on, amount, mode, source) values
  ('PGTAP6-1', (select id from fx where k = 'kON'), (select id from fx where k = 's0'), date '2001-04-05', 50000, 'cash', 'import'),
  ('PGTAP6-2', (select id from fx where k = 'kON'), (select id from fx where k = 's0'), date '2001-10-12', 50000, 'upi', 'import'),
  ('PGTAP6-3', (select id from fx where k = 'kUP'), (select id from fx where k = 's0'), date '2001-04-02', 100000, 'cash', 'import'),
  ('PGTAP6-4', (select id from fx where k = 'kLT'), (select id from fx where k = 's0'), date '2002-02-20', 100000, 'cash', 'import'),
  ('PGTAP6-5', (select id from fx where k = 'kCA'), (select id from fx where k = 's0'), date '2002-03-01', 60000, 'cash', 'import'),
  ('PGTAP6-6', (select id from fx where k = 'kCA'), (select id from fx where k = 's1'), date '2002-05-01', 40000, 'cash', 'import'),
  ('PGTAP6-7', (select id from fx where k = 'kNY'), (select id from fx where k = 's1'), date '2002-06-01', 100000, 'cash', 'import');

-- the payment fingerprint ---------------------------------------------------------------------------------
create temp view fs as
select f.k, s.* from fx f, lateral pi.fee_sessions(f.id) s where f.k like 'p%' and s.session_id = (select id from fx where k = 's0');
grant select on fs to fees_api_test;

select is((select behaviour from fs where k = 'pON'), 'on_time', 'each installment paid by its due date (+ grace): on time');
select is((select behaviour from fs where k = 'pUP'), 'upfront', 'the whole year paid by the first due date: upfront');
select is((select behaviour from fs where k = 'pLT'), 'late_complete', 'everything paid, but late in the year: late but complete');
select is((select behaviour from fs where k = 'pCA'), 'carries_part', 'more than half in the year, the rest next year: carries part');
select is((select behaviour from fs where k = 'pNY'), 'next_year', 'nothing in the year, everything the year after: next year');
select is((select behaviour from fs where k = 'pMU'), 'unpaid', 'nothing paid at all: unpaid');
select is((select paid_in_session || '/' || paid_after || '/' || remaining from fs where k = 'pCA'), '60000/40000/0',
  'carry family: ₹600 in the year, ₹400 after it, nothing left');
select is((select paid_on_time from fs where k = 'pON'), 100000::bigint, 'paid two days late counts as on time within the grace days');
select is((select avg_lag_days from fs where k = 'pLT'), 225,
  'late family: amount-weighted days after the due dates ((316 + 133) / 2)');
select is((select count(*)::integer from pi.fee_sessions((select id from fx where k = 'pMU'))), 2, 'the multi-year family has two sessions');

-- family level ----------------------------------------------------------------------------------------------
create temp view sc as select f.k, s.* from fx f, lateral pi.family_scores(f.id) s where f.k like 'p%';
grant select on sc to fees_api_test;
select is((select behaviour from sc where k = 'pMU'), 'multi_year_dues', 'two years owing: dues across several years');
select is((select behaviour_label from sc where k = 'pCA'), 'Pays part, carries the rest to next year', 'behaviour has a label');
select ok((select payment_reliability from sc where k = 'pON') > (select payment_reliability from sc where k = 'pLT'),
  'on-time family is more reliable than the late one');
select ok((select payment_reliability from sc where k = 'pLT') > (select payment_reliability from sc where k = 'pNY'),
  'late-but-complete family is more reliable than the next-year one');
select is((select engagement from sc where k = 'pON'), null::integer, 'no PTM or involvement evidence: engagement unknown, not guessed');
select is((select confidence from sc where k = 'pON'), 'low', 'one year and no observations: low confidence');

-- profiles ----------------------------------------------------------------------------------------------------
select lives_ok($$ select pi.save_profile((select id from fx where k = 'pON'),
                     '{"capacity_tier": 2, "career_goal": "medical", "home_languages": ["Hindi"], "consent_status": "given"}') $$,
  'admin saves part of a profile');
select lives_ok($$ select pi.save_profile((select id from fx where k = 'pON'), '{"preferred_channel": "whatsapp"}') $$,
  'and another part later');
select is((select capacity_tier || '|' || career_goal || '|' || preferred_channel || '|' || consent_status || '|' || (consent_on is not null)
             from pi.profiles where parent_id = (select id from fx where k = 'pON')),
  '2|medical|whatsapp|given|true', 'a partial save keeps the other fields; consent gets a date');
select throws_ok($$ select pi.save_profile((select id from fx where k = 'pON'), '{"capacity_tier": 9}') $$, '23514', null,
  'a capacity tier outside 1-5 is refused');
select is((select capacity_tier from sc where k = 'pON'), 2, 'the recorded tier is the family''s capacity tier');
select ok((select capacity from sc where k = 'pON') >= 75, 'tier 2 gives a high capacity score');
select is((select quadrant from sc where k = 'pON'), 'can_will', 'able and reliable: can pay, will pay');

-- observations and events -------------------------------------------------------------------------------------
select lives_ok($$ select pi.add_observation((select id from fx where k = 'pON'), 'concern_english', null, 'call', 'reported') $$,
  'a concern is recorded');
select lives_ok($$ select pi.add_observation((select id from fx where k = 'pON'), 'job_loss', null, 'call', 'reported', null, 'pgtap hardship') $$,
  'a sensitive observation is recorded');
select throws_ok($$ select pi.add_observation((select id from fx where k = 'pON'), 'survey_satisfaction', null, 'survey') $$,
  'P0001', 'Enter a score from 0 to 10', 'a survey needs its score');
select throws_ok($$ select pi.add_observation((select id from fx where k = 'pON'), 'praise', public.fees_today() + 1) $$,
  'P0001', 'The date can''t be in the future', 'no future dates');
select throws_ok($$ select pi.add_observation((select id from fx where k = 'pON'), 'praise', null, 'office', 'observed', null, null,
                                              (select id from fx where k = 'kLT')) $$,
  'P0001', 'That child is not in this family', 'the child must belong to the family');
select lives_ok($$ select pi.record_event('ptm', 'PGTAP PTM', public.fees_today() - 1, null,
                                          array[(select id from fx where k = 'pON'), (select id from fx where k = 'pUP')],
                                          array[(select id from fx where k = 'pLT')]) $$, 'a PTM with who came and who missed');
select is((select count(*)::integer from pi.observations o join pi.events e on e.id = o.event_id where e.name = 'PGTAP PTM'), 3,
  'one attendance row per family');
select throws_ok($$ select pi.record_event('ptm', 'Bad', public.fees_today(), null, array[(select id from fx where k = 'pON')],
                                          array[(select id from fx where k = 'pON')]) $$,
  'P0001', 'A family can''t both come and miss', 'a family can''t both come and miss');
select ok((select engagement from sc where k = 'pON') > (select engagement from sc where k = 'pLT'),
  'the family that came to the PTM is more engaged than the one that missed it');
select ok((select 'hardship' = any(risk_flags) from sc where k = 'pON'), 'hardship shows as a risk flag to the admin');

-- the fees app's card ------------------------------------------------------------------------------------------------
select is((public.parent_intelligence_card((select id from fx where k = 'pCA')))->>'behaviour', 'carries_part',
  'the fees app card carries the behaviour');

-- callers: read, never sensitive, never edit ----------------------------------------------------------------------
select set_config('app.user_id', '66666666-0000-0000-0000-000000000002', true);
set local role fees_api_test;
select is((select count(*)::integer from pi.observations where parent_id = (select id from fx where k = 'pON') and code = 'job_loss'), 0,
  'row level security hides sensitive observations from a caller');
select is((select count(*)::integer from jsonb_array_elements(pi.parent_360((select id from fx where k = 'pON'))->'observations') o
            where o->>'code' = 'job_loss'), 0, 'and so does the 360');
select ok((select not ('hardship' = any(risk_flags)) from sc where k = 'pON'), 'a caller does not see the hardship flag');
select throws_ok($$ select pi.save_profile((select id from fx where k = 'pON'), '{"best_time": "evening"}') $$, '42501', null,
  'a caller cannot edit a profile');
select throws_ok($$ select pi.school_overview() $$, '42501', null, 'a caller does not see school-wide parent analytics');
select throws_ok($$ insert into pi.observations (parent_id, code, observed_on, source) values ((select id from fx where k = 'pON'), 'praise', current_date, 'other') $$,
  '42501', null, 'nobody writes the tables directly');

-- teachers: log teacher observations only; no fee data ----------------------------------------------------------------
reset role;
select set_config('app.user_id', '66666666-0000-0000-0000-000000000003', true);
set local role fees_api_test;
select lives_ok($$ select pi.add_observation((select id from fx where k = 'pLT'), 'diary_unsigned', null, 'teacher') $$,
  'a teacher records a diary observation');
select throws_ok($$ select pi.add_observation((select id from fx where k = 'pLT'), 'tc_enquiry', null, 'teacher') $$, '42501', null,
  'but not a TC enquiry');
select throws_ok($$ select * from pi.family_scores((select id from fx where k = 'pLT')) $$, '42501', null, 'a teacher sees no scores');
select lives_ok($$ select pi.record_event('ptm', 'PGTAP teacher PTM', public.fees_today() - 2, null,
                                          array[(select id from fx where k = 'pNY')], '{}') $$, 'a teacher records a PTM');
select throws_ok($$ select pi.audit('forged', 'x', null) $$, '42501', null, 'the app role cannot write audit rows through pi.audit');

-- principals: edit profiles and keep snapshots (not fee writers, so nothing here may need a fee-writer check)
reset role;
select set_config('app.user_id', '66666666-0000-0000-0000-000000000005', true);
set local role fees_api_test;
select lives_ok($$ select pi.save_profile((select id from fx where k = 'pLT'), '{"best_time": "evening"}') $$, 'a principal edits a profile');
select lives_ok($$ select pi.take_snapshot() $$, 'a principal saves the day''s scores');

reset role;
select * from finish();
rollback;
