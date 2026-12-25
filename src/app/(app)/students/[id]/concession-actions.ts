// Form handlers for the concessions on the student's profile (API: /api/students/[id]/concessions/...).

import { api, submit } from "@/lib/api/client";
import type { ActionState } from "@/lib/action-state";
import { parseRupees } from "@/lib/format";
import { isUuid, text } from "../helpers";

const withMessage = (r: { message: string }): ActionState => ({ ok: true, message: r.message });

export async function addConcession(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const studentId = text(formData, "student_id");
  // "<session id>|<fee type id>", without a fee type for all of them
  const [sessionId, feeHeadId] = (text(formData, "fee") ?? "").split("|");
  const amount = parseRupees(text(formData, "amount"));
  if (!isUuid(studentId)) return { error: "Unknown student." };
  if (!isUuid(sessionId)) return { error: "Choose which fee the concession is for." };
  if (amount === null || amount <= 0) return { error: "Enter the concession (₹)." };
  return submit(
    () =>
      api.post<{ message: string }>(`/api/students/${studentId}/concessions/add`, {
        session_id: sessionId,
        fee_head_id: feeHeadId || null,
        amount,
        reason: text(formData, "reason"),
      }),
    withMessage,
  );
}

export function removeConcession(studentId: string, concessionId: string): Promise<ActionState> {
  return submit(() => api.delete<{ message: string }>(`/api/students/${studentId}/concessions/${concessionId}`), withMessage);
}
