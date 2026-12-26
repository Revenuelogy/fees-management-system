"use client";

import { useState } from "react";
import { ArrowUp, ChevronRight, Loader2, WandSparkles } from "lucide-react";
import { useApi } from "@/lib/api/hooks";
import type { AskAnswer, AskFormat } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable, type Column, type ColumnType } from "@/components/ui/data-table";
import { Empty } from "@/components/ui/empty";
import { FormError, Textarea } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { Pending } from "@/components/ui/page-state";
import { askQuestion, clearConversation, isWaiting, useConversation, type Exchange } from "./conversation";

const EXAMPLES = [
  "Class-wise total fees, received and total fees due",
  "Top 20 students by total fees due, with father's name and phone",
  "Month-wise collection this year by payment mode",
  "Students who have paid nothing this year",
  "Which families broke their promise to pay?",
  "Families with two or more children and what they owe together",
];

const MAX_LENGTH = 500;

/** A question in plain words, answered from the school's data as a table with a short analysis. It only reads. */
export function AskView() {
  const status = useApi<{ ready: boolean }>("/api/ask");
  const conversation = useConversation();
  if (!status.data) return <Pending queries={[status]} />;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Ask AI"
        description="Ask about fees, receipts, students, families or calls. The answer comes as a table."
        info="The AI writes a database query for your question and the table shows its real result. It can only read: it cannot add, change or delete anything. Your question, and figures by class, month or status, go to OpenAI; the names and phone numbers in the tables do not, but a name you type in a question does."
        actions={
          conversation.length > 0 && (
            <Button onClick={clearConversation} disabled={conversation.some(isWaiting)}>
              Clear answers
            </Button>
          )
        }
      />
      {status.data.ready ? (
        <>
          <QuestionBox waiting={conversation.some(isWaiting)} showExamples={conversation.length === 0} />
          {[...conversation].reverse().map((e) => (
            <ExchangeCard key={e.id} exchange={e} />
          ))}
        </>
      ) : (
        <Card>
          <Empty title="Ask AI is not set up yet" icon={WandSparkles}>
            An administrator has to add the school&apos;s OpenAI key on the server (OPENAI_API_KEY) and restart the app.
          </Empty>
        </Card>
      )}
    </div>
  );
}

function QuestionBox({ waiting, showExamples }: { waiting: boolean; showExamples: boolean }) {
  const [text, setText] = useState("");
  const question = text.trim();

  function send() {
    if (!question || waiting) return;
    setText("");
    void askQuestion(question);
  }

  return (
    <Card className="no-print">
      <form
        className="relative"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <Textarea
          aria-label="Your question"
          rows={2}
          maxLength={MAX_LENGTH}
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          placeholder={showExamples ? "How much is due from each class?" : "Ask the next question, or follow up: “and only for class 5?”"}
          className="resize-none pr-14"
        />
        <Button type="submit" variant="primary" aria-label="Ask" disabled={!question || waiting} className="absolute bottom-2.5 right-2.5 size-9 px-0">
          <ArrowUp className="size-4" strokeWidth={2.4} />
        </Button>
      </form>
      {showExamples && (
        <div className="mt-4 flex flex-wrap gap-2">
          {EXAMPLES.map((q) => (
            <Button key={q} size="sm" className="h-auto min-h-8 whitespace-normal py-1.5 text-left" onClick={() => void askQuestion(q)}>
              {q}
            </Button>
          ))}
        </div>
      )}
    </Card>
  );
}

function ExchangeCard({ exchange: e }: { exchange: Exchange }) {
  return (
    <Card>
      <p className="text-footnote text-muted">{e.question}</p>
      <div className="mt-2" aria-live="polite">
        {e.answer ? (
          <Answer answer={e.answer} question={e.question} />
        ) : e.error ? (
          <FormError message={e.error} />
        ) : (
          <p className="flex items-center gap-2 text-subhead text-ink-2">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Looking at the data. This can take up to a minute.
          </p>
        )}
      </div>
    </Card>
  );
}

function Answer({ answer, question }: { answer: AskAnswer; question: string }) {
  const { table } = answer;
  return (
    <div>
      <h2 className="text-title3 font-semibold text-ink">{answer.title}</h2>
      <p className="mt-1.5 max-w-3xl text-body text-ink">{answer.summary}</p>
      {answer.points.length > 0 && (
        <ul className="mt-2 max-w-3xl list-disc space-y-1 pl-5 text-subhead text-ink-2">
          {answer.points.map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ul>
      )}
      {table && (
        <div className="mt-5">
          {table.truncated && (
            <p className="mb-3 text-footnote font-medium text-serious-ink">
              Only the first {table.rows.length.toLocaleString("en-IN")} rows are shown. Ask for a class, a month or a top list to see less.
            </p>
          )}
          <DataTable {...tableProps(table)} wrapLabels dense pageSize={25} exportName="ask-ai" exportMeta={[answer.title, `Question: ${question}`]} empty="No rows match this question" />
        </div>
      )}
      {answer.sql && (
        <details className="no-print group mt-4 text-footnote text-ink-2">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded transition-colors hover:text-ink [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" aria-hidden /> How this was found
          </summary>
          <pre className="mt-2 overflow-x-auto whitespace-pre-wrap rounded-xl bg-fill-2 p-3.5 text-caption text-ink-2">{answer.sql}</pre>
        </details>
      )}
    </div>
  );
}

const TYPES: Record<AskFormat, ColumnType> = { money: "money", number: "number", percent: "pct", date: "date", month: "month", text: "text" };

/** Names and receipt numbers link to their page when the answer carries the id. */
const LINKS: { id: string; name: string; href: string }[] = [
  { id: "student_id", name: "student_name", href: "/students/{student_id}" },
  { id: "family_id", name: "parent_name", href: "/parents/{family_id}" },
  { id: "receipt_id", name: "receipt_no", href: "/payments/{receipt_id}" },
];

function tableProps({ columns, rows }: NonNullable<AskAnswer["table"]>) {
  const cols = columns.map((c): Column => {
    const link = LINKS.find((l) => l.name === c.key && rows.every((r) => r[l.id]));
    return { key: c.key, label: c.label, type: TYPES[c.format], total: c.total, href: link?.href };
  });
  return {
    columns: cols,
    rows,
    searchKeys: rows.length > 10 ? columns.filter((c) => c.format === "text").map((c) => c.key) : undefined,
    // the totals row says "Total" in the first column, so that one must not be a figure
    totals: rows.length > 1 && columns.some((c) => c.total) && !columns[0].total,
  };
}
