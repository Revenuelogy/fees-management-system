-- =============================================================================
-- Fixing a receipt
--
--   * A receipt typed wrong (amount, date, mode, reference, remarks or the fees it pays for) is edited in place:
--     edit_payment. It keeps its number, or gets the next number of the other year when its date moves into
--     another session. payment_for_edit gives the edit screen the receipt and the fees open to it.
--   * A receipt made by mistake (wrong student, typed twice, a test) is deleted: delete_payment. Deleting a
--     cancellation entry undoes the cancellation instead.
--   * A receipt whose money came back (cheque bounced, refund) is still cancelled with cancel_payment: it stays on
--     record, marked cancelled, with a reversing entry.
--   * Every change writes an audit row with the receipt as it was (a deleted receipt's full copy), and nothing
--     dated in a closed month can be changed or deleted.
-- Allocations follow automatically (reallocate_student), as for a new receipt.
-- =============================================================================

alter table public.payments
  add column edited_at timestamptz,
  add column edited_by uuid references public.app_users (id) on delete set null;

-- Closed months: a receipt dated in one can be neither changed nor deleted (new ones were already refused)
create function public.payments_check_closed_month_change() returns trigger
language plpgsql as $$
declare d date;
begin
  foreach d in array case when tg_op = 'DELETE' then array[old.paid_on] else array[old.paid_on, new.paid_on] end loop
    if exists (select 1 from public.monthly_snapshots where month = date_trunc('month', d)::date) then
      raise exception 'The month % is closed. Reopen it before changing receipts dated in it.', to_char(d, 'Mon YYYY')
        using errcode = 'P0001';
    end if;
  end loop;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger payments_check_closed_month_change
  before update or delete on public.payments
  for each row execute function public.payments_check_closed_month_change();

-- A changed or deleted receipt re-matches the student's money (as a new receipt does)
create trigger payments_realloc_upd after update on public.payments
  referencing new table as changed_rows old table as old_rows for each statement execute function public.trg_realloc_both_rows();
create trigger payments_realloc_del after delete on public.payments
  referencing old table as changed_rows for each statement execute function public.trg_realloc_new_rows();

-- The receipt as the edit screen needs it: its details, what it pays for now, and every fee still open to it
-- (what is left after the student's other receipts, so this receipt's own share counts as open).
create function public.payment_for_edit(p_payment uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_p   public.payments;
  v_st  public.students;
begin
  perform public.assert_writer();
  select * into v_p from public.payments where id = p_payment;
  if not found then raise exception 'Payment not found'; end if;
  if v_p.reverses_payment_id is not null then
    raise exception 'A cancellation entry cannot be changed. Open the receipt it cancelled.';
  end if;
  if exists (select 1 from public.payments where reverses_payment_id = p_payment) then
    raise exception 'Receipt % is cancelled. Undo the cancellation before changing it.', v_p.receipt_no;
  end if;
  select * into v_st from public.students where id = v_p.student_id;

  return jsonb_build_object(
    'today', public.fees_today(),
    'payment', jsonb_build_object(
      'id', v_p.id, 'receipt_no', v_p.receipt_no, 'student_id', v_p.student_id, 'student_name', v_st.full_name,
      'admission_no', v_st.admission_no, 'paid_on', v_p.paid_on, 'amount', v_p.amount, 'mode', v_p.mode,
      'reference_no', v_p.reference_no, 'remarks', v_p.remarks, 'source', v_p.source, 'session_id', v_p.session_id,
      'session_name', (select name from public.academic_sessions where id = v_p.session_id)),
    -- chosen at the counter (or named by an import): the edit screen opens on "Choose"
    'chosen', exists (select 1 from public.payment_targets where payment_id = p_payment)
              or num_nonnulls(v_p.session_hint_id, v_p.fee_head_hint_id, v_p.installment_hint_id) > 0,
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('charge_id', a.charge_id, 'amount', a.amount)), '[]'::jsonb)
                from (select charge_id, sum(amount) as amount from public.allocations
                       where payment_id = p_payment and charge_id is not null group by charge_id) a),
    'advance', (select coalesce(sum(amount), 0) from public.allocations where payment_id = p_payment and charge_id is null),
    'closed', exists (select 1 from public.monthly_snapshots where month = date_trunc('month', v_p.paid_on)::date),
    'dues', (select coalesce(jsonb_agg(jsonb_build_object(
                       'charge_id', sc.id, 'session_id', s.id, 'session_name', s.name, 'session_start', s.start_date,
                       'installment_id', i.id, 'installment_no', i.number, 'installment_name', i.name, 'due_date', i.due_date,
                       'fee_head_id', fh.id, 'fee_head', fh.name, 'fee_head_priority', fh.priority,
                       'amount', sc.amount, 'concession', sc.concession, 'net_amount', sc.net_amount,
                       'paid', coalesce(o.amt, 0), 'remaining', sc.net_amount - coalesce(o.amt, 0),
                       'is_overdue', i.due_date <= public.fees_today())
                     order by s.start_date, i.number, fh.priority, fh.name, sc.id), '[]'::jsonb)
               from public.student_charges sc
               join public.installments i on i.id = sc.installment_id
               join public.academic_sessions s on s.id = sc.session_id
               join public.fee_heads fh on fh.id = sc.fee_head_id
               left join (select a.charge_id, sum(a.amount) amt from public.allocations a
                           where a.student_id = v_p.student_id and a.charge_id is not null and a.payment_id <> p_payment
                           group by a.charge_id) o on o.charge_id = sc.id
              where sc.student_id = v_p.student_id
                and sc.net_amount - coalesce(o.amt, 0) > 0)
  );
