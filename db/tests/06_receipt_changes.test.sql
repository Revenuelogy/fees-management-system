-- Fixing a receipt: edit it (amount, date, mode, what it pays for), delete one made by mistake, undo a
-- cancellation; who may, what the audit log keeps, and closed months.  Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'fees_api_test') then create role fees_api_test nologin; end if;
end $$;
select public.grant_app_access('fees_api_test');
select plan(40);

insert into public.app_users (id, email, password_hash)
values ('66666666-6666-6666-6666-666666666611', 'pgtap-admin6@school.test', 'x'),
       ('66666666-6666-6666-6666-666666666612', 'pgtap-principal6@school.test', 'x')
on conflict (id) do nothing;
update public.profiles set role = 'admin' where id = '66666666-6666-6666-6666-666666666611';
update public.profiles set role = 'principal' where id = '66666666-6666-6666-6666-666666666612';
select set_config('app.user_id', '66666666-6666-6666-6666-666666666611', true);

-- fixtures (as owner): a class with tuition 1000 + bus 500 in every installment of the running session
create temp table fx (k text primary key, id uuid);
create temp table fd (k text primary key, d date);
create temp table fn (k text primary key, t text);
grant select, insert on fx, fd, fn to fees_api_test;
insert into fx select 'cur', id from public.academic_sessions where is_current;
insert into fd select 'start', start_date from public.academic_sessions where is_current;
-- receipts a few days back, but inside the running session
insert into fd select 'd1', greatest((select d from fd where k = 'start'), public.fees_today() - 5);
insert into fd select 'd2', greatest((select d from fd where k = 'start'), public.fees_today() - 2);
insert into fx select 'prev', id from public.academic_sessions
 where end_date < (select d from fd where k = 'start') order by end_date desc limit 1;
insert into fd select 'prev_end', end_date from public.academic_sessions where id = (select id from fx where k = 'prev');
insert into public.classes (name, sort_order) values ('PGTAP6 Class', 996);
insert into fx select 'c', id from public.classes where name = 'PGTAP6 Class';
insert into public.fee_heads (name, priority) values ('PGTAP6 Tuition', 1), ('PGTAP6 Bus', 2);
insert into fx select 'tui', id from public.fee_heads where name = 'PGTAP6 Tuition';
insert into fx select 'bus', id from public.fee_heads where name = 'PGTAP6 Bus';
insert into public.fee_structures (class_id, installment_id, fee_head_id, amount)
select (select id from fx where k = 'c'), i.id, h.id, case when h.id = (select id from fx where k = 'tui') then 100000 else 50000 end
  from public.installments i cross join (select id from fx where k in ('tui', 'bus')) h
 where i.session_id = (select id from fx where k = 'cur');
insert into public.students (admission_no, full_name, father_name, phone) values ('PGTAP6-1', 'Meera Six', 'Arun Six', '9000600001');
insert into fx select 'st', id from public.students where admission_no = 'PGTAP6-1';
select public.enroll_student((select id from fx where k = 'st'), (select id from fx where k = 'cur'), (select id from fx where k = 'c'), 'A', '1', true);
-- the second installment's bus fee, and an activity the student joins
insert into fx select 'bus2', sc.id from public.student_charges sc join public.installments i on i.id = sc.installment_id
 where sc.student_id = (select id from fx where k = 'st') and i.number = 2 and sc.fee_head_id = (select id from fx where k = 'bus');
insert into public.recovery_activities (name, start_date) values ('PGTAP6 activity', (select d from fd where k = 'd2'));
insert into public.recovery_participants (activity_id, student_id, added_on)
select id, (select id from fx where k = 'st'), (select d from fd where k = 'd2') from public.recovery_activities where name = 'PGTAP6 activity';
insert into fx select 'rp', rp.id from public.recovery_participants rp join public.recovery_activities a on a.id = rp.activity_id
 where a.name = 'PGTAP6 activity';

set local role fees_api_test;

-- a receipt to fix ------------------------------------------------------------------------------------------
insert into fx select 'r1', (public.collect_payment((select id from fx where k = 'st'), 120000, (select d from fd where k = 'd2'), 'cash') ->> 'payment_id')::uuid;
insert into fn select 'r1', receipt_no from public.payments where id = (select id from fx where k = 'r1');

select is((public.payment_for_edit((select id from fx where k = 'r1')) -> 'payment' ->> 'amount')::bigint, 120000::bigint,
  'the edit screen gets the receipt');
select is((select sum((l ->> 'amount')::bigint) from jsonb_array_elements(public.payment_for_edit((select id from fx where k = 'r1')) -> 'lines') l)::bigint,
  120000::bigint, 'and what it pays for now');
