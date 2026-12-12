import type { Config } from "@netlify/functions";
import { and, desc, eq } from "drizzle-orm";
import { db } from "../../db/index.js";
import { favorites } from "../../db/schema.js";
import { clip, json, requireUser } from "../../lib/http.js";

const KEY = /^[a-z0-9:._\/-]{1,200}$/i;

// Œuvres favorites du visiteur connecté
export default async (req: Request) => {
  const auth = await requireUser(req);
  if (auth.error) return auth.error;
  const uid = auth.user.id;
  const list = () =>
    db
      .select({ key: favorites.artKey, title: favorites.artTitle, createdAt: favorites.createdAt })
      .from(favorites)
      .where(eq(favorites.userId, uid))
      .orderBy(desc(favorites.createdAt));

  if (req.method === "GET") return json({ favorites: await list() });

  if (req.method === "POST") {
    const b = await req.json().catch(() => null);
    const key = String(b?.key ?? "");
    if (!KEY.test(key)) return json({ error: "Œuvre inconnue" }, 400);
    const mine = await list();
    if (mine.length >= 300) return json({ error: "Trop de favoris" }, 400);
    await db
      .insert(favorites)
      .values({ userId: uid, artKey: key, artTitle: clip(b.title, 120) })
      .onConflictDoNothing();
    return json({ favorites: await list() }, 201);
  }

  if (req.method === "DELETE") {
    const key = new URL(req.url).searchParams.get("key") || "";
    await db.delete(favorites).where(and(eq(favorites.userId, uid), eq(favorites.artKey, key)));
    return json({ favorites: await list() });
  }

  return json({ error: "Méthode non autorisée" }, 405);
};

export const config: Config = { path: "/api/favorites" };
