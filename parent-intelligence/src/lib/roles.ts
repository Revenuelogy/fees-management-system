// Who may do what in Parent Intelligence. The API enforces it and the database re-checks every rule
// (pi.can_read / can_observe / can_edit / sees_sensitive in db/migrations/*_parent_intelligence.sql).
import type { AppRole } from "@/lib/types";

/** Reads family profiles and scores: everybody who calls or manages families. */
export function canRead(role: AppRole | null | undefined): role is AppRole {
  return !!role && ["admin", "accountant", "principal", "caller"].includes(role);
}

/** Records observations, PTMs and events (teachers too). */
export function canObserve(role: AppRole | null | undefined): role is AppRole {
  return !!role && ["admin", "accountant", "principal", "caller", "teacher"].includes(role);
}

/** Edits profiles and family members; sees school-wide parent analytics. */
export function canEdit(role: AppRole | null | undefined) {
  return !!role && ["admin", "accountant", "principal"].includes(role);
}

/** Sees the sensitive domains: home learning, stability and life events, child health. */
export function seesSensitive(role: AppRole | null | undefined) {
  return role === "admin" || role === "principal";
}

export const ROLE_LABELS: Record<AppRole, string> = {
  admin: "Admin",
  accountant: "Accountant",
  principal: "Principal",
  caller: "Caller",
  teacher: "Class teacher",
};

/** Where each role lands after signing in. */
export function homeFor(role: AppRole | null | undefined) {
  if (canEdit(role)) return "/";
  if (canRead(role)) return "/families";
  return "/record";
}