select is((select sum((l ->> 'remaining')::bigint) from jsonb_array_elements(public.payment_for_edit((select id from fx where k = 'r1')) -> 'dues') l)::bigint,
  (select sum(net_amount) from public.student_charges where student_id = (select id from fx where k = 'st'))::bigint,
  'its own share counts as open to it (the only receipt: every fee is open)');
select is((public.payment_for_edit((select id from fx where k = 'r1')) ->> 'chosen')::boolean, false, 'a receipt left to the rule opens on Automatic');

-- the amount, the date, the mode
select lives_ok($$ select public.edit_payment((select id from fx where k = 'r1'), 150000, (select d from fd where k = 'd1'), 'upi', 'UTR-6', 'typed wrong') $$,
  'a writer changes the amount, date and mode');
select is((select amount from public.payments where id = (select id from fx where k = 'r1')), 150000::bigint, 'the new amount is saved');
select is((select paid_on from public.payments where id = (select id from fx where k = 'r1')), (select d from fd where k = 'd1'), 'the new date is saved');
select is((select receipt_no from public.payments where id = (select id from fx where k = 'r1')),
  (select t from fn where k = 'r1'), 'the receipt keeps its number');
select is((select sum(amount) from public.allocations where payment_id = (select id from fx where k = 'r1')), 150000::numeric,
  'the money is matched to fees again (all of the new amount)');
select ok((select edited_at is not null and edited_by = '66666666-6666-6666-6666-666666666611' from public.payments where id = (select id from fx where k = 'r1')),
  'the receipt says who changed it and when');
reset role;
select is((select (details -> 'before' ->> 'amount')::bigint from public.audit_log
            where action = 'edit_payment' and entity_id = (select id from fx where k = 'r1')::text order by id desc limit 1),
  120000::bigint, 'the audit log keeps the receipt as it was');
set local role fees_api_test;

-- what it pays for
select lives_ok($$ select public.edit_payment((select id from fx where k = 'r1'), 50000, (select d from fd where k = 'd1'), 'cash', null, null,
                    jsonb_build_array(jsonb_build_object('charge_id', (select id from fx where k = 'bus2'), 'amount', 50000))) $$,
  'a writer chooses the fees the receipt pays for');
select is((select string_agg(charge_id::text, ',') from public.allocations where payment_id = (select id from fx where k = 'r1')),
  (select id from fx where k = 'bus2')::text, 'it pays only for the chosen fee');
select is((public.payment_for_edit((select id from fx where k = 'r1')) ->> 'chosen')::boolean, true, 'and the edit screen opens on Choose');
select throws_ok($$ select public.edit_payment((select id from fx where k = 'r1'), 40000, (select d from fd where k = 'd1'), 'cash', null, null,
                    jsonb_build_array(jsonb_build_object('charge_id', (select id from fx where k = 'bus2'), 'amount', 50000))) $$,
  'P0001', 'Allocated amount exceeds the payment amount', 'the chosen fees cannot add up to more than the amount');
select throws_ok($$ select public.edit_payment((select id from fx where k = 'r1'), 50000, public.fees_today() + 1, 'cash') $$,
  'P0001', 'Payment date cannot be in the future', 'a receipt cannot be dated in the future');
select throws_ok($$ select public.edit_payment((select id from fx where k = 'r1'), 0, (select d from fd where k = 'd1'), 'cash') $$,
  'P0001', 'Amount must be greater than zero', 'the amount must be more than zero');

-- moving into another year gives that year's number, and back again
select ok((public.edit_payment((select id from fx where k = 'r1'), 50000, (select d from fd where k = 'prev_end'), 'cash') ->> 'renumbered')::boolean,
  'a date in another year gives the receipt a new number');
select is((select session_id from public.payments where id = (select id from fx where k = 'r1')), (select id from fx where k = 'prev'),
  'and moves it into that year');
select ok((select receipt_no <> (select t from fn where k = 'r1') from public.payments where id = (select id from fx where k = 'r1')),
  'the number is not the old one');
select lives_ok($$ select public.edit_payment((select id from fx where k = 'r1'), 50000, (select d from fd where k = 'd2'), 'cash') $$,
  'and it can be moved back');

-- counted for an activity: a date before the activity started drops it
select lives_ok($$ select public.set_payment_source((select id from fx where k = 'r1'), null, (select id from fx where k = 'rp')) $$,
  'the receipt is counted for the activity');
