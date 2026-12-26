"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CalendarRange, HandCoins, History, PanelRight, School, SquarePen, UsersRound, WandSparkles } from "lucide-react";
import { useApi } from "@/lib/api/hooks";
import { cn } from "@/lib/cn";
import type { AskOverview } from "@/lib/types";
import { useApp } from "@/components/layout/app-shell";
import { Card } from "@/components/ui/card";
import { Drawer } from "@/components/ui/drawer";
import { Empty } from "@/components/ui/empty";
import { FormError } from "@/components/ui/form";
import { InfoTip } from "@/components/ui/info-tip";
import { ErrorCard, Pending } from "@/components/ui/page-state";
import { Button, LinkButton } from "@/components/ui/button";
import { askQuestion, chatUrl, dismissError, OVERVIEW, usePendingQuestion, type ChatData } from "./actions";
import { ChatList } from "./chat-list";
import { Composer } from "./composer";
import { MemoryDrawer } from "./memory-drawer";
import { AiMark, Exchange, Question, Reply, Thinking } from "./messages";

const EXAMPLES = [
  { icon: School, title: "Fees by class", question: "Class-wise total fees, received and total fees due" },
  { icon: HandCoins, title: "Biggest dues", question: "Top 20 students by total fees due, with father's name and phone" },
  { icon: CalendarRange, title: "Month by month", question: "Month-wise collection this year by payment mode" },
  { icon: UsersRound, title: "Brothers and sisters", question: "Families with two or more children and what they owe together" },
];

const SIDEBAR_KEY = "fms_ask_chats";
/** From this width on (xl) the chats have room beside the conversation; below it they open over the page. */
const WIDE = "(min-width: 80rem)";

/** A chat with the school's data. It only reads school data; it saves the person's own chats and memory. */
export function AskView() {
  const chatId = useSearchParams().get("chat");
  const overview = useApi<AskOverview>(OVERVIEW, { refreshInterval: 0 });
  const [panel, setPanel] = useState<"chats" | "memory" | null>(null);
  const [sidebar, setSidebar] = useState(() => typeof localStorage === "undefined" || localStorage.getItem(SIDEBAR_KEY) !== "hidden");
  if (!overview.data) return <Pending queries={[overview]} />;
  const { ready, chats, memories } = overview.data;

  if (!ready) {
    return (
      <Card>
        <Empty title="Ask AI is not set up yet" icon={WandSparkles}>
          An administrator has to add the school&apos;s OpenAI key on the server (OPENAI_API_KEY) and restart the app.
        </Empty>
      </Card>
    );
  }

  function toggleChats() {
    if (!window.matchMedia(WIDE).matches) return setPanel("chats");
    localStorage.setItem(SIDEBAR_KEY, sidebar ? "hidden" : "shown");
    setSidebar(!sidebar);
  }

  return (
    // exactly the window below the top bar (the padding of the page is undone): only the conversation scrolls
    <div className="-mx-4 -mb-16 -mt-6 flex h-[calc(100dvh-57px)] overflow-hidden sm:-mx-6 sm:-mt-8 lg:-mx-8 print:m-0 print:block print:h-auto print:overflow-visible">
      <Chat
        chatId={chatId}
        title={chats.find((c) => c.id === chatId)?.title}
        memories={memories.length}
        sidebar={sidebar}
        onChats={toggleChats}
        onMemory={() => setPanel("memory")}
      />
      <aside
        inert={!sidebar}
        className={cn(
          "no-print hidden shrink-0 overflow-hidden border-line bg-surface transition-[width] duration-200 xl:block",
          sidebar ? "w-[280px] border-l" : "w-0",
        )}
      >
        <div className="h-full w-[280px] overflow-y-auto px-3 py-4">
          <ChatList chats={chats} currentId={chatId} />
        </div>
      </aside>
      <Drawer open={panel === "chats"} onClose={() => setPanel(null)} title="Your chats">
        <ChatList chats={chats} currentId={chatId} onOpen={() => setPanel(null)} />
      </Drawer>
      <MemoryDrawer open={panel === "memory"} onClose={() => setPanel(null)} memories={memories} />
    </div>
  );
}

