import "server-only";
import type { z } from "zod";
import type { Viewer } from "@/server/auth/session";
import { read, write } from "@/server/data";
import { notFound } from "@/server/http";
import type { EventBody, FamiliesQuery, GuardianBody, ObservationBody, ProfileBody } from "@/server/schemas";
import type { Catalog, EventRow, FamilyScores, FoundFamily, Overview, Parent360, SchoolClass } from "@/lib/types";

// Every figure comes from the pi.* SQL functions (db/migrations/*_parent_intelligence.sql). This module only
// calls them, filters and sorts lists, and passes the viewer so the database applies its role rules.

export function bootstrap(viewer: Viewer) {
  return read(viewer, "pi.bootstrap", [], (db) => db.rpc<{ school_name: string; classes: SchoolClass[] }>("pi.bootstrap"));
}

export function overview(viewer: Viewer) {
  return read(viewer, "pi.school_overview", [], (db) => db.rpc<Overview>("pi.school_overview"));
}

export function catalog(viewer: Viewer) {
  return read(viewer, "pi.catalog", [], async (db) => {
    const domains = await db.query<Catalog["domains"][number]>("select key, label, sort_order, sensitive from pi.domains order by sort_order");
    const codes = await db.query<Catalog["codes"][number]>(
      `select k.code, k.domain, k.label, k.polarity, k.sensitive, k.needs_value, k.teacher_ok, k.retention, k.sort_order
         from pi.observation_codes k join pi.domains d on d.key = k.domain
        order by d.sort_order, k.sort_order`,
    );
    return { domains, codes } satisfies Catalog;
  });
}

const SORTS: Record<string, string> = {
  risk: "retention_risk desc nulls last, total_due desc",
  due: "total_due desc, name",
  reliability: "payment_reliability asc nulls last, total_due desc",
  engagement: "engagement asc nulls last, name",
  completeness: "completeness asc, total_due desc",
  name: "name",
};

/** Families with their scores, filtered and sorted in SQL. Only families with a child on the rolls. */
export function families(viewer: Viewer, f: z.output<typeof FamiliesQuery>) {
  return read(viewer, "pi.families", [f], (db) =>
    db.rpcRows<FamilyScores>("pi.family_scores", {}, (p) => {
      const where = ["children > 0"];
      if (f.q) {
        const q = `%${f.q.toLowerCase()}%`;
        const digits = f.q.replace(/\D/g, "");
        where.push(
          `(lower(name) like ${p(q)} or lower(children_list::text) like ${p(q)}` +
            (digits.length >= 3 ? ` or phone like ${p(`%${digits}%`)})` : ")"),
        );
      }
      if (f.behaviour) where.push(`behaviour = ${p(f.behaviour)}`);
      if (f.quadrant === "none") where.push("quadrant is null");
      else if (f.quadrant) where.push(`quadrant = ${p(f.quadrant)}`);
      if (f.class) where.push(`${p(f.class)} = any(class_names)`);
      if (f.risk === "high") where.push("retention_risk >= 40");
      if (f.flag) where.push(`${p(f.flag)} = any(risk_flags)`);
      return `where ${where.join(" and ")} order by ${SORTS[f.sort ?? "risk"]} limit 1000`;
    }),
  );
}

export async function family(viewer: Viewer, id: string) {
  const data = await read(viewer, "pi.parent_360", [id], (db) => db.rpc<Parent360 | null>("pi.parent_360", { p_parent: id }));
  if (!data) throw notFound("That family does not exist.");
  return data;
}

export function findFamilies(viewer: Viewer, f: { q?: string; class?: string; id?: string }) {
  return read(viewer, "pi.find_families", [f], (db) =>
    db.rpcRows<FoundFamily>("pi.find_families", {
      p_query: f.q ?? null,
      p_class: f.class ?? null,
      p_parent: f.id ?? null,
      p_limit: f.class ? 200 : 30,
    }),
  );
}

export function events(viewer: Viewer) {
  return read(viewer, "pi.event_list", [], (db) => db.rpcRows<EventRow>("pi.event_list"));
}

// ---------------------------------------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------------------------------------

export function saveProfile(viewer: Viewer, id: string, body: z.output<typeof ProfileBody>) {
  return write(viewer, async (db) => {
    await db.rpc("pi.save_profile", { p_parent: id, p_data: body });
    return { message: "Profile saved." };
  });
}

export function saveGuardian(viewer: Viewer, parentId: string, body: z.output<typeof GuardianBody>, id?: string) {
  return write(viewer, async (db) => {
    const gid = await db.rpc<string>("pi.save_guardian", { p_parent: parentId, p_data: body, p_id: id });
    return { id: gid, message: id ? "Family member updated." : "Family member added." };
  });
}

export function deleteGuardian(viewer: Viewer, id: string) {
  return write(viewer, async (db) => {
    await db.rpc("pi.delete_guardian", { p_id: id });
    return { message: "Family member removed." };
  });
}

export function addObservation(viewer: Viewer, parentId: string, b: z.output<typeof ObservationBody>) {
  return write(viewer, async (db) => {
    const id = await db.rpc<string>("pi.add_observation", {
      p_parent: parentId,
      p_code: b.code,
      p_observed_on: b.observed_on,
      p_source: b.source,
      p_basis: b.basis,
      p_value: b.value ?? undefined,
      p_note: b.note ?? undefined,
      p_student: b.student_id ?? undefined,
    });
    return { id, message: "Recorded." };
  });
}

export function deleteObservation(viewer: Viewer, id: string) {
  return write(viewer, async (db) => {
    await db.rpc("pi.delete_observation", { p_id: id });
    return { message: "Removed." };
  });
}

export function recordEvent(viewer: Viewer, b: z.output<typeof EventBody>) {
  return write(viewer, async (db) => {
    const id = await db.rpc<string>("pi.record_event", {
      p_kind: b.kind,
      p_name: b.name,
      p_held_on: b.held_on,
      p_class: b.class_id ?? undefined,
      p_attended: b.attended,
      p_missed: b.missed,
    });
    return { id, message: `Saved: ${b.attended.length} came, ${b.missed.length} did not.` };
  });
}

export function takeSnapshot(viewer: Viewer) {
  return write(viewer, async (db) => {
    const n = await db.rpc<number>("pi.take_snapshot");
    return { message: `Saved today's scores for ${n} families.` };
  });
}