select is(case when (select d from fd where k = 'd1') < (select d from fd where k = 'd2')
               then (public.edit_payment((select id from fx where k = 'r1'), 50000, (select d from fd where k = 'd1'), 'cash') ->> 'credit_dropped')::boolean
               else true end,
  true, 'dated before the activity started, it is no longer counted for it');

-- who may
select set_config('app.user_id', '66666666-6666-6666-6666-666666666612', true);
select throws_ok($$ select public.edit_payment((select id from fx where k = 'r1'), 1000, (select d from fd where k = 'd1'), 'cash') $$,
  '42501', null, 'a principal cannot change a receipt');
select throws_ok($$ select public.delete_payment((select id from fx where k = 'r1'), 'no') $$, '42501', null, 'nor delete one');
select throws_ok($$ select public.payment_for_edit((select id from fx where k = 'r1')) $$, '42501', null, 'nor open it for editing');
select set_config('app.user_id', '66666666-6666-6666-6666-666666666611', true);

-- cancelled receipts: no edits; deleting the cancellation entry undoes it --------------------------------
insert into fx select 'r2', (public.collect_payment((select id from fx where k = 'st'), 70000, (select d from fd where k = 'd2'), 'cash') ->> 'payment_id')::uuid;
select public.cancel_payment((select id from fx where k = 'r2'), 'bounced');
insert into fx select 'r2c', id from public.payments where reverses_payment_id = (select id from fx where k = 'r2');
select throws_like($$ select public.edit_payment((select id from fx where k = 'r2'), 1000, (select d from fd where k = 'd2'), 'cash') $$,
  '%is cancelled%', 'a cancelled receipt cannot be changed');
select throws_like($$ select public.edit_payment((select id from fx where k = 'r2c'), 1000, (select d from fd where k = 'd2'), 'cash') $$,
  '%cancellation entry cannot be changed%', 'nor its cancellation entry');
select is(public.delete_payment((select id from fx where k = 'r2c'), 'cancelled the wrong receipt') ->> 'action', 'undo_cancel',
  'deleting the cancellation entry undoes the cancellation');
select ok(not exists (select 1 from public.payments where reverses_payment_id = (select id from fx where k = 'r2')), 'the receipt counts again');
select is((select sum(amount) from public.allocations where payment_id = (select id from fx where k = 'r2')), 70000::numeric,
  'and pays for fees again');

-- deleting a receipt made by mistake -------------------------------------------------------------------------
select throws_ok($$ select public.delete_payment((select id from fx where k = 'r2'), '  ') $$,
  'P0001', 'A reason is required to delete a receipt', 'deleting needs a reason');
select is(public.delete_payment((select id from fx where k = 'r2'), 'typed twice') ->> 'action', 'deleted', 'a writer deletes a receipt');
select ok(not exists (select 1 from public.payments where id = (select id from fx where k = 'r2')), 'it is gone');
select is((select sum(amount) from public.allocations where student_id = (select id from fx where k = 'st')),
  (select sum(amount) from public.payments where student_id = (select id from fx where k = 'st'))::numeric,
  'the student''s money is matched again without it');
reset role;
select is((select (details ->> 'amount')::bigint from public.audit_log
            where action = 'delete_payment' and entity_id = (select id from fx where k = 'r2')::text),
  70000::bigint, 'the audit log keeps a copy of the deleted receipt');
set local role fees_api_test;

insert into fx select 'r3', (public.collect_payment((select id from fx where k = 'st'), 30000, (select d from fd where k = 'd2'), 'cash') ->> 'payment_id')::uuid;
select public.cancel_payment((select id from fx where k = 'r3'), 'wrong student');
select lives_ok($$ select public.delete_payment((select id from fx where k = 'r3'), 'test entry') $$, 'a cancelled receipt can be deleted');
select ok(not exists (select 1 from public.payments where id = (select id from fx where k = 'r3') or reverses_payment_id = (select id from fx where k = 'r3')),
  'together with its cancellation entry');

-- closed months
reset role;
insert into public.monthly_snapshots (month, session_id, data)
select date_trunc('month', paid_on)::date, session_id, '{}' from public.payments where id = (select id from fx where k = 'r1')
on conflict (month) do nothing;
set local role fees_api_test;
select throws_like($$ select public.edit_payment((select id from fx where k = 'r1'), 1000, (select paid_on from public.payments where id = (select id from fx where k = 'r1')), 'cash') $$,
  '%is closed%', 'a receipt in a closed month cannot be changed');
select throws_like($$ select public.delete_payment((select id from fx where k = 'r1'), 'no') $$, '%is closed%', 'nor deleted');

select * from finish();
rollback;
