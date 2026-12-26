import "server-only";
import type { Viewer } from "@/server/auth/session";
import type { AskAnswer, AskChat, AskMemory, AskMessage } from "@/lib/types";
import { withUser, type Db } from "@/server/db";
import { ApiError, notFound } from "@/server/http";

// Saved chats and memory of Ask AI. Private to each person: every query filters by the viewer (row level security does
// the same when the app connects as a least-privilege role). Not cached: nobody else shares these reads.

const MAX_CHATS = 200;
export const MAX_MEMORIES = 40;
const NO_CHAT = "This chat does not exist (or was deleted).";

const MEMORIES = "select id, note from public.ask_memories where user_id = $1 order by created_at, id";

export function overview(viewer: Viewer): Promise<{ chats: AskChat[]; memories: AskMemory[] }> {
  return withUser(viewer.id, async (db) => ({
    chats: await db.query<AskChat>(
      `select id, title, updated_at from public.ask_chats where user_id = $1 order by updated_at desc limit ${MAX_CHATS}`,
      [viewer.id],
    ),
    memories: await db.query<AskMemory>(MEMORIES, [viewer.id]),
  }));
}

export function chat(viewer: Viewer, id: string): Promise<{ chat: AskChat; messages: AskMessage[] }> {
  return withUser(viewer.id, async (db) => {
    const found = await db.one<AskChat>("select id, title, updated_at from public.ask_chats where id = $1 and user_id = $2", [id, viewer.id]);
    if (!found) throw notFound(NO_CHAT);
    const messages = await db.query<AskMessage>(
      "select id, question, answer, created_at from public.ask_messages where chat_id = $1 order by created_at, id",
      [id],
    );
    return { chat: found, messages };
  });
}

/** What the AI needs of the past: the last exchanges of this chat, oldest first, and the person's memory. */
export function past(viewer: Viewer, chatId: string | null, exchanges: number) {
  return withUser(viewer.id, async (db) => {
    if (chatId) await own(db, viewer, chatId);
    const history = chatId
      ? await db.query<{ question: string; context: string }>(
          "select question, context from public.ask_messages where chat_id = $1 order by created_at desc, id desc limit $2",
          [chatId, exchanges],
        )
      : [];
    return { history: history.reverse(), memories: await db.query<AskMemory>(MEMORIES, [viewer.id]) };
  });
}

async function own(db: Db, viewer: Viewer, chatId: string) {
  if (!(await db.one("select 1 from public.ask_chats where id = $1 and user_id = $2", [chatId, viewer.id]))) throw notFound(NO_CHAT);
}

/** Save an exchange, in a new chat when there is none yet, with anything the AI was asked to remember. */
export function save(viewer: Viewer, chatId: string | null, question: string, answer: AskAnswer, context: string) {
  return withUser(viewer.id, async (db) => {
    const kept = chatId
      ? await db.one<AskChat>("update public.ask_chats set updated_at = now() where id = $1 and user_id = $2 returning id, title, updated_at", [chatId, viewer.id])
      : await db.one<AskChat>("insert into public.ask_chats (user_id, title) values ($1, $2) returning id, title, updated_at", [
          viewer.id,
          (answer.title.trim() || question).slice(0, 80),
        ]);
    if (!kept) throw notFound(NO_CHAT); // deleted while the AI was answering
    const message = await db.one<AskMessage>(
      "insert into public.ask_messages (chat_id, question, answer, context) values ($1, $2, $3::jsonb, $4) returning id, question, answer, created_at",
      [kept.id, question, JSON.stringify(answer), context],
    );
    for (const note of answer.remembered ?? []) await addMemory(db, viewer, note);
    return { chat: kept, message: message! };
  });
}

async function addMemory(db: Db, viewer: Viewer, note: string) {
  if ((await db.count("select 1 from public.ask_memories where user_id = $1", [viewer.id])) >= MAX_MEMORIES) {
    throw new ApiError(409, `The memory is full (${MAX_MEMORIES} notes). Delete one first.`);
  }
  await db.query("insert into public.ask_memories (user_id, note) values ($1, $2)", [viewer.id, note]);
}

export async function remember(viewer: Viewer, note: string) {
  await withUser(viewer.id, (db) => addMemory(db, viewer, note));
}

export async function forget(viewer: Viewer, id: string) {
  await withUser(viewer.id, (db) => db.query("delete from public.ask_memories where id = $1 and user_id = $2", [id, viewer.id]));
}

export async function rename(viewer: Viewer, id: string, title: string) {
  await withUser(viewer.id, async (db) => {
    await own(db, viewer, id);
    await db.query("update public.ask_chats set title = $3 where id = $1 and user_id = $2", [id, viewer.id, title]);
  });
}

export async function remove(viewer: Viewer, id: string) {
  await withUser(viewer.id, (db) => db.query("delete from public.ask_chats where id = $1 and user_id = $2", [id, viewer.id]));
}
