"use client";

import { useState } from "react";
import { Brain, Check, ChevronDown, Copy, RotateCcw, Sparkles } from "lucide-react";
import { cn } from "@/lib/cn";
import type { AskAnswer, AskFormat, AskMessage } from "@/lib/types";
import { Card } from "@/components/ui/card";
import { DataTable, type Column, type ColumnType } from "@/components/ui/data-table";

/** One question and its answer, as in a chat. */
export function Exchange({ message, onAgain }: { message: AskMessage; onAgain?: () => void }) {
  return (
    <>
      <Question>{message.question}</Question>
      <Reply>
        <Answer answer={message.answer} question={message.question} onAgain={onAgain} />
      </Reply>
    </>
  );
}

export function Question({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-[22px] rounded-br-lg bg-fill px-4 py-2.5 text-[1rem] leading-relaxed text-ink sm:max-w-[75%]">
        {children}
      </p>
    </div>
  );
}

export function Reply({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-6 flex gap-4">
      <AiMark className="mt-0.5 hidden sm:inline-flex" />
      <div className="min-w-0 flex-1" aria-live="polite">
        {children}
      </div>
    </div>
  );
}

export function AiMark({ className, large = false }: { className?: string; large?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center bg-gradient-to-br from-[#2c8cff] via-[#5856d6] to-[#8e4ec6] text-white",
        large ? "size-12 rounded-[16px] shadow-[0_8px_24px_-6px_rgba(88,86,214,0.55)]" : "size-7 rounded-[9px]",
        className,
      )}
    >
      <Sparkles className={large ? "size-6" : "size-4"} strokeWidth={2.1} />
    </span>
  );
}

export function Thinking() {
  return (
    <p className="flex h-7 items-center gap-2.5 text-[1rem] text-ink-2">
      <span className="flex gap-1" aria-hidden>
        {[0, 150, 300].map((delay) => (
          <span key={delay} className="size-1.5 animate-pulse rounded-full bg-accent" style={{ animationDelay: `${delay}ms` }} />
        ))}
      </span>
      Looking through the school&rsquo;s data
    </p>
  );
}

function Answer({ answer, question, onAgain }: { answer: AskAnswer; question: string; onAgain?: () => void }) {
  const { table } = answer;
  const [showSql, setShowSql] = useState(false);
  return (
    <div className="animate-rise">
      <p className="max-w-3xl whitespace-pre-wrap text-[1rem] leading-relaxed text-ink">{answer.summary}</p>
      {answer.points.length > 0 && (
        <ul className="mt-3 max-w-3xl list-disc space-y-1.5 pl-5 text-[1rem] leading-relaxed text-ink marker:text-muted">
          {answer.points.map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ul>
      )}
      {table && (
        <Card title={answer.title} className="mt-5">
          {table.truncated && (
            <p className="mb-3 text-footnote font-medium text-serious-ink">
              Only the first {table.rows.length.toLocaleString("en-IN")} rows are shown. Ask for a class, a month or a top list to see less.
            </p>
          )}
          <DataTable {...tableProps(table)} wrapLabels dense pageSize={25} exportName="ask-ai" exportMeta={[answer.title, `Question: ${question}`]} empty="No rows match this question" />
        </Card>
      )}
      <div className="no-print -ml-2 mt-2 flex flex-wrap items-center gap-0.5 text-footnote text-ink-2">
        <CopyButton text={[answer.summary, ...answer.points.map((p) => `• ${p}`)].join("\n")} />
        {onAgain && (
          <ActionButton onClick={onAgain}>
            <RotateCcw className="size-3.5" aria-hidden /> Ask again
          </ActionButton>
        )}
        {answer.sql && (
          <ActionButton onClick={() => setShowSql(!showSql)} aria-expanded={showSql}>
            How this was found <ChevronDown className={cn("size-3.5 transition-transform", showSql && "rotate-180")} aria-hidden />
          </ActionButton>
        )}
        {!!answer.remembered?.length && (
          <span className="inline-flex h-8 items-center gap-1.5 px-2.5 text-muted" title={answer.remembered.join("\n")}>
            <Brain className="size-3.5" aria-hidden /> Memory updated
          </span>
        )}
      </div>
      {showSql && <pre className="mt-1 overflow-x-auto whitespace-pre-wrap rounded-2xl bg-fill-2 p-4 text-caption text-ink-2">{answer.sql}</pre>}
    </div>
  );
}

function ActionButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...props} className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 transition-colors hover:bg-fill hover:text-ink" />;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <ActionButton
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <Check className="size-3.5 text-good-ink" aria-hidden /> : <Copy className="size-3.5" aria-hidden />} {copied ? "Copied" : "Copy"}
    </ActionButton>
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
  return {
    columns: columns.map((c): Column => {
      const link = LINKS.find((l) => l.name === c.key && rows.every((r) => r[l.id]));
      return { key: c.key, label: c.label, type: TYPES[c.format], total: c.total, href: link?.href };
    }),
    rows,
    searchKeys: rows.length > 10 ? columns.filter((c) => c.format === "text").map((c) => c.key) : undefined,
    // the totals row says "Total" in the first column, so that one must not be a figure
    totals: rows.length > 1 && columns.some((c) => c.total) && !columns[0].total,
  };
}
