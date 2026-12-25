-- Correcting a receipt in place, and concessions given from the profile.  Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'fees_api_test') then create role fees_api_test nologin; end if;
end $$;
select public.grant_app_access('fees_api_test');
select plan(45);

insert into public.app_users (id, email, password_hash)
values ('66666666-6666-6666-6666-666666666611', 'pgtap-admin6@school.test', 'x'),
       ('66666666-6666-6666-6666-666666666612', 'pgtap-principal6@school.test', 'x')
on conflict (id) do nothing;
update public.profiles set role = 'admin' where id = '66666666-6666-6666-6666-666666666611';
update public.profiles set role = 'principal' where id = '66666666-6666-6666-6666-666666666612';
select set_config('app.user_id', '66666666-6666-6666-6666-666666666611', true);

-- fixtures: a past year far before any real one; three installments of school fee (1,000 each) and transport (300 each)
create temp table fx (k text primary key, id uuid);
grant select on fx to fees_api_test;
insert into public.academic_sessions (name, start_date, end_date) values ('1981-82', '1981-04-01', '1982-03-31'), ('1982-83', '1982-04-01', '1983-03-31');
insert into fx select 's', id from public.academic_sessions where name = '1981-82';
insert into fx select 's2', id from public.academic_sessions where name = '1982-83';
insert into public.installments (session_id, number, name, due_date)
select id, n, 'I' || n, make_date(1981, 4 + 2 * n, 10) from fx, generate_series(1, 3) n where k = 's';
insert into public.fee_heads (name, priority) values ('PGTAP6 School', 10), ('PGTAP6 Transport', 5), ('PGTAP6 Unused', 7);
insert into fx select 'school', id from public.fee_heads where name = 'PGTAP6 School';
insert into fx select 'bus', id from public.fee_heads where name = 'PGTAP6 Transport';
insert into fx select 'unused', id from public.fee_heads where name = 'PGTAP6 Unused';
insert into public.students (admission_no, full_name) values ('PGTAP6-1', 'Edit Child'), ('PGTAP6-2', 'Other Child');
insert into fx select 'st', id from public.students where admission_no = 'PGTAP6-1';
insert into fx select 'other', id from public.students where admission_no = 'PGTAP6-2';
insert into public.student_charges (student_id, session_id, installment_id, fee_head_id, amount)
select (select id from fx where k = 'st'), i.session_id, i.id, h.id, case h.k when 'school' then 100000 else 30000 end
  from public.installments i, fx h where i.session_id = (select id from fx where k = 's') and h.k in ('school', 'bus');
insert into public.student_charges (student_id, session_id, installment_id, fee_head_id, amount)
select (select id from fx where k = 'other'), i.session_id, i.id, (select id from fx where k = 'school'), 100000
  from public.installments i where i.session_id = (select id from fx where k = 's') and i.number = 1;

-- the fee line of an installment, and what it has
create function pg_temp.line(p_head text, p_no integer) returns uuid language sql stable as $$
  select sc.id from public.student_charges sc join public.installments i on i.id = sc.installment_id
   where sc.student_id = (select id from fx where k = 'st') and sc.fee_head_id = (select id from fx where k = p_head) and i.number = p_no $$;
create function pg_temp.paid(p_head text, p_no integer) returns bigint language sql stable as $$
  select coalesce(sum(amount), 0)::bigint from public.allocations where charge_id = pg_temp.line(p_head, p_no) $$;
create function pg_temp.conc(p_head text, p_no integer) returns bigint language sql stable as $$
  select concession from public.student_charges where id = pg_temp.line(p_head, p_no) $$;
create function pg_temp.pay() returns uuid language sql stable as $$ select id from fx where k = 'pay' $$;
create function pg_temp.st() returns uuid language sql stable as $$ select id from fx where k = 'st' $$;

-- a receipt of 1,300 meant for school I1 (1,000) and transport I1 (300)
insert into fx select 'pay', (public.collect_payment(pg_temp.st(), 130000, '1981-06-05', 'cash', null, null,
  jsonb_build_array(jsonb_build_object('charge_id', pg_temp.line('school', 1), 'amount', 100000),
                    jsonb_build_object('charge_id', pg_temp.line('bus', 1), 'amount', 30000))) ->> 'payment_id')::uuid;