end $$;

-- Change a receipt. p_targets ([{charge_id, amount}], paise) are the fees it pays for, as at the counter; [] lets the
-- usual rule decide. Hints from an import are dropped: what the cashier saves is what it pays for.
create function public.edit_payment(
  p_payment   uuid,
  p_amount    bigint,
  p_paid_on   date,
  p_mode      public.payment_mode,
  p_reference text default null,
  p_remarks   text default null,
  p_targets   jsonb default '[]'
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_old       public.payments;
  v_session   uuid;
  v_receipt   text;
  v_prev      text;
  v_tsum      bigint;
  v_bad       integer;
  v_before    jsonb;
  v_after     jsonb;
  v_dropped   boolean := false;
begin
  perform public.assert_writer();
  select * into v_old from public.payments where id = p_payment for update;
  if not found then raise exception 'Payment not found'; end if;
  if v_old.reverses_payment_id is not null then
    raise exception 'A cancellation entry cannot be changed. Open the receipt it cancelled.';
  end if;
  if exists (select 1 from public.payments where reverses_payment_id = p_payment) then
    raise exception 'Receipt % is cancelled. Undo the cancellation before changing it.', v_old.receipt_no;
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Amount must be greater than zero'; end if;
  if p_paid_on is null then raise exception 'Enter the payment date'; end if;
  if p_paid_on > public.fees_today() then raise exception 'Payment date cannot be in the future'; end if;
  v_session := public.session_for_date(p_paid_on);
  if v_session is null then
    raise exception 'No academic session covers %. Create the session first.', to_char(p_paid_on, 'DD Mon YYYY');
  end if;

  select coalesce(sum((t ->> 'amount')::bigint), 0),
         count(*) filter (where (t ->> 'amount')::bigint <= 0
                             or not exists (select 1 from public.student_charges sc
                                             where sc.id = (t ->> 'charge_id')::uuid and sc.student_id = v_old.student_id))
    into v_tsum, v_bad
    from jsonb_array_elements(coalesce(p_targets, '[]'::jsonb)) t;
  if v_bad > 0 then raise exception 'Invalid allocation lines'; end if;
  if v_tsum > p_amount then raise exception 'Allocated amount exceeds the payment amount'; end if;

  v_before := jsonb_build_object(
    'receipt_no', v_old.receipt_no, 'paid_on', v_old.paid_on, 'amount', v_old.amount, 'mode', v_old.mode,
    'reference_no', v_old.reference_no, 'remarks', v_old.remarks,
    'targets', (select coalesce(jsonb_agg(jsonb_build_object('charge_id', charge_id, 'amount', amount) order by charge_id), '[]'::jsonb)
                  from public.payment_targets where payment_id = p_payment));

  -- a date in another year gives the receipt that year's next number
  v_receipt := case when v_session = v_old.session_id then v_old.receipt_no else public.next_receipt_no(v_session) end;

  v_prev := public.set_skip_realloc(true);
  update public.payments
     set receipt_no = v_receipt, session_id = v_session, paid_on = p_paid_on, amount = p_amount, mode = p_mode,
         reference_no = nullif(trim(p_reference), ''), remarks = nullif(trim(p_remarks), ''),
         session_hint_id = null, fee_head_hint_id = null, installment_hint_id = null,
         edited_at = now(), edited_by = public.current_user_id()
   where id = p_payment;
  delete from public.payment_targets where payment_id = p_payment;
  insert into public.payment_targets (payment_id, charge_id, amount)
  select p_payment, (t ->> 'charge_id')::uuid, sum((t ->> 'amount')::bigint)
    from jsonb_array_elements(coalesce(p_targets, '[]'::jsonb)) t
   group by (t ->> 'charge_id')::uuid;
  perform set_config('fees.skip_realloc', v_prev, true);
  perform public.reallocate_student(v_old.student_id);

  -- the call or activity it was counted for must still come before the (new) date
  delete from public.recovery_credits rc
   where rc.payment_id = p_payment
     and (exists (select 1 from public.parent_calls c where c.id = rc.call_id and c.call_date > p_paid_on)
          or exists (select 1 from public.recovery_participants rp
                       join public.recovery_activities a on a.id = rp.activity_id
                      where rp.id = rc.participant_id and a.start_date > p_paid_on));
  v_dropped := found;

  v_after := jsonb_build_object(
    'receipt_no', v_receipt, 'paid_on', p_paid_on, 'amount', p_amount, 'mode', p_mode,
    'reference_no', nullif(trim(p_reference), ''), 'remarks', nullif(trim(p_remarks), ''),
    'targets', (select coalesce(jsonb_agg(jsonb_build_object('charge_id', charge_id, 'amount', amount) order by charge_id), '[]'::jsonb)
                  from public.payment_targets where payment_id = p_payment));
  perform public.audit('edit_payment', 'payments', p_payment::text,
    jsonb_build_object('receipt_no', v_receipt, 'student', v_old.student_id, 'before', v_before, 'after', v_after,
                       'credit_dropped', v_dropped));

  return jsonb_build_object('payment_id', p_payment, 'receipt_no', v_receipt, 'old_receipt_no', v_old.receipt_no,
                            'renumbered', v_receipt <> v_old.receipt_no, 'credit_dropped', v_dropped,
                            'student_id', v_old.student_id);
end $$;

-- Delete a receipt made by mistake, with its cancellation entry if it was cancelled. The audit row keeps a full copy.
-- Given a cancellation entry, removes just that entry: the receipt it cancelled counts again.
create function public.delete_payment(p_payment uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_p     public.payments;
  v_orig  public.payments;
  v_rev   public.payments;
  v_prev  text;
  v_copy  jsonb;
begin
  perform public.assert_writer();
  if coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required to delete a receipt'; end if;
  select * into v_p from public.payments where id = p_payment for update;
  if not found then raise exception 'Payment not found'; end if;

  if v_p.reverses_payment_id is not null then
    select * into v_orig from public.payments where id = v_p.reverses_payment_id;
    delete from public.payments where id = p_payment;
    perform public.audit('undo_cancel_payment', 'payments', v_orig.id::text,
      jsonb_build_object('receipt_no', v_orig.receipt_no, 'cancellation', v_p.receipt_no, 'cancelled_with', v_p.remarks,
                         'amount', v_orig.amount, 'student', v_orig.student_id, 'reason', trim(p_reason)));
    return jsonb_build_object('action', 'undo_cancel', 'payment_id', v_orig.id, 'receipt_no', v_orig.receipt_no,
                              'student_id', v_orig.student_id);
  end if;

  select * into v_rev from public.payments where reverses_payment_id = p_payment;
  v_copy := jsonb_build_object(
    'receipt_no', v_p.receipt_no, 'student', v_p.student_id,
    'student_name', (select full_name from public.students where id = v_p.student_id),
    'admission_no', (select admission_no from public.students where id = v_p.student_id),
    'paid_on', v_p.paid_on, 'amount', v_p.amount, 'mode', v_p.mode, 'reference_no', v_p.reference_no,
    'remarks', v_p.remarks, 'source', v_p.source, 'created_at', v_p.created_at, 'created_by', v_p.created_by,
    'cancelled', v_rev.id is not null, 'cancellation', v_rev.receipt_no,
    'paid_for', (select coalesce(jsonb_agg(jsonb_build_object('session', s.name, 'installment', i.name, 'fee_head', fh.name,
                                                              'amount', a.amount, 'kind', a.kind)
                                           order by s.start_date nulls last, i.number, fh.priority), '[]'::jsonb)
                   from public.allocations a
                   left join public.academic_sessions s on s.id = a.session_id
                   left join public.installments i on i.id = a.installment_id
                   left join public.fee_heads fh on fh.id = a.fee_head_id
                  where a.payment_id = p_payment),
    'reason', trim(p_reason));

  v_prev := public.set_skip_realloc(true);
  delete from public.payments where reverses_payment_id = p_payment;
  delete from public.payments where id = p_payment;
  perform set_config('fees.skip_realloc', v_prev, true);
  perform public.reallocate_student(v_p.student_id);

  perform public.audit('delete_payment', 'payments', p_payment::text, v_copy);
  return jsonb_build_object('action', 'deleted', 'receipt_no', v_p.receipt_no, 'student_id', v_p.student_id);
end $$;

revoke execute on all functions in schema public from public;
