-- =============================================================================
-- Ask AI: what the AI may read
--
-- The AI writes SQL. That SQL runs as the role fees_ai_reader, in a read-only transaction, and this role can only
-- select from the views of the schema "ask" below. It owns nothing, has no right to insert, update or delete, and
-- cannot read the tables of the app (logins, password hashes, sessions, audit log). src/server/ask/ also checks
-- each statement before it is sent.
--
--   * The figures are the app's own: fees come from student_balances() (so the totals equal fee_position()) and
--     promises from parent_promises(). Nothing is worked out differently here.
--   * Amounts are RUPEES here (numeric), unlike everywhere else (paise): "more than 20,000" in a question is then
--     20000 in the SQL. The API turns money columns back into paise.
--   * The comments on the views and columns are the description the AI gets (src/server/ask/catalog.ts).
--     "[personal]" marks what identifies a family or is free text about it: its values are never sent to the AI.
--   * Only staff who may see school figures get rows (sees_school()).
--
-- A later migration that changes the result columns of student_balances() or parent_promises(), or a column used
-- here, has to drop and recreate the view that uses it.
-- =============================================================================

drop schema if exists ask cascade;
create schema ask;

-- Roles belong to the whole server, so another database on it may have made this one already. The app takes the
-- role on with SET LOCAL ROLE, so the owner needs to be a member of it (the creator of a role may not set it otherwise).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'fees_ai_reader') then
    create role fees_ai_reader nologin noinherit;
    execute format('grant fees_ai_reader to %I', current_user);
  elsif not pg_has_role(current_user, 'fees_ai_reader', 'member') then
    execute format('grant fees_ai_reader to %I', current_user);
  end if;
end $$;

create function ask.today() returns date
language sql stable security definer set search_path = public as $$ select public.fees_today() $$;

create function ask.rupees(p_paise bigint) returns numeric
language sql immutable as $$ select (p_paise / 100.0)::numeric(14, 2) $$;

-- ---------------------------------------------------------------------------
create view ask.years as
select s.name as year, s.start_date, s.end_date, s.is_current as is_current_year
  from public.academic_sessions s
 where (select public.sees_school());
comment on view ask.years is 'School years (sessions). Dates in one year run from April to March.';
comment on column ask.years.year is 'e.g. 2026-27';

create view ask.classes as
select c.name as class, c.sort_order as class_order, c.is_active
  from public.classes c
 where (select public.sees_school());
comment on view ask.classes is 'Classes. Order classes by class_order, never by name.';

create view ask.installments as
select s.name as year, s.is_current as is_current_year, i.number as installment_no, i.name as installment, i.due_date
  from public.installments i
  join public.academic_sessions s on s.id = i.session_id
 where (select public.sees_school());
comment on view ask.installments is 'Installments of each year and their due dates.';

create view ask.fee_plan as
select s.name as year, s.is_current as is_current_year, c.name as class, c.sort_order as class_order,
       i.number as installment_no, i.name as installment, i.due_date, h.name as fee_type, ask.rupees(f.amount) as amount
  from public.fee_structures f
  join public.installments i      on i.id = f.installment_id
  join public.academic_sessions s on s.id = i.session_id
  join public.classes c           on c.id = f.class_id
  join public.fee_heads h         on h.id = f.fee_head_id
 where (select public.sees_school());
comment on view ask.fee_plan is 'The standard fee of a class per installment and fee type (before any concession). What students really owe is in student_fees and fee_lines.';

