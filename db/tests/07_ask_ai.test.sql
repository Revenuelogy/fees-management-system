-- What the AI may read (schema ask, role fees_ai_reader).  Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

insert into public.app_users (id, email, password_hash)
values ('77777777-7777-7777-7777-777777777711', 'pgtap-principal7@school.test', 'x'),
       ('77777777-7777-7777-7777-777777777712', 'pgtap-caller7@school.test', 'x')
on conflict (id) do nothing;
update public.profiles set role = 'principal' where id = '77777777-7777-7777-7777-777777777711';
update public.profiles set role = 'caller' where id = '77777777-7777-7777-7777-777777777712';
select set_config('app.user_id', '77777777-7777-7777-7777-777777777711', true);

-- fixtures: two past years; one student with a concession, a part payment, old dues and a cancelled receipt
insert into public.academic_sessions (name, start_date, end_date) values ('1971-72', '1971-04-01', '1972-03-31'), ('1972-73', '1972-04-01', '1973-03-31');
insert into public.installments (session_id, number, name, due_date)
select id, 1, 'Q1', start_date + 30 from public.academic_sessions where name in ('1971-72', '1972-73');
insert into public.classes (name, sort_order) values ('PGTAP7 Class', 977);
insert into public.fee_heads (name, priority) values ('PGTAP7 School', 977);
insert into public.students (admission_no, full_name, phone) values ('PGTAP7-1', 'Ask Child', '9000000771');
insert into public.enrollments (student_id, session_id, class_id)
select st.id, s.id, c.id from public.students st, public.academic_sessions s, public.classes c
 where st.admission_no = 'PGTAP7-1' and s.name in ('1971-72', '1972-73') and c.name = 'PGTAP7 Class';
insert into public.student_charges (student_id, session_id, installment_id, fee_head_id, amount, concession)
select st.id, s.id, i.id, h.id, case s.name when '1971-72' then 50000 else 200050 end, case s.name when '1971-72' then 0 else 50000 end
  from public.students st, public.academic_sessions s, public.installments i, public.fee_heads h
 where st.admission_no = 'PGTAP7-1' and s.name in ('1971-72', '1972-73') and i.session_id = s.id and h.name = 'PGTAP7 School';
insert into public.payments (receipt_no, student_id, session_id, paid_on, amount, mode)
select v.no, st.id, s.id, v.day, v.amount, 'upi'
  from public.students st, public.academic_sessions s, (values ('PGTAP7-A', date '1972-06-10', 80000), ('PGTAP7-B', date '1972-06-20', 10000)) v(no, day, amount)
 where st.admission_no = 'PGTAP7-1' and s.name = '1972-73';
insert into public.payments (receipt_no, student_id, session_id, paid_on, amount, mode, reverses_payment_id)
select 'PGTAP7-BR', p.student_id, p.session_id, p.paid_on, -p.amount, 'upi', p.id from public.payments p where p.receipt_no = 'PGTAP7-B';

create temp table fx as
select b.* from public.academic_sessions s, lateral public.student_balances(s.id) b where s.name = '1972-73' and b.admission_no = 'PGTAP7-1';
create temp table pos as
select public.fee_position(s.id) as j from public.academic_sessions s where s.name = '1972-73';
grant select on fx, pos to fees_ai_reader;

-- the role
select is((select rolsuper or rolcreaterole or rolcreatedb or rolcanlogin or rolbypassrls from pg_roles where rolname = 'fees_ai_reader'), false,
  'the AI role is not a login and has no special right');
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname in ('public', 'ask') and c.relkind in ('r', 'v', 'm', 'p')
              and (has_table_privilege('fees_ai_reader', c.oid, 'insert') or has_table_privilege('fees_ai_reader', c.oid, 'update')
                or has_table_privilege('fees_ai_reader', c.oid, 'delete') or has_table_privilege('fees_ai_reader', c.oid, 'truncate'))), 0,
  'it may not change any table');
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p') and has_table_privilege('fees_ai_reader', c.oid, 'select')), 0,
  'it may not read any table of the app');
