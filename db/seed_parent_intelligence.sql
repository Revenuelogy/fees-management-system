-- =============================================================================
-- Demo data for Parent Intelligence (loaded after db/seed.sql by `npm run db:seed` / `db:reset`).
-- Profiles for most families, their family members, two PTMs with attendance, a satisfaction survey and a
-- year of observations from calls, teachers and the office. Values lean on each family's real payment
-- history and the fees app's own judgement (economic status, attitude), so the scores tell a coherent
-- story. Deterministic: hashtext() of the family id stands in for chance.
-- =============================================================================

do $$
declare
  v_today   date := public.fees_today();
  v_admin   uuid := '11111111-1111-1111-1111-111111111111';
  v_acct    uuid := '22222222-2222-2222-2222-222222222222';
  v_princ   uuid := '33333333-3333-3333-3333-333333333333';
  v_caller  uuid := 'aaaaaaaa-4444-4444-4444-444444444444';
  v_ptm1    uuid;
  v_ptm2    uuid;
  v_event   uuid;
begin
  if not exists (select 1 from public.parents) then return; end if;
  -- the fee and scoring functions check the role: run as the admin
  perform set_config('app.user_id', v_admin::text, true);

  -- a class teacher who logs PTMs and observations (password admin12345)
  insert into public.app_users (id, email, password_hash)
  select 'bbbbbbbb-5555-5555-5555-555555555555', 'anita@school.test',
         'scrypt$16384$8$1$r1wYA357eU3Hvu03+PwNhw==$mf5rDXRi60HMbMzRAoa/40vfkyTTETb3E44HsmmHsmNMr9V8ojHqbJGGC+TbnXlqi9xwpEpfLHXrAUw34Findw=='
   where not exists (select 1 from public.app_users where lower(email) = 'anita@school.test');
  update public.profiles set full_name = 'Anita Rao', role = 'teacher' where id = 'bbbbbbbb-5555-5555-5555-555555555555';

  -- a working table: each family's dice and its payment picture
  create temp table _f on commit drop as
  select p.id, p.name, p.economic_status as econ, p.attitude, p.occupation,
         abs(hashtext(p.id::text)) % 100 as r1,
         abs(hashtext(p.id::text || 'b')) % 100 as r2,
         abs(hashtext(p.id::text || 'c')) % 100 as r3,
         abs(hashtext(p.id::text || 'd')) % 100 as r4,
         coalesce(b.paid_pct, 0) as paid_pct,
         coalesce(b.total_overdue, 0) as due,
         (select min(st.id::text)::uuid from public.students st where st.parent_id = p.id) as child
    from public.parents p
    left join public.parent_balances(public.running_session()) b on b.parent_id = p.id;

  -- profiles for ~80% of families -------------------------------------------------------------------
  insert into pi.profiles (parent_id, family_type, decision_maker, fee_payer, primary_contact, distance_km, transport_mode,
                           home_languages, occupation_type, income_band, income_seasonal, income_peak_months,
                           father_education, mother_education, capacity_tier, capacity_basis, fee_support,
                           preferred_channel, preferred_language, best_time, career_goal, expected_level, wants_coaching,
                           higher_ed_plan, pta_member, has_smartphone, uses_app, pays_online, whatsapp_ok,
                           consent_status, consent_on, updated_by)
  select f.id,
         (array['nuclear','nuclear','joint','joint','nuclear','single_parent'])[1 + f.r1 % 6],
         (array['father','father','both','mother','both','grandparent'])[1 + f.r2 % 6],
         (array['father','father','father','mother','both'])[1 + f.r3 % 5],
         (array['father','mother','mother','father'])[1 + f.r4 % 4],
         round((1 + f.r1 % 14 + f.r2 / 100.0)::numeric, 1),
         (array['school_bus','van','own_vehicle','own_vehicle','walk'])[1 + f.r2 % 5],
         case when f.r3 % 3 = 0 then array['Hindi','Marwari'] when f.r3 % 3 = 1 then array['Hindi'] else array['Hindi','English'] end,
         case when f.occupation ilike '%farm%' or f.occupation ilike '%agri%' or f.occupation ilike '%kisan%' then 'agriculture'
              when f.occupation ilike '%govt%' or f.occupation ilike '%government%' or f.occupation ilike '%teacher%' then 'salaried_govt'
              when f.occupation ilike '%shop%' or f.occupation ilike '%business%' or f.occupation ilike '%trader%' then 'business'
              when f.occupation ilike '%doctor%' or f.occupation ilike '%engineer%' or f.occupation ilike '%lawyer%' or f.occupation ilike '%ca%' then 'professional'
              when f.occupation ilike '%driver%' or f.occupation ilike '%labour%' then 'daily_wage'
              when f.occupation is not null then 'salaried_private'
              else (array['salaried_private','business','agriculture','self_employed','salaried_govt'])[1 + f.r1 % 5] end,
         case when f.r4 < 15 then 'undisclosed'
              else case coalesce(f.econ, 'middle') when 'high' then 'gt_20l' when 'upper_middle' then '10_20l'
                                                   when 'middle' then '5_10l' when 'lower_middle' then '2_5l' else 'lt_2l' end end,
         f.r1 % 4 = 0,
         case when f.r1 % 4 = 0 then array[10, 11, 4]::smallint[] else '{}'::smallint[] end,
         (array['secondary','higher_secondary','graduate','graduate','postgraduate','professional'])[1 + f.r2 % 6],
         (array['primary','secondary','higher_secondary','graduate','graduate','postgraduate'])[1 + f.r3 % 6],
         case coalesce(f.econ, 'middle')
           when 'high' then 1 when 'upper_middle' then 2
           when 'middle' then case when f.paid_pct >= 80 then 2 else 3 end
           when 'lower_middle' then case when f.paid_pct >= 70 then 3 else 4 end
           else case when f.paid_pct >= 60 then 4 else 5 end end,
         (array['staff_judgement','self_reported','staff_judgement','observed'])[1 + f.r4 % 4],
         case when f.r1 % 11 = 0 then 'concession' when f.r1 % 17 = 0 then 'rte' when f.r2 % 13 = 0 then 'sibling_discount' else 'none' end,
         (array['whatsapp','whatsapp','call','call','in_person','app'])[1 + f.r2 % 6],
         (array['Hindi','Hindi','English','Marwari'])[1 + f.r3 % 4],
         (array['evening','evening','morning','late_evening','afternoon','weekend'])[1 + f.r1 % 6],
         (array['engineering','medical','govt_job','business','defence','undecided','medical','engineering','arts','abroad'])[1 + f.r3 % 10],
         (array['top','above_average','above_average','pass','no_pressure'])[1 + f.r4 % 5],
         f.r2 % 3 <> 0,
         (array['india_top','india_local','india_local','abroad','undecided'])[1 + f.r1 % 5],
         f.r4 % 19 = 0,
         f.r1 % 10 <> 0,
         f.r2 % 3 = 0,
         f.r3 % 2 = 0,
         f.r1 % 10 <> 0,
         case when f.r4 < 55 then 'given' when f.r4 < 60 then 'refused' else 'not_asked' end,
         case when f.r4 < 60 then v_today - (f.r1 % 120) end,
         v_acct
    from _f f
   where f.r1 < 80;

  -- family members: the father and mother named on the children's records -------------------------------
  insert into pi.guardians (parent_id, relation, name, phone, occupation_type, education, is_decision_maker, is_fee_payer, is_primary_contact)
  select f.id, 'father', coalesce(st.father_name, f.name), p.phone, pr.occupation_type, pr.father_education,
         pr.decision_maker in ('father', 'both'), pr.fee_payer in ('father', 'both'), pr.primary_contact = 'father'
    from _f f
    join public.parents p on p.id = f.id
    join pi.profiles pr on pr.parent_id = f.id
    join lateral (select father_name from public.students where parent_id = f.id and father_name is not null limit 1) st on true;
  insert into pi.guardians (parent_id, relation, name, phone, occupation_type, education, is_decision_maker, is_fee_payer, is_primary_contact)
  select f.id, 'mother', st.mother_name, p.alt_phone, case when f.r2 % 3 = 0 then 'salaried_private' else 'homemaker' end,
         pr.mother_education, pr.decision_maker in ('mother', 'both'), pr.fee_payer in ('mother', 'both'), pr.primary_contact = 'mother'
    from _f f
    join public.parents p on p.id = f.id
    join pi.profiles pr on pr.parent_id = f.id
    join lateral (select mother_name from public.students where parent_id = f.id and mother_name is not null limit 1) st on true;

  -- two PTMs and an annual day; who came leans on how the family pays and its attitude ----------------------
  insert into pi.events (kind, name, held_on, created_by) values ('ptm', 'PTM — Term 1', least(v_today - 20, date '2026-07-25'), v_princ)
  returning id into v_ptm1;
  insert into pi.events (kind, name, held_on, created_by) values ('ptm', 'PTM — Half-yearly results', least(v_today - 5, date '2026-10-18'), v_princ)
  returning id into v_ptm2;
  insert into pi.events (kind, name, held_on, created_by) values ('event', 'Annual Day', least(v_today - 2, date '2026-11-22'), v_princ)
  returning id into v_event;

  insert into pi.observations (parent_id, code, observed_on, source, basis, event_id, created_by)
  select f.id,
         case when f.r2 < 35 + f.paid_pct / 2 + case f.attitude when 'cooperative' then 15 when 'difficult' then -20 else 0 end
              then 'ptm_attended' else 'ptm_missed' end,
         e.held_on, 'ptm', 'observed', e.id, 'bbbbbbbb-5555-5555-5555-555555555555'
    from _f f cross join pi.events e
   where e.id = v_ptm1 and f.child is not null;
  insert into pi.observations (parent_id, code, observed_on, source, basis, event_id, created_by)
  select f.id,
         case when f.r3 < 30 + f.paid_pct / 2 + case f.attitude when 'cooperative' then 15 when 'difficult' then -20 else 0 end
              then 'ptm_attended' else 'ptm_missed' end,
         e.held_on, 'ptm', 'observed', e.id, 'bbbbbbbb-5555-5555-5555-555555555555'
    from _f f cross join pi.events e
   where e.id = v_ptm2 and f.child is not null;
  insert into pi.observations (parent_id, code, observed_on, source, basis, event_id, created_by)
  select f.id, case when f.r4 < 55 then 'event_participated' else 'event_skipped' end,
         e.held_on, 'event', 'observed', e.id, v_princ
    from _f f cross join pi.events e
   where e.id = v_event and f.child is not null and f.r1 % 3 <> 0;

  -- observations: every rule picks families by their dice and payment picture ----------------------------
  insert into pi.observations (parent_id, student_id, code, observed_on, source, basis, value, note, created_by)
  select x.id, x.child, x.code, greatest(v_today - x.ago, date '2025-04-05'), x.source, x.basis, x.value, x.note, x.by
    from (
      -- concerns (one or two per family)
      select f.id, f.child, (array['concern_english','concern_maths','concern_academics','concern_discipline','concern_transport',
                                   'concern_safety','concern_screen_time','concern_career','concern_teachers','concern_fee_value',
                                   'concern_peers','concern_english'])[1 + f.r3 % 12] as code,
             20 + f.r1 * 3 as ago, 'call' as source, 'reported' as basis, null::numeric as value, null::text as note, v_caller as by
        from _f f where f.r3 < 85
      union all
      select f.id, f.child, (array['concern_maths','concern_english','concern_career','concern_health','concern_academics'])[1 + f.r4 % 5],
             10 + f.r2 * 2, 'ptm', 'reported', null, null, 'bbbbbbbb-5555-5555-5555-555555555555'
        from _f f where f.r4 < 45
      -- tone on calls, following the fees app's attitude
      union all
      select f.id, null, case f.attitude when 'cooperative' then 'tone_cooperative' when 'neutral' then 'tone_neutral'
                                         when 'demanding' then 'tone_defensive' else 'tone_aggressive' end,
             5 + f.r2, 'call', 'observed', null, null, v_caller
        from _f f where f.attitude is not null
      -- involvement from teachers
      union all
      select f.id, f.child, case when f.paid_pct >= 70 and f.r1 < 70 then 'diary_signed' when f.r1 < 30 then 'homework_followup' else 'diary_unsigned' end,
             15 + f.r3, 'teacher', 'observed', null, null, 'bbbbbbbb-5555-5555-5555-555555555555'
        from _f f where f.child is not null and f.r2 % 2 = 0
      union all
      select f.id, f.child, 'asked_about_progress', 30 + f.r4, 'office', 'observed', null, null, v_acct
        from _f f where f.r4 % 4 = 0
      union all
      select f.id, f.child, 'ignored_remark', 40 + f.r1, 'teacher', 'observed', null, 'No reply to two diary notes', 'bbbbbbbb-5555-5555-5555-555555555555'
        from _f f where f.paid_pct < 40 and f.r2 < 40
      -- aspirations
      union all
      select f.id, f.child, (array['talked_about_future','high_expectations','supports_child_interest','asked_about_coaching','pressure_on_marks'])[1 + f.r1 % 5],
             50 + f.r2, 'ptm', 'reported', null, null, v_princ
        from _f f where f.r1 % 3 = 0
      -- relationship
      union all
      select f.id, null, 'praise', 60 + f.r3, 'office', 'observed', null, 'Happy with the new science lab', v_princ
        from _f f where f.attitude = 'cooperative' and f.r3 < 40
      union all
      select f.id, f.child, 'complaint', 25 + f.r1, 'call', 'reported', null,
             (array['Bus arrives late','Too much homework','Child was bullied','Fee receipt not received','Class teacher changed mid-year'])[1 + f.r2 % 5],
             v_caller
        from _f f where (f.attitude in ('demanding', 'difficult') and f.r1 < 60) or f.r1 % 23 = 0
      union all
      select f.id, null, 'complaint_resolved', 10 + f.r2 % 20, 'office', 'observed', null, null, v_princ
        from _f f where f.attitude = 'demanding' and f.r1 < 30
      union all
      select f.id, null, 'compared_other_school', 30 + f.r4, 'call', 'reported', null, 'Mentioned a new CBSE school nearby', v_caller
        from _f f where f.attitude = 'difficult' and f.r4 < 50
      union all
      select f.id, f.child, 'tc_enquiry', 12 + f.r3 % 30, 'office', 'observed', null, 'Asked what is needed for a TC', v_acct
        from _f f where f.attitude = 'difficult' and f.paid_pct < 50 and f.r3 < 50
      union all
      select f.id, null, 'referred_family', 90 + f.r1, 'office', 'observed', null, 'Neighbour admitted in LKG', v_princ
        from _f f where f.attitude = 'cooperative' and f.r1 % 7 = 0
      union all
      select f.id, null, 'survey_satisfaction', 35, 'survey', 'reported',
             greatest(0, least(10, case f.attitude when 'cooperative' then 8 when 'neutral' then 7 when 'demanding' then 5 when 'difficult' then 3 else 6 end
                                   + (f.r4 % 3) - 1)), null, v_princ
        from _f f where f.r2 < 65
      -- responsibility
      union all
      select f.id, f.child, case when f.r3 < 55 then 'documents_on_time' else 'documents_late' end, 70 + f.r4, 'office', 'observed', null, null, v_acct
        from _f f where f.r1 % 2 = 1
      union all
      select f.id, f.child, case when f.paid_pct >= 50 then 'books_uniform_ready' else 'books_uniform_missing' end, 20 + f.r1,
             'teacher', 'observed', null, null, 'bbbbbbbb-5555-5555-5555-555555555555'
        from _f f where f.r3 % 3 = 0
      union all
      select f.id, f.child, 'late_pickup', 8 + f.r2 % 40, 'teacher', 'observed', null, null, 'bbbbbbbb-5555-5555-5555-555555555555'
        from _f f where f.r2 % 9 = 0
      -- child signals
      union all
      select f.id, f.child, case when f.r4 < 70 then 'child_attendance_good' else 'child_attendance_poor' end, 15, 'teacher', 'observed', null, null,
             'bbbbbbbb-5555-5555-5555-555555555555'
        from _f f where f.child is not null and f.r1 % 2 = 0
      union all
      select f.id, f.child, (array['child_marks_improving','child_achievement','child_marks_falling','child_behaviour_issue'])[1 + f.r2 % 4],
             40 + f.r3, 'teacher', 'observed', null, null, 'bbbbbbbb-5555-5555-5555-555555555555'
        from _f f where f.child is not null and f.r3 % 3 = 1
      -- money signals heard on calls
      union all
      select f.id, null, 'asked_installment_plan', 20 + f.r1, 'call', 'reported', null, null, v_caller
        from _f f where f.paid_pct < 60 and f.econ in ('low', 'lower_middle') and f.r1 < 70
      union all
      select f.id, null, 'paid_without_reminder', 100 + f.r2, 'office', 'observed', null, null, v_acct
        from _f f where f.paid_pct >= 95 and f.r2 < 60
      union all
      select f.id, null, 'seasonal_cash', 150, 'call', 'reported', null, 'Pays after the kharif crop is sold', v_caller
        from _f f where f.r1 % 4 = 0 and f.r1 < 80
      union all
      select f.id, null, 'disputed_fee_amount', 45 + f.r4, 'office', 'reported', null, 'Transport charged for months not used', v_acct
        from _f f where f.attitude = 'demanding' and f.r4 < 40
      -- stability (sensitive: only admin and principal see these)
      union all
      select f.id, null, (array['job_loss','crop_business_loss','illness_in_family','family_hardship'])[1 + f.r2 % 4],
             30 + f.r3, 'call', 'reported', null, null, v_caller
        from _f f where f.paid_pct < 45 and f.econ in ('low', 'lower_middle') and f.r3 < 55
      union all
      select f.id, null, 'relocation_planned', 20, 'office', 'reported', null, 'Father transferred to Jaipur next year', v_princ
        from _f f where f.r4 % 37 = 0
      -- home learning (sensitive)
      union all
      select f.id, f.child, case when f.r1 < 50 then 'study_help_at_home' else 'no_study_help' end, 60, 'ptm', 'reported', null, null,
             'bbbbbbbb-5555-5555-5555-555555555555'
        from _f f where f.r4 % 3 = 0
      -- influence & digital
      union all
      select f.id, null, 'pta_active', 120, 'office', 'observed', null, null, v_princ
        from _f f join pi.profiles pr on pr.parent_id = f.id where pr.pta_member
      union all
      select f.id, null, 'positive_word_of_mouth', 80 + f.r3, 'office', 'reported', null, null, v_princ
        from _f f where f.attitude = 'cooperative' and f.r3 % 5 = 0
      union all
      select f.id, null, 'negative_word_of_mouth', 25 + f.r2 % 30, 'office', 'reported', null, null, v_princ
        from _f f where f.attitude = 'difficult' and f.r2 < 30
      union all
      select f.id, null, case when f.r2 % 2 = 0 then 'reads_whatsapp' else 'ignores_messages' end, 10 + f.r4 % 30, 'office', 'observed', null, null, v_acct
        from _f f where f.r4 % 2 = 0
    ) x;

  -- one score snapshot a month ago and one today, so trends have two points
  insert into pi.score_snapshots (parent_id, taken_on, scores)
  select f.parent_id, v_today - 30,
         jsonb_build_object('payment_reliability', greatest(0, f.payment_reliability - (abs(hashtext(f.parent_id::text)) % 15) + 5),
                            'engagement', f.engagement, 'satisfaction', f.satisfaction,
                            'retention_risk', f.retention_risk, 'capacity', f.capacity, 'behaviour', f.behaviour, 'quadrant', f.quadrant)
    from pi.family_scores() f where f.children > 0;
  perform pi.take_snapshot();
  perform set_config('app.user_id', '', true);
end $$;