function Chat({
  chatId,
  title,
  memories,
  sidebar,
  onChats,
  onMemory,
}: {
  chatId: string | null;
  title?: string;
  memories: number;
  sidebar: boolean;
  onChats: () => void;
  onMemory: () => void;
}) {
  // a saved chat only changes through this page: no refresh in the background
  const chat = useApi<ChatData>(chatId ? chatUrl(chatId) : null, { refreshInterval: 0, revalidateOnFocus: false });
  const pending = usePendingQuestion();
  const mine = pending?.chatId === chatId ? pending : null;
  const messages = chat.data?.messages ?? [];
  const state = !pending || pending.error ? "idle" : mine ? "here" : "elsewhere";
  const empty = !chatId && !mine;

  // on opening a chat, on asking, and when the answer comes: show the latest exchange from its question on; when it is
  // short, the earlier ones stay visible above it
  const latest = useRef<HTMLDivElement>(null);
  const latestKey = mine ? `asking ${mine.question}` : messages.at(-1)?.id;
  useEffect(() => {
    if (latestKey) latest.current?.scrollIntoView({ block: "start", behavior: latestKey.startsWith("asking") ? "smooth" : "auto" });
  }, [latestKey]);

  return (
    <section className="flex min-w-0 flex-1 flex-col">
      <header className="no-print flex h-13 shrink-0 items-center justify-between gap-3 px-4 sm:px-6">
        <h1 className="flex min-w-0 items-center gap-1.5 text-subhead font-semibold text-ink">
          <span className="truncate">{title ?? "Ask AI"}</span>
          <InfoTip align="start">
            The AI writes a database query for your question and the table shows its real result. It can only read school data. Your chats and memory are saved for you alone. Your
            questions and figures by class, month or status go to OpenAI; names and phone numbers in the tables do not, but a name you type does.
          </InfoTip>
        </h1>
        <div className="-mr-2 flex shrink-0 items-center gap-1">
          {!empty && (
            <LinkButton href="/ask" variant="ghost" className={cn("px-3", sidebar && "xl:hidden")}>
              <SquarePen className="size-4" aria-hidden /> New chat
            </LinkButton>
          )}
          <Button variant="ghost" onClick={onChats} className="px-3" title={sidebar ? "Show or hide your chats" : "Show your chats"}>
            <PanelRight className="size-4" aria-hidden /> Chats
          </Button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain print:overflow-visible">
        {empty ? (
          <Start disabled={state !== "idle"} />
        ) : (
          <div className="mx-auto w-full max-w-4xl space-y-10 px-4 pb-6 pt-3 sm:px-6">
            {chatId && !chat.data ? (
              chat.error ? (
                chat.error.status === 404 ? (
                  <Empty title="This chat does not exist" icon={History}>
                    It may have been deleted. <Link href="/ask" className="font-medium text-accent">Start a new chat</Link>
                  </Empty>
                ) : (
                  <ErrorCard message={chat.error.message} onRetry={() => chat.mutate()} />
                )
              ) : (
                <div className="animate-pulse space-y-6" aria-busy="true" aria-label="Loading">
                  <div className="ml-auto h-11 w-2/3 rounded-[22px] bg-fill" />
                  <div className="h-40 rounded-[22px] bg-fill-2" />
                </div>
              )
            ) : (
              messages.map((m, i) => {
                const last = i === messages.length - 1 && !mine;
                return (
                  <div key={m.id} ref={last ? latest : undefined} className="scroll-mt-3">
                    <Exchange message={m} onAgain={last && state === "idle" ? () => void askQuestion(chatId, m.question) : undefined} />
                  </div>
                );
              })
            )}
            {mine && (
              <div ref={latest} className="scroll-mt-3">
                <Question>{mine.question}</Question>
                <Reply>
                  {mine.error ? (
                    <div className="space-y-3">
                      <FormError message={mine.error} />
                      <div className="flex gap-2">
                        <Button size="sm" onClick={() => void askQuestion(chatId, mine.question)}>
                          Try again
                        </Button>
                        <Button size="sm" variant="ghost" onClick={dismissError}>
                          Dismiss
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Thinking />
                  )}
                </Reply>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="no-print shrink-0 px-4 pb-3 pt-2 sm:px-6">
        <div className="mx-auto max-w-4xl">
          <Composer
            chatId={chatId}
            state={state}
            memories={memories}
            onMemory={onMemory}
            placeholder={empty ? "Ask about fees, students or families" : "Ask a follow-up question"}
          />
          <p className="mt-2 text-center text-caption text-muted">Tables come from your database. The AI can misread a question, so check important figures.</p>
        </div>
      </div>
    </section>
  );
}

function Start({ disabled }: { disabled: boolean }) {
  const { viewer } = useApp();
  const name = viewer.full_name?.trim().split(/\s+/)[0];
  return (
    <div className="mx-auto flex min-h-full w-full max-w-4xl flex-col justify-center px-4 py-6 sm:px-6">
      <div className="mb-8 flex flex-col items-center gap-4 text-center">
        <AiMark large />
        <p className="text-title1 font-semibold text-ink sm:text-large">
          {greeting()}
          {name ? `, ${name}` : ""}
        </p>
        <p className="text-body text-ink-2">Ask a question, then keep asking about the answer.</p>
      </div>
      <div className="grid gap-2.5 sm:grid-cols-2">
        {EXAMPLES.map((e) => (
          <button
            key={e.title}
            type="button"
            disabled={disabled}
            onClick={() => void askQuestion(null, e.question)}
            className="flex items-start gap-3 rounded-2xl bg-surface px-4 py-3 text-left shadow-card transition-shadow hover:shadow-pop disabled:opacity-50"
          >
            <e.icon className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
            <span className="min-w-0">
              <span className="block text-subhead font-medium text-ink">{e.title}</span>
              <span className="block text-footnote text-ink-2">{e.question}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function greeting() {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(new Date()));
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}
