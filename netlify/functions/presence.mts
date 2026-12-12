import type { Config } from "@netlify/functions";
import { and, eq, gt, gte, lt, ne, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { visitors } from "../../db/schema.js";

const ID = /^[a-z0-9]{12,32}$/;
const num = (v: unknown, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : 0;
};
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "cache-control": "no-store" } });

// Présence en direct : chaque visiteur signale sa position toutes les 2 s
// et reçoit en retour les autres visiteurs présents dans la salle.
export default async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);

  let body: any;
  try {
    body = JSON.parse(await req.text());
  } catch {
    return json({ error: "Requête invalide" }, 400);
  }
  const id = String(body?.id ?? "");
  if (!ID.test(id)) return json({ error: "Identifiant invalide" }, 400);

  if (body.leave) {
    await db.update(visitors).set({ lastSeen: sql`now() - interval '1 hour'` }).where(eq(visitors.id, id));
    return new Response(null, { status: 204 });
  }

  const x = num(body.x, -50, 50);
  const z = num(body.z, -5000, 50);
  const yaw = num(body.yaw, -1e4, 1e4) % (Math.PI * 2);
  const art = Math.trunc(num(body.art, -1, 9999));

  await db
    .insert(visitors)
    .values({ id, x, z, yaw, art })
    .onConflictDoUpdate({ target: visitors.id, set: { x, z, yaw, art, lastSeen: sql`now()` } });

  const [others, counts] = await Promise.all([
    db
      .select({ id: visitors.id, x: visitors.x, z: visitors.z, yaw: visitors.yaw, art: visitors.art })
      .from(visitors)
      .where(and(gt(visitors.lastSeen, sql`now() - interval '12 seconds'`), ne(visitors.id, id)))
      .limit(60),
    db
      .select({ today: sql<number>`count(*)::int` })
      .from(visitors)
      .where(gte(visitors.firstSeen, sql`date_trunc('day', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris'`)),
  ]);

  // Ménage occasionnel des visites anciennes
  if (Math.random() < 0.02) {
    await db.delete(visitors).where(lt(visitors.lastSeen, sql`now() - interval '3 days'`));
  }

  return json({ others, today: counts[0]?.today ?? 0 });
};

export const config: Config = { path: "/api/presence" };
