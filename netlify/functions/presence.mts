import type { Config, Context } from "@netlify/functions";
import { and, eq, gt, gte, lt, ne, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { getUser } from "@netlify/identity";
import { db } from "../../db/index.js";
import { profiles, visitors } from "../../db/schema.js";

const ID = /^[a-z0-9]{12,32}$/;
const num = (v: unknown, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : 0;
};
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "cache-control": "no-store" } });

// Présence en direct : chaque visiteur signale sa position toutes les 2 s
// et reçoit en retour les autres visiteurs présents dans la salle.
const deviceOf = (ua: string) =>
  /iPad|Tablet/i.test(ua) ? "Tablette" : /Mobi|Android|iPhone/i.test(ua) ? "Mobile" : ua ? "Ordinateur" : "";

export default async (req: Request, context: Context) => {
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
    await db.update(visitors).set({ lastSeen: sql`now() - interval '13 seconds'` }).where(eq(visitors.id, id));
    return new Response(null, { status: 204 });
  }

  const x = num(body.x, -50, 50);
  const z = num(body.z, -5000, 50);
  const yaw = num(body.yaw, -1e4, 1e4) % (Math.PI * 2);
  const art = Math.trunc(num(body.art, -1, 9999));
  // Compte connecté : vérifié seulement quand le navigateur le demande (arrivée, connexion,
  // déconnexion, nouveau portrait) pour ne pas interroger Identity toutes les 2 s.
  const who = !!body.who;
  const user = who ? await getUser().catch(() => null) : null;
  const userId = user?.id ?? null;

  // Compte connecté : son profil garde son apparence (tirée une seule fois) et la date de ses visites
  if (user) {
    await db
      .insert(profiles)
      .values({
        userId: user.id,
        lookSeed: randomBytes(10).toString("hex"),
        name: String(user.name ?? "").slice(0, 80),
        email: String(user.email ?? "").slice(0, 200),
        firstVisit: sql`now()`,
        lastVisit: sql`now()`,
      })
      .onConflictDoUpdate({
        target: profiles.userId,
        set: {
          lookSeed: sql`coalesce(${profiles.lookSeed}, excluded.look_seed)`,
          name: sql`excluded.name`,
          email: sql`excluded.email`,
          firstVisit: sql`coalesce(${profiles.firstVisit}, now())`,
          lastVisit: sql`now()`,
        },
      });
  }

  const geo = context.geo;
  await db
    .insert(visitors)
    .values({
      id, x, z, yaw, art, userId, accountId: userId,
      city: String(geo?.city ?? "").slice(0, 80),
      country: String(geo?.country?.name ?? "").slice(0, 80),
      device: deviceOf(req.headers.get("user-agent") ?? ""),
    })
    .onConflictDoUpdate({
      target: visitors.id,
      set: {
        x, z, yaw, art, lastSeen: sql`now()`,
        ...(who ? { userId, accountId: sql`coalesce(${userId}::text, ${visitors.accountId})` } : {}),
      },
    });

  const [others, counts] = await Promise.all([
    db
      .select({ id: visitors.id, x: visitors.x, z: visitors.z, yaw: visitors.yaw, art: visitors.art, avatar: profiles.avatarKey, look: profiles.lookSeed })
      .from(visitors)
      .leftJoin(profiles, eq(profiles.userId, visitors.userId))
      .where(and(gt(visitors.lastSeen, sql`now() - interval '12 seconds'`), ne(visitors.id, id)))
      .limit(60),
    db
      .select({ today: sql<number>`count(*)::int` })
      .from(visitors)
      .where(gte(visitors.firstSeen, sql`date_trunc('day', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris'`)),
  ]);

  // Ménage occasionnel : le journal des visites garde 30 jours
  if (Math.random() < 0.02) {
    await db.delete(visitors).where(lt(visitors.lastSeen, sql`now() - interval '30 days'`));
  }

  return json({ others, today: counts[0]?.today ?? 0 });
};

export const config: Config = { path: "/api/presence" };
