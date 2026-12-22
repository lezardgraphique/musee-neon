import type { Config, Context } from "@netlify/functions";
import { and, eq, gt, gte, lt, ne, sql } from "drizzle-orm";
import { getUser, refreshSession } from "@netlify/identity";
import { db } from "../../db/index.js";
import { guests, profiles, visitLog, visitors } from "../../db/schema.js";
import { ANON, isAdmin } from "../../lib/http.js";

const ID = /^[a-z0-9]{12,32}$/;
const num = (v: unknown, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : 0;
};
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "cache-control": "no-store" } });
// Robots (Lighthouse, moteurs de recherche, navigateurs sans écran) : jamais comptés comme visiteurs
const BOT = /bot|crawl|spider|slurp|lighthouse|headless|pagespeed|preview|monitor|curl|wget|python|node-fetch/i;
const deviceOf = (ua: string) => (/iPad|Tablet/i.test(ua) ? "tablette" : /Mobi|Android|iPhone/i.test(ua) ? "mobile" : "ordinateur");
const visitorKey = sql<string>`coalesce('account:' || ${visitors.userId}, 'session:' || ${visitors.id})`;

// Présence en direct : chaque visiteur signale sa position toutes les 2 s
// et reçoit en retour les autres visiteurs présents dans la salle.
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

  const ua = req.headers.get("user-agent") || "";
  const bot = BOT.test(ua);

  // Arrivée : signalée dès l'ouverture de la page, avant le chargement de la scène 3D,
  // pour que les visites courtes (départ pendant le chargement) figurent aussi au journal.
  if (body.hello) {
    if (bot) return new Response(null, { status: 204 });
    const u = await refreshSession().catch(() => null).then(() => getUser()).catch(() => null);
    if (u && isAdmin(u)) return new Response(null, { status: 204 });
    const nm = u ? String(u.name || String(u.email ?? "").split("@")[0]).slice(0, 60) : "";
    const geo = context.geo;
    await db
      .insert(visitLog)
      .values({
        sessionId: id,
        userId: u?.id ?? null,
        name: nm,
        device: deviceOf(ua),
        city: String(geo?.city ?? "").slice(0, 80),
        country: String(geo?.country?.name ?? "").slice(0, 80),
        rooms: "hall",
      })
      .onConflictDoNothing()
      .catch((e) => console.error("Journal des visites (arrivée)", e));
    return new Response(null, { status: 204 });
  }

  if (body.leave) {
    await db.update(visitors).set({ lastSeen: sql`now() - interval '1 hour'` }).where(eq(visitors.id, id));
    return new Response(null, { status: 204 });
  }

  const x = num(body.x, -50, 50);
  const z = num(body.z, -5000, 50);
  const yaw = num(body.yaw, -1e4, 1e4) % (Math.PI * 2);
  const art = Math.trunc(num(body.art, -1, 9999));
  // Espace visité : "" = hall d'accueil, sinon identifiant de salle
  const room = /^[a-z0-9-]{1,40}$/.test(String(body.room ?? "")) ? String(body.room) : "";
  // Compte connecté : jeton renouvelé puis vérifié seulement quand le navigateur le demande
  // (arrivée, connexion, déconnexion, nouveau portrait), pas toutes les 2 s.
  const who = !!body.who;
  const user = who ? await refreshSession().catch(() => null).then(() => getUser()).catch(() => null) : null;
  const userId = user?.id ?? null;
  // Visiteur sans compte : jeton aléatoire de son navigateur, pour retrouver le portrait qu'il a créé
  const anonRaw = String(body.anon ?? "").toLowerCase();
  const anon = who && !user && ANON.test(anonRaw) ? anonRaw : null;

  // Registre des comptes venus (consulté par l'artiste seule) : une visite de plus
  // si le compte n'était pas passé depuis 30 minutes. L'artiste elle-même n'y figure pas.
  if (user && !isAdmin(user)) {
    const name = String(user.name || String(user.email ?? "").split("@")[0]).slice(0, 60);
    const email = String(user.email ?? "").slice(0, 200);
    await db
      .insert(guests)
      .values({ userId: user.id, name, email })
      .onConflictDoUpdate({
        target: guests.userId,
        set: {
          name,
          email,
          visits: sql`${guests.visits} + case when ${guests.lastVisit} < now() - interval '30 minutes' then 1 else 0 end`,
          lastVisit: sql`now()`,
        },
      })
      .catch((e) => console.error("Registre des visiteurs", e));
  }
  // Visiteur sans compte déjà connu de l'artiste (portrait créé) : une visite de plus après 30 minutes d'absence
  if (anon) {
    await db
      .update(guests)
      .set({
        visits: sql`${guests.visits} + case when ${guests.lastVisit} < now() - interval '30 minutes' then 1 else 0 end`,
        lastVisit: sql`now()`,
      })
      .where(eq(guests.userId, `anon:${anon}`))
      .catch((e) => console.error("Registre des visiteurs", e));
  }

  // L'artiste connectée est exclue des présences et des visites comptabilisées :
  // la marque est posée à chaque requête authentifiée (arrivée, connexion) et conservée ensuite.
  const [current] = await db
    .insert(visitors)
    .values({ id, x, z, yaw, art, room, userId, anon, ...(who || bot ? { counted: !bot && !isAdmin(user) } : {}) })
    .onConflictDoUpdate({
      target: visitors.id,
      set: { x, z, yaw, art, room, lastSeen: sql`now()`, ...(who || bot ? { userId, anon, counted: !bot && !isAdmin(user) } : {}) },
    })
    .returning({ userId: visitors.userId, counted: visitors.counted });
  const currentKey = current.userId ? `account:${current.userId}` : `session:${id}`;

  // Journal des visites : une ligne par onglet, mise à jour au plus toutes les 30 s (ou à la connexion).
  // L'artiste connectée n'y figure pas.
  if (!current.counted) {
    await db.delete(visitLog).where(eq(visitLog.sessionId, id)).catch(() => {});
  } else {
    const device = deviceOf(ua);
    const name = user ? String(user.name || String(user.email ?? "").split("@")[0]).slice(0, 60) : "";
    // Parcours : chaque espace traversé et chaque œuvre regardée de près, ajoutés une fois (listes bornées)
    const place = room || "hall", artTag = art >= 0 ? String(art) : "";
    const inList = (col: any, v: string) => sql`position(${"," + v + ","} in ',' || ${col} || ',') > 0`;
    const addTo = (col: any, v: string, max: number) =>
      v ? sql`case when ${inList(col, v)} or length(${col}) > ${max} then ${col} else trim(both ',' from ${col} || ',' || ${v}) end` : sql`${col}`;
    await db
      .insert(visitLog)
      .values({
        sessionId: id,
        userId,
        name,
        device,
        city: String(context.geo?.city ?? "").slice(0, 80),
        country: String(context.geo?.country?.name ?? "").slice(0, 80),
        rooms: place,
        seen: artTag,
      })
      .onConflictDoUpdate({
        target: visitLog.sessionId,
        set: { lastSeen: sql`now()`, rooms: addTo(visitLog.rooms, place, 600), seen: addTo(visitLog.seen, artTag, 1500), ...(user ? { userId, name } : {}) },
        setWhere: who
          ? undefined
          : sql`${visitLog.lastSeen} < now() - interval '30 seconds' or not ${inList(visitLog.rooms, place)}${artTag ? sql` or not ${inList(visitLog.seen, artTag)}` : sql``}`,
      })
      .catch((e) => console.error("Journal des visites", e));
  }

  const [others, counts, rooms] = await Promise.all([
    db
      .selectDistinctOn([visitorKey], { id: visitors.id, x: visitors.x, z: visitors.z, yaw: visitors.yaw, art: visitors.art, avatar: profiles.avatarKey })
      .from(visitors)
      .leftJoin(profiles, eq(profiles.userId, sql`coalesce(${visitors.userId}, 'anon:' || ${visitors.anon})`))
      .where(and(gt(visitors.lastSeen, sql`now() - interval '12 seconds'`), ne(visitorKey, currentKey), eq(visitors.room, room), eq(visitors.counted, true)))
      .orderBy(visitorKey, visitors.id)
      .limit(60),
    db
      .select({ today: sql<number>`count(distinct ${visitorKey})::int` })
      .from(visitors)
      .where(
        and(
          gte(visitors.firstSeen, sql`date_trunc('day', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris'`),
          eq(visitors.counted, true),
        ),
      ),
    // Visiteurs présents dans chaque espace (affichés sur les portes du hall)
    db
      .select({ room: visitors.room, n: sql<number>`count(distinct ${visitorKey})::int` })
      .from(visitors)
      .where(and(gt(visitors.lastSeen, sql`now() - interval '12 seconds'`), eq(visitors.counted, true)))
      .groupBy(visitors.room),
  ]);

  // Ménage occasionnel des visites anciennes
  if (Math.random() < 0.02) {
    await db.delete(visitors).where(lt(visitors.lastSeen, sql`now() - interval '3 days'`));
    await db.update(visitLog).set({ city: "", country: "" }).where(lt(visitLog.startedAt, sql`now() - interval '30 days'`));
    await db.delete(visitLog).where(lt(visitLog.startedAt, sql`now() - interval '13 months'`));
  }

  return json({ others, today: counts[0]?.today ?? 0, rooms: Object.fromEntries(rooms.map((x) => [x.room, x.n])), counted: current.counted });
};

export const config: Config = { path: "/api/presence" };