-- ---------------------------------------------------------------------------
create view ask.student_fees as
select s.name as year, s.is_current as is_current_year,
       b.student_id, st.parent_id as family_id,
       b.admission_no, b.full_name as student_name, b.father_name, st.mother_name, b.phone, st.gender,
       case b.student_status when 'active' then 'Active' when 'left' then 'Left' else 'Passed out' end as student_status,
       st.admission_date,
       b.class_name as class, b.class_order, b.section, b.roll_no,
       ask.rupees(b.gross) as fees_before_concession,
       ask.rupees(b.concession) as concession,
       ask.rupees(b.expected) as total_fees_this_year,
       ask.rupees(b.received) as received_this_year,
       ask.rupees(b.pending) as remaining_this_year,
       ask.rupees(b.overdue) as due_till_today,
       ask.rupees(b.pending - b.overdue) as due_later,
       ask.rupees(b.prev_opening) as past_years_unpaid_at_start,
       ask.rupees(b.prev_recovered) as received_for_past_years,
       ask.rupees(b.prev_pending) as past_year_due,
       ask.rupees(b.total_pending) as total_fees_due,
       ask.rupees(b.total_overdue) as total_due_till_today_incl_past_years,
       ask.rupees(b.advance_balance) as paid_in_advance,
       b.paid_pct as received_pct,
       b.last_paid_on as last_payment_date,
       b.days_since_payment as days_since_last_payment,
       case b.fee_status when 'paid_up' then 'Paid up' when 'partial' then 'Part paid'
            when 'not_paying' then 'Nothing paid this year' when 'arrears_only' then 'Only past year due'
            when 'free' then 'Free' else 'No fees assigned' end as fee_status
  from public.academic_sessions s
 cross join lateral public.student_balances(s.id) b
  join public.students st on st.id = b.student_id
 where (select public.sees_school());
comment on view ask.student_fees is
  'THE MAIN VIEW: one row per student per year with every fee figure. Always filter by year (usually is_current_year), or a student is counted once per year. School, class or family totals = sum over these rows.';
comment on column ask.student_fees.student_id is 'For joins and links to the student';
comment on column ask.student_fees.family_id is 'Same for brothers and sisters';
comment on column ask.student_fees.admission_no is '[personal]';
comment on column ask.student_fees.student_name is '[personal]';
comment on column ask.student_fees.father_name is '[personal]';
comment on column ask.student_fees.mother_name is '[personal]';
comment on column ask.student_fees.phone is '[personal] digits as text';
comment on column ask.student_fees.gender is 'M, F or O; often empty';
comment on column ask.student_fees.student_status is 'Active, Left, Passed out';
comment on column ask.student_fees.class is 'Class in that year; empty when the student was not enrolled that year but still owes';
comment on column ask.student_fees.total_fees_this_year is 'What the student must pay for that year, after concession';
comment on column ask.student_fees.received_this_year is 'Received against that year''s fees';
comment on column ask.student_fees.remaining_this_year is 'due_till_today + due_later';
comment on column ask.student_fees.due_till_today is 'That year''s installments whose due date has passed, not paid';
comment on column ask.student_fees.due_later is 'That year''s installments whose due date has not come';
comment on column ask.student_fees.past_years_unpaid_at_start is 'Unpaid fees of earlier years when that year started';
comment on column ask.student_fees.received_for_past_years is 'Part of it paid since';
comment on column ask.student_fees.past_year_due is 'Fees of earlier years still unpaid';
comment on column ask.student_fees.total_fees_due is 'remaining_this_year + past_year_due: everything still to be paid. Use it for "total due", "how much is left" and "biggest dues" unless the question says till today';
comment on column ask.student_fees.total_due_till_today_incl_past_years is 'due_till_today + past_year_due: what should have been paid by now. Use it for defaulters';
comment on column ask.student_fees.received_pct is '0 to 100';
comment on column ask.student_fees.fee_status is
  'Paid up, Part paid, Nothing paid this year, Only past year due, Free, No fees assigned';

-- ---------------------------------------------------------------------------
create view ask.fee_lines as
select s.name as year, s.is_current as is_current_year, sc.student_id, st.full_name as student_name,
       c.name as class, c.sort_order as class_order, e.section,
       i.number as installment_no, i.name as installment, i.due_date, (i.due_date <= (select ask.today())) as is_due,
       h.name as fee_type,
       ask.rupees(sc.amount) as fees_before_concession,
       ask.rupees(sc.concession) as concession,
       ask.rupees(sc.net_amount) as fees,
       ask.rupees(coalesce(al.amount, 0)::bigint) as received,
       ask.rupees((sc.net_amount - coalesce(al.amount, 0))::bigint) as remaining
  from public.student_charges sc
  join public.installments i      on i.id = sc.installment_id
  join public.academic_sessions s on s.id = sc.session_id
  join public.fee_heads h         on h.id = sc.fee_head_id
  join public.students st         on st.id = sc.student_id
  left join public.enrollments e  on e.student_id = sc.student_id and e.session_id = sc.session_id
  left join public.classes c      on c.id = e.class_id
  left join (select a.charge_id, sum(a.amount) as amount from public.allocations a where a.charge_id is not null group by a.charge_id) al
         on al.charge_id = sc.id
 where (select public.sees_school());