-- editing ------------------------------------------------------------------------------------------------
select throws_ok($$ select public.edit_payment(pg_temp.pay(), 50000, '1981-06-05', 'cash', null, null, '  ') $$, 'P0001', null, 'a reason is required');
select throws_ok($$ select public.edit_payment(pg_temp.pay(), 130000, '1981-06-05', 'cash', null, null, 'no change') $$, 'P0001', null, 'saving without a change is refused');
select throws_ok($$ select public.edit_payment(pg_temp.pay(), 0, '1981-06-05', 'cash', null, null, 'x') $$, 'P0001', null, 'the amount must be positive');
select throws_ok($$ select public.edit_payment(pg_temp.pay(), 130000, public.fees_today() + 1, 'cash', null, null, 'x') $$, 'P0001', null, 'no future date');
select throws_ok($$ select public.edit_payment(pg_temp.pay(), 130000, '1981-06-05', 'upi', null, null, 'x') $$, 'P0001', null, 'changing to UPI needs its reference');
select throws_ok($$ select public.edit_payment(pg_temp.pay(), 130000, '1981-06-05', 'cash', null, null, 'x',
  (select jsonb_build_array(jsonb_build_object('charge_id', sc.id, 'amount', 100)) from public.student_charges sc where sc.student_id = (select id from fx where k = 'other'))) $$,
  'P0001', null, 'a receipt cannot pay another student''s fees');
select throws_ok($$ select public.edit_payment(pg_temp.pay(), 10000, '1981-06-05', 'cash', null, null, 'x',
  jsonb_build_array(jsonb_build_object('charge_id', pg_temp.line('school', 1), 'amount', 20000))) $$, 'P0001', null, 'the fees chosen cannot exceed the amount');

select lives_ok($$ select public.edit_payment(pg_temp.pay(), 90000, '1981-06-07', 'upi', 'UTR1', 'fixed', 'wrong amount') $$, 'amount, date, mode and remarks change');
select ok((select amount = 90000 and paid_on = '1981-06-07' and mode = 'upi' and reference_no = 'UTR1' and remarks = 'fixed' from public.payments where id = pg_temp.pay()),
  'the receipt has the new values');
select is(pg_temp.paid('school', 1) + pg_temp.paid('bus', 1), 90000::bigint, 'a lower amount stays on the same fees');
select is((select (before ->> 'amount') || '>' || (after ->> 'amount') || ' ' || reason from public.payment_edits where payment_id = pg_temp.pay()),
  '130000>90000 wrong amount', 'the history keeps before, after and the reason');
select is((select edited_by from public.payment_edits where payment_id = pg_temp.pay()), '66666666-6666-6666-6666-666666666611'::uuid, 'and who did it');
select ok(exists (select 1 from public.audit_log where action = 'edit_payment' and entity_id = pg_temp.pay()::text), 'the change is in the audit log');

select lives_ok($$ select public.edit_payment(pg_temp.pay(), 90000, '1981-06-07', 'upi', 'UTR1', 'fixed', 'wrong fee',
  jsonb_build_array(jsonb_build_object('charge_id', pg_temp.line('school', 3), 'amount', 90000))) $$, 'the fees it paid for change');
select is(pg_temp.paid('school', 3), 90000::bigint, 'the money moved to the chosen fee');
select is(pg_temp.paid('school', 1), 0::bigint, 'and left the old one');
select lives_ok($$ select public.edit_payment(pg_temp.pay(), 90000, '1981-06-07', 'upi', 'UTR1', 'fixed', 'usual rule', '[]') $$, 'no fee chosen: the usual rule');
select is(pg_temp.paid('bus', 1) || ' ' || pg_temp.paid('school', 1), '30000 60000', 'oldest installment first');
select lives_ok($$ select public.edit_payment(pg_temp.pay(), 90000, '1982-05-01', 'upi', null, 'fixed', 'wrong year') $$, 'the date may move to another year');
select is((select session_id from public.payments where id = pg_temp.pay()), (select id from fx where k = 's2'), 'the receipt moves to that year');
select ok(public.edit_payment(pg_temp.pay(), 90000, '1981-06-07', 'cash', null, null, 'back') is not null, 'and back');

-- a closed month is frozen on both sides
insert into public.monthly_snapshots (month, session_id, data) values ('1981-07-01', (select id from fx where k = 's'), '{}');
select throws_ok($$ select public.edit_payment(pg_temp.pay(), 90000, '1981-07-02', 'cash', null, null, 'x') $$, 'P0001', null, 'not into a closed month');
insert into public.monthly_snapshots (month, session_id, data) values ('1981-06-01', (select id from fx where k = 's'), '{}');
select throws_ok($$ select public.edit_payment(pg_temp.pay(), 80000, '1981-06-07', 'cash', null, null, 'x') $$, 'P0001', null, 'nor out of one');
delete from public.monthly_snapshots where month in ('1981-06-01', '1981-07-01');

