-- =============================================================================
-- Correcting a receipt, and concessions given from the student's profile
--
--   * edit_payment(): correct a receipt in place (amount, date, mode, reference, remarks, what it pays for).
--     It keeps its number; what it said before and after, who changed it and why stay in payment_edits.
--   * add_concession(): take an amount off what is still unpaid of one fee type (or of all of them), oldest
--     installment first. Kept in student_concessions so it can be listed and taken back (remove_concession).
-- The money itself still lives in payments and in student_charges.concession: nothing else changes.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Receipt corrections
-- ---------------------------------------------------------------------------
create table public.payment_edits (
  id          uuid primary key default gen_random_uuid(),
  payment_id  uuid not null references public.payments (id) on delete cascade,
  reason      text not null,
  before      jsonb not null,     -- {amount, paid_on, mode, reference_no, remarks, paid_for: [{session, installment, fee_head, amount}]}
  after       jsonb not null,
  edited_by   uuid default public.current_user_id() references public.app_users (id) on delete set null,
  edited_at   timestamptz not null default now()
);
create index payment_edits_payment_idx on public.payment_edits (payment_id, edited_at desc);
alter table public.payment_edits enable row level security;
create policy staff_read on public.payment_edits for select to public using ((select public.is_staff()));

-- What a receipt says now (internal)
create function public.receipt_snapshot(p_payment uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
           'amount', p.amount, 'paid_on', p.paid_on, 'mode', p.mode, 'reference_no', p.reference_no, 'remarks', p.remarks,
           'paid_for', (select coalesce(jsonb_agg(jsonb_build_object(
                                 'session', s.name, 'installment', i.name, 'fee_head', fh.name, 'amount', a.amount)
                               order by s.start_date nulls last, i.number, fh.priority, fh.name), '[]'::jsonb)
                          from public.allocations a
                          left join public.academic_sessions s on s.id = a.session_id
                          left join public.installments i on i.id = a.installment_id
                          left join public.fee_heads fh on fh.id = a.fee_head_id
                         where a.payment_id = p.id))
    from public.payments p where p.id = p_payment
$$;

