import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { comments } from "../../db/schema.js";
import { clip, clipText, json, purgeLimites, sameSite } from "../../lib/http.js";

const KEY = /^[a-z0-9:._\/-]{1,200}$/i;
// Sans compte, au plus 20 avis par jour depuis une même connexion (tous restent à valider par l'artiste)
const PER_DAY = 20;
const today = () => new Date().toLocaleDateString("fr-CA", { timeZone: "Europe/Paris" });

// Avis des visiteurs : lecture des avis approuvés, dépôt d'un avis (sans compte) en attente de validation
export default async (req: Request, context: Context) => {
  const url = new URL(req.url);
  if (req.method === "GET") {
    const key = url.searchParams.get("key") || "";
    if (!KEY.test(key)) return json({ error: "Œuvre inconnue" }, 400);
    const rows = await db
      .select({ id: comments.id, name: comments.name, rating: comments.rating, body: comments.body, createdAt: comments.createdAt })
      .from(comments)
      .where(and(eq(comments.artKey, key), eq(comments.approved, true)))
      .orderBy(desc(comments.createdAt))
      .limit(50);
    return json({ comments: rows });
  }

  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);
  // Dépôt d'un avis : plus besoin de compte ; la demande doit venir du site (protection CSRF)
  if (!sameSite(req)) return json({ error: "Origine refusée" }, 403);
  purgeLimites().catch(() => {});

  let b: any;
  try {
    b = await req.json();
  } catch {
    return json({ error: "Requête invalide" }, 400);
  }
  if (b?.website) return json({ ok: true }, 201); // piège à robots
  const key = String(b?.key ?? "");
  const rating = Math.trunc(Number(b?.rating));
  if (!KEY.test(key)) return json({ error: "Œuvre inconnue" }, 400);
  if (!(rating >= 1 && rating <= 5)) return json({ error: "Choisissez une note de 1 à 5 étoiles" }, 400);

  // Anti-spam par connexion (IP) : compteur du jour dans le store « limites », effacé après 48 h
  const ip = String(context.ip || "inconnu").replace(/[^0-9a-f:.]/gi, "");
  const lim = getStore({ name: "limites", consistency: "strong" }), k = `avis-${today()}-${ip}`;
  const n = Number((await lim.get(k).catch(() => null)) ?? 0);
  if (n >= PER_DAY) return json({ error: "Vous avez envoyé beaucoup d'avis aujourd'hui, réessayez demain." }, 429);
  // Garde-fou global contre une rafale d'avis en attente
  const [{ pend }] = await db
    .select({ pend: sql<number>`count(*)::int` })
    .from(comments)
    .where(and(eq(comments.approved, false), gt(comments.createdAt, sql`now() - interval '1 minute'`)));
  if (pend > 30) return json({ error: "Trop d'avis en ce moment, réessayez dans une minute." }, 429);
  await lim.set(k, String(n + 1));

  await db.insert(comments).values({
    artKey: key,
    artTitle: clip(b.title, 120),
    name: clip(b.name, 60) || "Visiteur",
    rating,
    body: clipText(b.body, 800),
  });
  return json({ ok: true }, 201);
};

export const config: Config = { path: "/api/comments" };