-- concessions ----------------------------------------------------------------------------------------------
-- now: transport I1 paid, school I1 60,000 of 100,000 paid
select throws_ok($$ select public.add_concession(pg_temp.st(), (select id from fx where k = 's'), (select id from fx where k = 'school'), 240001) $$,
  'P0001', 'The concession is more than what is unpaid on these fees (₹2,400)', 'never more than what is unpaid');
select throws_ok($$ select public.add_concession(pg_temp.st(), (select id from fx where k = 's'), (select id from fx where k = 'unused'), 100) $$,
  'P0001', null, 'nothing unpaid of that type');
select throws_ok($$ select public.add_concession(pg_temp.st(), (select id from fx where k = 's'), null, -5) $$, 'P0001', null, 'a concession is positive');
insert into fx select 'c1', (public.add_concession(pg_temp.st(), (select id from fx where k = 's'), (select id from fx where k = 'school'), 70000, 'Sibling') ->> 'id')::uuid;
select is(pg_temp.conc('school', 1) || ' ' || pg_temp.conc('school', 2) || ' ' || pg_temp.conc('school', 3), '40000 30000 0', 'it comes off the oldest unpaid installment first');
select is(pg_temp.conc('bus', 2), 0::bigint, 'other fee types are untouched');
select is(pg_temp.paid('school', 1), 60000::bigint, 'money already paid stays where it was');
select is((select sum(remaining)::bigint from public.student_dues(pg_temp.st())), 230000::bigint, 'what is left to pay drops by the concession');
insert into fx select 'c2', (public.add_concession(pg_temp.st(), (select id from fx where k = 's'), null, 50000) ->> 'id')::uuid;
select is(pg_temp.conc('bus', 2) || ' ' || pg_temp.conc('school', 2), '30000 50000', 'all types: installment by installment');
select is((select (g ->> 'amount')::bigint from jsonb_array_elements(public.student_concession_list(pg_temp.st()) -> 'given') g
            where g ->> 'id' = (select id::text from fx where k = 'c1')), 70000::bigint, 'the list shows what was given');
select is(jsonb_array_length(public.student_concession_list(pg_temp.st()) -> 'other'), 0, 'nothing besides it');

select is(public.remove_concession(pg_temp.st(), (select id from fx where k = 'c1')), 70000::bigint, 'taking it back returns the amount');
select is(pg_temp.conc('school', 1) || ' ' || pg_temp.conc('school', 2), '0 20000', 'only its own part is taken back');
select throws_ok($$ select public.remove_concession(pg_temp.st(), (select id from fx where k = 'c1')) $$, 'P0001', null, 'not twice');
select throws_ok($$ select public.remove_concession((select id from fx where k = 'other'), (select id from fx where k = 'c2')) $$, 'P0001', null, 'not through another student');

-- lowered in the fee plan: the list follows; set higher there: shown as other
update public.student_charges set concession = 5000 where id = pg_temp.line('school', 2);
select is((public.student_concession_list(pg_temp.st()) #>> '{given,0,amount}')::bigint, 35000::bigint, 'the list shrinks with the fee line');
update public.student_charges set concession = 7000 where id = pg_temp.line('school', 3);
select is((public.student_concession_list(pg_temp.st()) #>> '{other,0,amount}')::bigint, 7000::bigint, 'a concession set in the fee plan is listed apart');

-- left and back: a concession removed while the lines are waived does not come back
select is(public.withdraw_student(pg_temp.st(), '1981-07-01', true), 3, 'the later lines still payable are waived');
select is(public.remove_concession(pg_temp.st(), (select id from fx where k = 'c2')), 35000::bigint, 'taken back while waived');
select is(public.reactivate_student(pg_temp.st(), true), 3, 're-activated');
select is(pg_temp.conc('bus', 2) || ' ' || pg_temp.conc('school', 2) || ' ' || pg_temp.conc('school', 3), '0 0 7000', 're-activation restores only what is still given');

-- who may: writers only, and helpers stay internal
select set_config('app.user_id', '66666666-6666-6666-6666-666666666612', true);
set local role fees_api_test;
select throws_ok($$ select public.edit_payment((select id from fx where k = 'pay'), 1, '1981-06-07', 'cash', null, null, 'x') $$, '42501', null, 'a principal cannot edit a receipt');
select throws_ok($$ select public.add_concession((select id from fx where k = 'st'), (select id from fx where k = 's'), null, 100) $$, '42501', null, 'nor give a concession');
reset role;

select * from finish();
rollback;
