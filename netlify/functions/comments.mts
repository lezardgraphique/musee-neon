import type { Config } from "@netlify/functions";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { comments } from "../../db/schema.js";
import { clip, clipText, json } from "../../lib/http.js";

const KEY = /^[a-z0-9:._\/-]{1,200}$/i;

// Avis des visiteurs : lecture des avis approuvés, dépôt d'un avis en attente de validation
export default async (req: Request) => {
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

  // Limite simple contre l'envoi en rafale
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(comments)
    .where(and(eq(comments.approved, false), gt(comments.createdAt, sql`now() - interval '1 minute'`)));
  if (n > 20) return json({ error: "Trop d'avis en ce moment, réessayez dans une minute" }, 429);

  await db.insert(comments).values({
    artKey: key,
    artTitle: clip(b.title, 120),
    name: clip(b.name, 60),
    rating,
    body: clipText(b.body, 800),
  });
  return json({ ok: true }, 201);
};

export const config: Config = { path: "/api/comments" };
