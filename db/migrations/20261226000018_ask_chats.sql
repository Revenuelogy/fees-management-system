-- =============================================================================
-- Ask AI: saved chats and memory
--
--   ask_chats      a person's conversations with Ask AI
--   ask_messages   each question with its answer as it was shown (text, table and query), so an old chat reads the
--                  same later on. "context" is the part sent to the AI again with a follow-up: it has no personal
--                  values from the database (names and phone numbers stand as [hidden]).
--   ask_memories   short notes a person asked Ask AI to remember; they go to the AI with every question
--
-- All three are private to the person: nobody else reads them, admins included. The app writes them; the AI cannot
-- (fees_ai_reader has no right on any table of schema public).
-- =============================================================================

create table public.ask_chats (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default public.current_user_id() references public.app_users (id) on delete cascade,
  title       text not null check (length(title) between 1 and 120),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index ask_chats_user_idx on public.ask_chats (user_id, updated_at desc);

create table public.ask_messages (
  id          uuid primary key default gen_random_uuid(),
  chat_id     uuid not null references public.ask_chats (id) on delete cascade,
  question    text not null,
  answer      jsonb not null,
  context     text not null,
  created_at  timestamptz not null default now()
);
create index ask_messages_chat_idx on public.ask_messages (chat_id, created_at);

create table public.ask_memories (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default public.current_user_id() references public.app_users (id) on delete cascade,
  note        text not null check (length(note) between 1 and 300),
  created_at  timestamptz not null default now()
);
create index ask_memories_user_idx on public.ask_memories (user_id, created_at);

alter table public.ask_chats    enable row level security;
alter table public.ask_messages enable row level security;
alter table public.ask_memories enable row level security;
create policy own_all on public.ask_chats for all to public
  using (user_id = (select public.current_user_id())) with check (user_id = (select public.current_user_id()));
create policy own_all on public.ask_memories for all to public
  using (user_id = (select public.current_user_id())) with check (user_id = (select public.current_user_id()));
create policy own_all on public.ask_messages for all to public
  using (exists (select 1 from public.ask_chats c where c.id = chat_id and c.user_id = (select public.current_user_id())))
  with check (exists (select 1 from public.ask_chats c where c.id = chat_id and c.user_id = (select public.current_user_id())));