comment on view ask.fee_lines is
  'One row per student, installment and fee type: use it for questions about an installment or a fee type (school fee, transport…). For totals per student use student_fees.';
comment on column ask.fee_lines.year is 'The year the fee belongs to';
comment on column ask.fee_lines.student_name is '[personal]';
comment on column ask.fee_lines.is_due is 'The due date has passed';
comment on column ask.fee_lines.fees is 'To be paid, after concession';
comment on column ask.fee_lines.received is 'Received against it, whenever it was paid';

-- ---------------------------------------------------------------------------
create view ask.receipts as
select p.id as receipt_id, p.receipt_no, p.paid_on, to_char(p.paid_on, 'YYYY-MM') as paid_month,
       ask.rupees(p.amount) as amount,
       case p.mode when 'cash' then 'Cash' when 'upi' then 'UPI' when 'cheque' then 'Cheque'
                   when 'bank_transfer' then 'Bank transfer' when 'card' then 'Card' else 'Other' end as payment_mode,
       s.name as year, s.is_current as is_current_year,
       p.student_id, st.parent_id as family_id, st.full_name as student_name, st.father_name,
       c.name as class, c.sort_order as class_order, e.section,
       p.reference_no, p.remarks, coalesce(pr.full_name, 'Imported or unknown') as recorded_by,
       case when cr.call_id is not null then 'Call' when cr.participant_id is not null then 'Activity' else 'Direct' end as brought_in_by
  from public.payments p
  join public.students st             on st.id = p.student_id
  join public.academic_sessions s     on s.id = p.session_id
  left join public.enrollments e      on e.student_id = p.student_id and e.session_id = p.session_id
  left join public.classes c          on c.id = e.class_id
  left join public.profiles pr        on pr.id = p.created_by
  left join public.recovery_credits cr on cr.payment_id = p.id
 where (select public.sees_school())
   and p.amount > 0
   and not exists (select 1 from public.payments r where r.reverses_payment_id = p.id);
comment on view ask.receipts is
  'Money received: one row per fee receipt (cancelled receipts are left out). Use it for collection by day, month, class or payment mode.';
comment on column ask.receipts.receipt_no is '[personal]';
comment on column ask.receipts.paid_month is 'YYYY-MM';
comment on column ask.receipts.payment_mode is 'Cash, UPI, Cheque, Bank transfer, Card, Other';
comment on column ask.receipts.year is 'The year in which the money was received (it may have paid fees of an earlier year)';
comment on column ask.receipts.student_name is '[personal]';
comment on column ask.receipts.father_name is '[personal]';
comment on column ask.receipts.class is 'Class of the student in that year';
comment on column ask.receipts.reference_no is '[personal]';
comment on column ask.receipts.remarks is '[personal]';
comment on column ask.receipts.recorded_by is 'Staff member';
comment on column ask.receipts.brought_in_by is 'Call, Activity or Direct: what made the family pay';

create view ask.receipt_splits as
select p.id as receipt_id, p.paid_on, to_char(p.paid_on, 'YYYY-MM') as paid_month, p.student_id,
       c.name as class, c.sort_order as class_order,
       case a.kind when 'current' then 'This year' when 'arrears' then 'Past years' else 'Paid in advance' end as paid_for,
       ps.name as received_in_year, fs.name as fee_year, i.name as installment, h.name as fee_type,
       ask.rupees(a.amount) as amount
  from public.allocations a
  join public.payments p               on p.id = a.payment_id
  join public.academic_sessions ps     on ps.id = a.payment_session_id
  left join public.academic_sessions fs on fs.id = a.session_id
  left join public.installments i      on i.id = a.installment_id
  left join public.fee_heads h         on h.id = a.fee_head_id
  left join public.enrollments e       on e.student_id = a.student_id and e.session_id = a.payment_session_id
  left join public.classes c           on c.id = e.class_id
 where (select public.sees_school())
   and p.amount > 0
   and not exists (select 1 from public.payments r where r.reverses_payment_id = p.id);
