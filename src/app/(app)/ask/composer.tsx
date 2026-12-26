"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, Brain, Square } from "lucide-react";
import { cn } from "@/lib/cn";
import { askQuestion, stopQuestion } from "./actions";

const MAX_LENGTH = 1000;

/** The input box: grows with the text, Enter sends, Shift+Enter starts a new line, and the button stops a running answer. */
export function Composer({
  chatId,
  state,
  placeholder,
  memories,
  onMemory,
}: {
  chatId: string | null;
  /** here: this chat is being answered; elsewhere: another one is */
  state: "idle" | "here" | "elsewhere";
  placeholder: string;
  memories: number;
  onMemory: () => void;
}) {
  const [text, setText] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const question = text.trim();
  const canSend = state === "idle" && question.length > 0;

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);

  function send() {
    if (!canSend) return;
    setText("");
    void askQuestion(chatId, question);
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest("button")) box.current?.focus();
      }}
      className="cursor-text rounded-[28px] bg-surface shadow-pop ring-1 ring-line-strong transition-shadow duration-200 focus-within:ring-2 focus-within:ring-accent/45"
    >
      <textarea
        ref={box}
        rows={1}
        autoFocus
        aria-label="Your question"
        maxLength={MAX_LENGTH}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        }}
        placeholder={placeholder}
        // 16px keeps an iPhone from zooming in
        className="block max-h-52 w-full resize-none overflow-y-auto bg-transparent px-5 pb-1 pt-4 text-[1rem] leading-relaxed text-ink placeholder:text-muted focus:outline-none"
      />
      <div className="flex items-center justify-between gap-2 px-3 pb-3 pt-1">
        <button
          type="button"
          onClick={onMemory}
          className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-footnote font-medium text-ink-2 transition-colors hover:bg-fill hover:text-ink"
        >
          <Brain className="size-4" aria-hidden /> Memory{memories > 0 && <span className="tabular text-muted">{memories}</span>}
        </button>
        <div className="flex items-center gap-3">
          {text.length > MAX_LENGTH - 100 && (
            <span className="tabular text-caption text-muted">
              {text.length} / {MAX_LENGTH}
            </span>
          )}
          {state === "here" ? (
            <button
              type="button"
              onClick={stopQuestion}
              aria-label="Stop"
              title="Stop"
              className="inline-flex size-9 items-center justify-center rounded-full bg-ink text-page transition-transform active:scale-95"
            >
              <Square className="size-3.5 fill-current" aria-hidden />
            </button>
          ) : (
            <button
              type="submit"
              aria-label="Send"
              title={state === "elsewhere" ? "Another chat is being answered" : "Send"}
              disabled={!canSend}
              className={cn(
                "inline-flex size-9 items-center justify-center rounded-full transition-all duration-150 active:scale-95",
                canSend ? "bg-ink text-page hover:opacity-85" : "bg-fill text-muted",
              )}
            >
              <ArrowUp className="size-[18px]" strokeWidth={2.4} aria-hidden />
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
