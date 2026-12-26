import "server-only";
import { ApiError } from "@/server/http";

// The OpenAI Responses API over plain HTTPS (https://developers.openai.com/api/docs/guides/function-calling).
// `store: false`: OpenAI does not keep the conversation, so every request carries it in full.

export type OutputItem = { type: string; [key: string]: unknown };
export type FunctionCall = { type: "function_call"; call_id: string; name: string; arguments: string };
type ResponseBody = {
  status?: string;
  output?: OutputItem[];
  error?: { message?: string; type?: string; code?: string | null } | null;
};

export const aiReady = () => !!process.env.OPENAI_API_KEY?.trim();
const model = () => process.env.OPENAI_MODEL?.trim() || "gpt-6.2-sol";
const baseUrl = () => (process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1").replace(/\/+$/, "");

export function notReady() {
  return new ApiError(503, "Ask AI is not set up yet. An administrator has to add the OpenAI key (OPENAI_API_KEY) on the server.", "ai_not_ready");
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** One step of the conversation. Returns what the model produced; every problem becomes a sentence for the user. */
export async function respond(body: Record<string, unknown>, signal: AbortSignal): Promise<OutputItem[]> {
  if (!aiReady()) throw notReady();
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    let data: ResponseBody | null;
    try {
      res = await fetch(`${baseUrl()}/responses`, {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY!.trim()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: model(), store: false, reasoning: { effort: "low" }, max_output_tokens: 16_000, ...body }),
        signal,
      });
      data = (await res.json().catch(() => null)) as ResponseBody | null;
    } catch (e) {
      if (signal.aborted) throw new ApiError(504, "This took too long. Try again, or ask a smaller question.", "ai_timeout");
      console.error("Ask AI: OpenAI could not be reached", e);
      throw new ApiError(502, "The AI service could not be reached. Try again in a minute.", "ai_error");
    }

    if (res.ok && data?.output) {
      if (data.status === "incomplete") throw new ApiError(502, "The AI could not finish its answer. Try a smaller question.", "ai_error");
      return data.output;
    }

    const { type = "", code = "" } = data?.error ?? {};
    const noCredit = type === "insufficient_quota" || /quota|credit_balance|spend_limit|usage_limit/.test(code ?? "");
    if (attempt === 0 && !noCredit && (res.status === 429 || res.status >= 500)) {
      await wait(Math.min(Number(res.headers.get("retry-after")) || 1, 8) * 1000);
      continue;
    }
    console.error("Ask AI: OpenAI refused the request", res.status, type, code); // never the question or the data
    throw new ApiError(502, problem(res.status, noCredit), "ai_error");
  }
}

function problem(status: number, noCredit: boolean) {
  if (noCredit) return "The OpenAI account has no credit left or reached its spending limit. Add credit at platform.openai.com.";
  if (status === 401 || status === 403) return "OpenAI refused the key. Check OPENAI_API_KEY on the server.";
  if (status === 404) return `The OpenAI model "${model()}" is not available for this key. Set OPENAI_MODEL on the server to one that is.`;
  if (status === 429 || status >= 500) return "The AI service is busy. Try again in a minute.";
  return "The AI service refused the request. Try asking in another way.";
}