comment on view ask.receipt_splits is
  'What each receipt paid for: one row per receipt and fee it was used for. Use it for money received in a period by fee type or installment, or for this year against past years.';
comment on column ask.receipt_splits.paid_for is
  'Seen from the year in which the money was received: This year, Past years (an earlier year''s fee), Paid in advance (a later year''s fee, or no fee yet)';
comment on column ask.receipt_splits.fee_year is 'The year of the fee that was paid; empty when paid in advance';

create view ask.concessions as
select s.name as year, s.is_current as is_current_year, k.student_id, st.full_name as student_name,
       c.name as class, c.sort_order as class_order, coalesce(h.name, 'All fee types') as fee_type,
       ask.rupees(k.amount) as amount, k.reason, coalesce(pr.full_name, 'Unknown') as given_by,
       (k.created_at at time zone 'Asia/Kolkata')::date as given_on
  from public.student_concessions k
  join public.academic_sessions s on s.id = k.session_id
  join public.students st         on st.id = k.student_id
  left join public.fee_heads h    on h.id = k.fee_head_id
  left join public.enrollments e  on e.student_id = k.student_id and e.session_id = k.session_id
  left join public.classes c      on c.id = e.class_id
  left join public.profiles pr    on pr.id = k.created_by
 where (select public.sees_school()) and k.removed_at is null;
comment on view ask.concessions is
  'Concessions given from a student''s profile, with reason and who gave them. It is NOT all concessions: for totals use concession in student_fees or fee_lines.';
comment on column ask.concessions.student_name is '[personal]';
comment on column ask.concessions.reason is '[personal]';

-- ---------------------------------------------------------------------------
create view ask.families as
select f.id as family_id, f.name as parent_name, f.relation, f.phone, f.alt_phone, f.address, f.occupation,
       f.economic_status, f.payment_behaviour, f.attitude, f.best_time_to_call, f.concerns, f.priorities,
       f.behaviour_notes, f.remarks,
       (select count(*) from public.students st where st.parent_id = f.id and st.status = 'active') as active_children
  from public.parents f
 where (select public.sees_school());
comment on view ask.families is
  'One row per family. For what a family owes, sum student_fees by family_id. Most details are empty until staff fill them in.';
comment on column ask.families.parent_name is '[personal]';
comment on column ask.families.phone is '[personal] digits as text';
comment on column ask.families.alt_phone is '[personal]';
comment on column ask.families.address is '[personal]';
comment on column ask.families.occupation is '[personal]';
comment on column ask.families.economic_status is 'low, lower_middle, middle, upper_middle, high';
comment on column ask.families.payment_behaviour is
  'regular, installment_wise, year_end, carries_forward, willing_struggling, capable_not_paying, irregular, non_payer';
comment on column ask.families.attitude is 'cooperative, neutral, demanding, difficult';
comment on column ask.families.best_time_to_call is '[personal]';
comment on column ask.families.concerns is '[personal]';
comment on column ask.families.priorities is '[personal]';
comment on column ask.families.behaviour_notes is '[personal]';
comment on column ask.families.remarks is '[personal]';

create view ask.calls as
select k.id as call_id, k.parent_id as family_id, f.name as parent_name, f.phone, k.call_date,
       to_char(k.call_date, 'YYYY-MM') as call_month, coalesce(pr.full_name, 'Unknown') as called_by,
       k.purpose, k.outcome, k.picked_by, k.response, k.summary, k.promised_date,
       ask.rupees(k.promised_amount) as promised_amount, k.follow_up_on
  from public.parent_calls k
  join public.parents f        on f.id = k.parent_id
  left join public.profiles pr on pr.id = k.created_by
 where (select public.sees_school());
