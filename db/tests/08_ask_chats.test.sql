-- Saved Ask AI chats and memory are private to each person.  Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'fees_api_test') then create role fees_api_test nologin; end if;
end $$;
select public.grant_app_access('fees_api_test');
select plan(13);

insert into public.app_users (id, email, password_hash)
values ('88888888-8888-8888-8888-888888888811', 'pgtap-a8@school.test', 'x'),
       ('88888888-8888-8888-8888-888888888812', 'pgtap-b8@school.test', 'x')
on conflict (id) do nothing;
update public.profiles set role = 'admin' where id::text like '88888888-%';

select set_config('app.user_id', '88888888-8888-8888-8888-888888888811', true);
set local role fees_api_test;
insert into public.ask_chats (id, title) values ('88888888-0000-0000-0000-000000000001', 'Mine');
insert into public.ask_messages (chat_id, question, answer, context) values ('88888888-0000-0000-0000-000000000001', 'q', '{}', 'c');
insert into public.ask_memories (note) values ('Show lakhs');
select is((select user_id from public.ask_chats where title = 'Mine'), '88888888-8888-8888-8888-888888888811'::uuid, 'a chat belongs to who started it');
select is((select count(*)::int from public.ask_messages where question = 'q'), 1, 'the owner reads the messages');

-- another admin
select set_config('app.user_id', '88888888-8888-8888-8888-888888888812', true);
select is((select count(*)::int from public.ask_chats where title = 'Mine'), 0, 'nobody else reads a chat');
select is((select count(*)::int from public.ask_messages where question = 'q'), 0, 'nor its messages');
select is((select count(*)::int from public.ask_memories where note = 'Show lakhs'), 0, 'nor the memory');
select throws_ok($$insert into public.ask_messages (chat_id, question, answer, context) values ('88888888-0000-0000-0000-000000000001', 'x', '{}', 'c')$$, '42501', null, 'nor writes into it');
select throws_ok($$insert into public.ask_chats (user_id, title) values ('88888888-8888-8888-8888-888888888811', 'x')$$, '42501', null, 'nor starts one for another person');
delete from public.ask_chats where title = 'Mine';
reset role;
select is((select count(*)::int from public.ask_chats where title = 'Mine'), 1, 'nor deletes it');

-- the AI
set local role fees_ai_reader;
select throws_ok('select * from public.ask_chats', '42501', null, 'the AI does not read chats');
select throws_ok('select * from public.ask_memories', '42501', null, 'the AI does not read the memory table');
select throws_ok($$insert into public.ask_memories (note) values ('x')$$, '42501', null, 'the AI does not write memory');
reset role;

delete from public.ask_chats where title = 'Mine';
select is((select count(*)::int from public.ask_messages where question = 'q'), 0, 'messages go with their chat');
delete from public.app_users where id = '88888888-8888-8888-8888-888888888811';
select is((select count(*)::int from public.ask_memories where note = 'Show lakhs'), 0, 'everything goes with the login');

select * from finish();
rollback;