select is((select string_agg(p.proname, ', ' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and has_function_privilege('fees_ai_reader', p.oid, 'execute')
              and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')),
  'parent_promises, sees_school, student_balances', 'it may run only the three functions behind the views');
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'ask' and c.relkind = 'v' and not has_table_privilege('fees_ai_reader', c.oid, 'select')), 0,
  'it reads every ask view');
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'ask' and c.relkind = 'v' and obj_description(c.oid, 'pg_class') is null), 0, 'every view is described');
select is((select count(*)::int from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'ask' and c.relkind = 'v' and a.attnum > 0
              and a.attname ~ '(student_name|parent_name|father_name|mother_name|phone|address|remarks|note|summary|admission_no|receipt_no|reference_no|reason)$'
              and coalesce(col_description(c.oid, a.attnum), '') not like '[personal]%'), 0, 'names, numbers and free text are marked personal');

-- figures, in rupees
set local role fees_ai_reader;
select is((select total_fees_this_year from ask.student_fees where admission_no = 'PGTAP7-1' and year = '1972-73'), 1500.50, 'fees after concession, in rupees');
select is((select concession from ask.student_fees where admission_no = 'PGTAP7-1' and year = '1972-73'), 500.00, 'concession');
select is((select total_fees_due * 100 from ask.student_fees where admission_no = 'PGTAP7-1' and year = '1972-73')::bigint, (select total_pending from fx), 'total fees due is the app''s figure');
select is((select received_this_year * 100 from ask.student_fees where admission_no = 'PGTAP7-1' and year = '1972-73')::bigint, (select received from fx), 'received is the app''s figure');
select is((select fee_status from ask.student_fees where admission_no = 'PGTAP7-1' and year = '1972-73'), 'Part paid', 'status in words');
select is((select sum(total_fees_due) * 100 from ask.student_fees where year = '1972-73')::bigint, (select (j ->> 'balance_all')::bigint from pos), 'the sum equals fee_position');
select is((select sum(remaining) * 100 from ask.fee_lines where year = '1972-73')::bigint, (select (j ->> 'balance')::bigint from pos), 'fee lines add up to remaining this year');
select is((select sum(received) * 100 from ask.fee_lines where year = '1972-73')::bigint, (select (j ->> 'received')::bigint from pos), 'fee lines add up to received this year');
select is((select string_agg(receipt_no || ' ' || amount || ' ' || payment_mode || ' ' || paid_month, ',') from ask.receipts where receipt_no like 'PGTAP7-%'),
  'PGTAP7-A 800.00 UPI 1972-06', 'a cancelled receipt and its reversal are left out');
select is((select sum(amount) from ask.receipt_splits where paid_month = '1972-06'), (select sum(amount) from ask.receipts where paid_month = '1972-06'), 'splits add up to the receipts');
select is((select string_agg(paid_for || ' ' || amount, ', ' order by paid_for) from ask.receipt_splits where paid_month = '1972-06'),
  'Past years 500.00, This year 300.00', 'what the receipt paid for');

-- no change, no other table
select throws_ok($$delete from ask.years$$, '42501', null, 'no delete');
select throws_ok($$update ask.classes set class = 'x'$$, '42501', null, 'no update');
select throws_ok($$insert into ask.classes (class) values ('x')$$, '42501', null, 'no insert');
select throws_ok($$select * from public.app_users$$, '42501', null, 'no logins');
select throws_ok($$select * from public.payments$$, '42501', null, 'no tables of the app');
select throws_ok($$select public.close_month(date '1972-06-01')$$, '42501', null, 'no functions of the app');
reset role;

-- callers and strangers get no rows
select set_config('app.user_id', '77777777-7777-7777-7777-777777777712', true);
set local role fees_ai_reader;
select is((select count(*)::int from ask.receipts) + (select count(*)::int from ask.families) + (select count(*)::int from ask.student_fees), 0, 'a caller sees nothing');
select set_config('app.user_id', '', true);
select is((select count(*)::int from ask.receipts) + (select count(*)::int from ask.families) + (select count(*)::int from ask.years), 0, 'nobody signed in: nothing');
reset role;

select * from finish();
rollback;