comment on view ask.calls is 'Phone calls made to families, one row per call.';
comment on column ask.calls.parent_name is '[personal]';
comment on column ask.calls.phone is '[personal]';
comment on column ask.calls.called_by is 'Staff member';
comment on column ask.calls.purpose is 'fees, performance, ptm, query, other';
comment on column ask.calls.outcome is 'connected, no_answer, busy, switched_off, wrong_number';
comment on column ask.calls.picked_by is 'father, mother, guardian, student, other';
comment on column ask.calls.response is
  'What the family said about fees: will_pay, needs_time, financial_issue, complaint, already_paid, refused, call_later, other';
comment on column ask.calls.summary is '[personal]';

create view ask.promises as
select case q.source when 'call' then 'Call' else 'Student note' end as made_in, q.parent_id as family_id,
       f.name as parent_name, f.phone, coalesce(pr.full_name, 'Unknown') as recorded_by, q.made_on, q.promised_date,
       ask.rupees(q.promised_amount) as promised_amount, ask.rupees(q.paid) as paid_since_promise, q.kept_on, q.status
  from public.parent_promises() q
  join public.parents f        on f.id = q.parent_id
  left join public.profiles pr on pr.id = q.made_by
 where (select public.sees_school());
comment on view ask.promises is 'Promises of families to pay, and whether they were kept.';
comment on column ask.promises.parent_name is '[personal]';
comment on column ask.promises.phone is '[personal]';
comment on column ask.promises.promised_amount is 'Empty when no amount was said';
comment on column ask.promises.status is
  'kept; pending (the date has not passed); partial (date passed, something paid); broken (date passed, nothing paid)';

create view ask.activity_students as
select a.name as activity, a.start_date, a.end_date, a.status as activity_status, p.student_id, st.parent_id as family_id,
       st.full_name as student_name, p.added_on, p.response, p.note
  from public.recovery_participants p
  join public.recovery_activities a on a.id = p.activity_id
  join public.students st           on st.id = p.student_id
 where (select public.sees_school());
comment on view ask.activity_students is 'Students taking part in school activities, and how the family responded.';
comment on column ask.activity_students.activity_status is 'active, closed';
comment on column ask.activity_students.student_name is '[personal]';
comment on column ask.activity_students.response is 'pending, positive, partial, negative';
comment on column ask.activity_students.note is '[personal]';

create view ask.student_notes as
select n.student_id, st.full_name as student_name, n.note, n.promised_date, ask.rupees(n.promised_amount) as promised_amount,
       coalesce(pr.full_name, 'Unknown') as written_by, (n.created_at at time zone 'Asia/Kolkata')::date as written_on
  from public.student_notes n
  join public.students st      on st.id = n.student_id
  left join public.profiles pr on pr.id = n.created_by
 where (select public.sees_school());
comment on view ask.student_notes is 'Notes staff wrote on a student.';
comment on column ask.student_notes.student_name is '[personal]';
comment on column ask.student_notes.note is '[personal]';

-- ---------------------------------------------------------------------------
-- What the role may do: read these views, and run the functions the views call
-- ---------------------------------------------------------------------------
revoke all on schema ask from public;
revoke execute on all functions in schema ask from public;
grant usage on schema ask to fees_ai_reader;
grant select on all tables in schema ask to fees_ai_reader;
grant execute on all functions in schema ask to fees_ai_reader;
grant execute on function public.sees_school(), public.student_balances(uuid, date), public.parent_promises(uuid) to fees_ai_reader;

-- An app that connects as a least-privilege role may take on fees_ai_reader too (re-run grant_app_access)
create or replace function public.grant_app_access(p_role name) returns void
language plpgsql set search_path = public as $$
begin
  execute format('grant usage on schema public, extensions to %I', p_role);
  execute format('grant select, insert, update, delete on all tables in schema public to %I', p_role);
  execute format('grant usage, select on all sequences in schema public to %I', p_role);
  execute format('grant execute on all functions in schema public to %I', p_role);
  execute format('grant fees_ai_reader to %I', p_role);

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
                 'public.receipt_snapshot(uuid), public.student_charges_trim_concessions(), '
                 'public.grant_app_access(name) from %I', p_role);
end $$;

revoke execute on all functions in schema public from public;