-- p_targets: null keeps what the receipt was meant to pay for; an array replaces it ([] = the usual rule, oldest first)
create function public.edit_payment(
  p_payment   uuid,
  p_amount    bigint,
  p_paid_on   date,
  p_mode      public.payment_mode,
  p_reference text,
  p_remarks   text,
  p_reason    text,
  p_targets   jsonb default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_p       public.payments;
  v_ref     text := nullif(trim(p_reference), '');
  v_session uuid;
  v_before  jsonb;
  v_after   jsonb;
  v_prev    text;
  v_tsum    bigint;
  v_bad     integer;
  v_closed  date;
begin
  perform public.assert_writer();
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason for the change'; end if;
  select * into v_p from public.payments where id = p_payment for update;
  if not found then raise exception 'Payment not found'; end if;
  if v_p.amount < 0 then raise exception 'A cancellation entry cannot be edited'; end if;
  if exists (select 1 from public.payments where reverses_payment_id = p_payment) then
    raise exception 'Receipt % is cancelled and cannot be edited', v_p.receipt_no;
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Amount must be greater than zero'; end if;
  if p_paid_on is null then raise exception 'Enter the payment date'; end if;
  if p_paid_on > public.fees_today() then raise exception 'Payment date cannot be in the future'; end if;
  -- receipts loaded from the old records have no reference: ask for one only when the mode becomes one that has it
  if p_mode in ('cheque', 'upi', 'bank_transfer') and p_mode <> v_p.mode and v_ref is null then
    raise exception '%', case when p_mode = 'cheque' then 'Enter the cheque number.' else 'Enter the transaction / UTR reference.' end;
  end if;

  -- the figures of a closed month are frozen: neither the old nor the new date may be in one
  select month into v_closed from public.monthly_snapshots
   where month in (date_trunc('month', v_p.paid_on)::date, date_trunc('month', p_paid_on)::date) order by month limit 1;
  if v_closed is not null then
    raise exception 'The month % is closed. Reopen it before changing receipts dated in it.', to_char(v_closed, 'Mon YYYY');
  end if;

  v_session := public.session_for_date(p_paid_on);
  if v_session is null then
    raise exception 'No academic session covers %. Create the session first.', to_char(p_paid_on, 'DD Mon YYYY');
  end if;

  if p_targets is not null then
    select coalesce(sum((t ->> 'amount')::bigint), 0),
           count(*) filter (where (t ->> 'amount')::bigint <= 0
                               or not exists (select 1 from public.student_charges sc
                                               where sc.id = (t ->> 'charge_id')::uuid and sc.student_id = v_p.student_id))
      into v_tsum, v_bad
      from jsonb_array_elements(p_targets) t;
    if v_bad > 0 then raise exception 'Invalid allocation lines'; end if;
    if v_tsum > p_amount then raise exception 'Allocated amount exceeds the payment amount'; end if;
  end if;

  v_before := public.receipt_snapshot(p_payment);
  v_prev := public.set_skip_realloc(true);
  update public.payments
     set amount = p_amount, paid_on = p_paid_on, session_id = v_session, mode = p_mode,
         reference_no = v_ref, remarks = nullif(trim(p_remarks), '')
   where id = p_payment;
  if p_targets is not null then
    delete from public.payment_targets where payment_id = p_payment;
    insert into public.payment_targets (payment_id, charge_id, amount)
    select p_payment, (t ->> 'charge_id')::uuid, sum((t ->> 'amount')::bigint)
      from jsonb_array_elements(p_targets) t
     group by (t ->> 'charge_id')::uuid;
    update public.payments set session_hint_id = null, fee_head_hint_id = null, installment_hint_id = null where id = p_payment;
  end if;
  perform set_config('fees.skip_realloc', v_prev, true);
  perform public.reallocate_student(v_p.student_id);

  v_after := public.receipt_snapshot(p_payment);
  if v_after = v_before then raise exception 'Nothing was changed on this receipt'; end if;

  -- a call or activity dated after the new payment date cannot have brought it in
  delete from public.recovery_credits rc
   where rc.payment_id = p_payment
     and (exists (select 1 from public.parent_calls c where c.id = rc.call_id and c.call_date > p_paid_on)
          or exists (select 1 from public.recovery_participants rp join public.recovery_activities a on a.id = rp.activity_id
                      where rp.id = rc.participant_id and a.start_date > p_paid_on));

  insert into public.payment_edits (payment_id, reason, before, after) values (p_payment, trim(p_reason), v_before, v_after);
  perform public.audit('edit_payment', 'payments', p_payment::text,
    jsonb_build_object('receipt_no', v_p.receipt_no, 'student', v_p.student_id, 'reason', trim(p_reason), 'before', v_before, 'after', v_after));
  return jsonb_build_object('payment_id', p_payment, 'receipt_no', v_p.receipt_no);
end $$;

-- ---------------------------------------------------------------------------
-- Concessions given from the profile
-- ---------------------------------------------------------------------------
create table public.student_concessions (
  id           uuid primary key default gen_random_uuid(),
  student_id   uuid not null references public.students (id) on delete cascade,
  session_id   uuid not null references public.academic_sessions (id) on delete cascade,
  fee_head_id  uuid references public.fee_heads (id),      -- null = all fee types
  amount       bigint not null check (amount > 0),         -- as given
  reason       text,
  created_by   uuid default public.current_user_id() references public.app_users (id) on delete set null,
  created_at   timestamptz not null default now(),
  removed_by   uuid references public.app_users (id) on delete set null,
  removed_at   timestamptz
);
create index student_concessions_student_idx on public.student_concessions (student_id, created_at desc);

-- The part of each concession that sits on each fee line (always within that line's concession)
create table public.student_concession_lines (
  concession_id  uuid not null references public.student_concessions (id) on delete cascade,
  charge_id      uuid not null references public.student_charges (id) on delete cascade,
  amount         bigint not null check (amount > 0),
  primary key (concession_id, charge_id)
);
create index student_concession_lines_charge_idx on public.student_concession_lines (charge_id);

alter table public.student_concessions      enable row level security;
alter table public.student_concession_lines enable row level security;
create policy staff_read on public.student_concessions      for select to public using ((select public.is_staff()));
create policy staff_read on public.student_concession_lines for select to public using ((select public.is_staff()));

-- When a line's concession is lowered elsewhere (fee plan, new class amount), the listed concessions shrink with it,
-- newest first, so the list never claims more than the fee lines really carry.
create function public.student_charges_trim_concessions() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  l      record;
  v_left bigint := new.concession;
  v_keep bigint;
begin
  for l in select cl.concession_id, cl.amount
             from public.student_concession_lines cl join public.student_concessions c on c.id = cl.concession_id
            where cl.charge_id = new.id order by c.created_at, c.id loop
    v_keep := least(l.amount, v_left);
    v_left := v_left - v_keep;
    if v_keep = 0 then
      delete from public.student_concession_lines where concession_id = l.concession_id and charge_id = new.id;
      update public.student_concessions c set removed_at = now(), removed_by = public.current_user_id()
       where c.id = l.concession_id and c.removed_at is null
         and not exists (select 1 from public.student_concession_lines x where x.concession_id = c.id);
    elsif v_keep < l.amount then
      update public.student_concession_lines set amount = v_keep where concession_id = l.concession_id and charge_id = new.id;
    end if;
  end loop;
  return null;
end $$;
create trigger student_charges_trim_concessions
  after update of concession, amount on public.student_charges
  for each row when (new.concession < old.concession)
  execute function public.student_charges_trim_concessions();

-- Take p_amount off the unpaid part of one fee type (null = all) of one session, oldest installment first
create function public.add_concession(
  p_student  uuid,
  p_session  uuid,
  p_fee_head uuid,
  p_amount   bigint,
  p_reason   text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  d       record;
  v_id    uuid;
  v_left  bigint := p_amount;
  v_total bigint := 0;
  v_take  bigint;
  v_ids   uuid[] := '{}';
  v_amts  bigint[] := '{}';
  v_lines jsonb := '[]';
begin
  perform public.assert_writer();
  if p_amount is null or p_amount <= 0 then raise exception 'Enter a concession greater than zero'; end if;
  if not exists (select 1 from public.students where id = p_student) then raise exception 'Student not found'; end if;
  -- same lock as the allocation engine: what is unpaid cannot change underneath
  perform pg_advisory_xact_lock(hashtextextended('fees.realloc:' || p_student::text, 0));

  for d in select * from public.student_dues(p_student) x
            where x.session_id = p_session and (p_fee_head is null or x.fee_head_id = p_fee_head) and x.remaining > 0
            order by x.due_date, x.installment_no, x.fee_head_priority, x.fee_head, x.charge_id loop
    v_total := v_total + d.remaining;
    v_take := least(d.remaining, v_left);
    continue when v_take <= 0;
    v_left := v_left - v_take;
    v_ids := v_ids || d.charge_id;
    v_amts := v_amts || v_take;
    v_lines := v_lines || jsonb_build_object('installment', d.installment_name, 'fee_head', d.fee_head, 'amount', v_take);
  end loop;
  if v_total = 0 then raise exception 'Nothing is unpaid on these fees, so there is nothing to take the concession off'; end if;
  if v_left > 0 then
    raise exception 'The concession is more than what is unpaid on these fees (₹%)', trim(trailing '.' from to_char(v_total / 100.0, 'FM99,99,99,99,990.99'));
  end if;

  insert into public.student_concessions (student_id, session_id, fee_head_id, amount, reason)
  values (p_student, p_session, p_fee_head, p_amount, nullif(trim(p_reason), ''))
  returning id into v_id;
  insert into public.student_concession_lines (concession_id, charge_id, amount)
  select v_id, u.id, u.amt from unnest(v_ids, v_amts) u(id, amt);
  update public.student_charges sc set concession = sc.concession + u.amt
    from unnest(v_ids, v_amts) u(id, amt) where sc.id = u.id;

  perform public.audit('add_concession', 'student_concessions', v_id::text,
    jsonb_build_object('student', p_student, 'session', p_session, 'fee_head', p_fee_head, 'amount', p_amount,
                       'reason', nullif(trim(p_reason), ''), 'lines', v_lines));
  return jsonb_build_object('id', v_id, 'lines', v_lines);
end $$;

-- Take a concession back: the fees it covered are payable again. Returns the amount (paise).
create function public.remove_concession(p_student uuid, p_concession uuid) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_ids   uuid[];
  v_amts  bigint[];
  v_total bigint;
begin
  perform public.assert_writer();
  perform pg_advisory_xact_lock(hashtextextended('fees.realloc:' || p_student::text, 0));
  perform 1 from public.student_concessions where id = p_concession and student_id = p_student and removed_at is null for update;
  if not found then raise exception 'Concession not found'; end if;

  select array_agg(charge_id), array_agg(amount), coalesce(sum(amount), 0) into v_ids, v_amts, v_total
    from public.student_concession_lines where concession_id = p_concession;
  delete from public.student_concession_lines where concession_id = p_concession;
  update public.student_concessions set removed_at = now(), removed_by = public.current_user_id() where id = p_concession;
  -- a line waived because the student left stays waived; only what re-activation restores is lowered
  update public.student_charges sc
     set concession = case when sc.concession_before_waiver is null then greatest(0, sc.concession - u.amt) else sc.concession end,
         concession_before_waiver = case when sc.concession_before_waiver is not null then greatest(0, sc.concession_before_waiver - u.amt) end
    from unnest(v_ids, v_amts) u(id, amt) where sc.id = u.id;

  perform public.audit('remove_concession', 'student_concessions', p_concession::text,
    jsonb_build_object('student', p_student, 'amount', v_total));
  return v_total;
end $$;

-- The concessions of a student: those given from the profile, and what the fee lines carry besides them
-- (loaded with the old records or set in the fee plan), per year and fee type
create function public.student_concession_list(p_student uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_staff();
  return jsonb_build_object(
    'given', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', c.id, 'session_name', s.name, 'is_current', s.is_current, 'fee_head', fh.name, 'amount', x.amount,
               'reason', c.reason, 'created_at', c.created_at,
               'author', coalesce(nullif(pr.full_name, ''), pr.email), 'lines', x.lines)
             order by c.created_at desc, c.id), '[]'::jsonb)
        from public.student_concessions c
        join public.academic_sessions s on s.id = c.session_id
        left join public.fee_heads fh on fh.id = c.fee_head_id
        left join public.profiles pr on pr.id = c.created_by
        join lateral (
          select sum(cl.amount) as amount,
                 jsonb_agg(jsonb_build_object('installment', i.name, 'fee_head', h.name, 'amount', cl.amount)
                           order by i.due_date, i.number, h.priority) as lines
            from public.student_concession_lines cl
            join public.student_charges sc on sc.id = cl.charge_id
            join public.installments i on i.id = sc.installment_id
            join public.fee_heads h on h.id = sc.fee_head_id
           where cl.concession_id = c.id
        ) x on x.amount > 0
       where c.student_id = p_student and c.removed_at is null),
    'other', (
      select coalesce(jsonb_agg(jsonb_build_object('session_name', o.session_name, 'is_current', o.is_current,
                                                   'fee_head', o.fee_head, 'amount', o.amount)
             order by o.start_date desc, o.priority, o.fee_head), '[]'::jsonb)
        from (
          select s.name as session_name, s.is_current, s.start_date, fh.name as fee_head, fh.priority,
                 sum(sc.concession - coalesce(cl.amount, 0)) as amount
            from public.student_charges sc
            join public.academic_sessions s on s.id = sc.session_id
            join public.fee_heads fh on fh.id = sc.fee_head_id
            left join (select l.charge_id, sum(l.amount) as amount from public.student_concession_lines l group by l.charge_id) cl
                   on cl.charge_id = sc.id
           where sc.student_id = p_student and sc.concession > 0
           group by s.name, s.is_current, s.start_date, fh.name, fh.priority
          having sum(sc.concession - coalesce(cl.amount, 0)) > 0) o));
end $$;

-- ---------------------------------------------------------------------------
-- Function privileges: new internal helpers stay with the owner (re-run grant_app_access after this migration)
-- ---------------------------------------------------------------------------
create or replace function public.grant_app_access(p_role name) returns void
language plpgsql set search_path = public as $$
begin
  execute format('grant usage on schema public, extensions to %I', p_role);
  execute format('grant select, insert, update, delete on all tables in schema public to %I', p_role);
  execute format('grant usage, select on all sequences in schema public to %I', p_role);
  execute format('grant execute on all functions in schema public to %I', p_role);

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
