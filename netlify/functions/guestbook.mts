import type { Config } from "@netlify/functions";
import { getUser } from "@netlify/identity";
import { and, eq, gt, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { guestbook } from "../../db/schema.js";
import { EMAIL, clip, clipText, json } from "../../lib/http.js";
import { rememberContact } from "../../lib/contacts.js";

// Livre d'or : les visiteurs laissent un mot à l'artiste. Les messages ne sont lus que dans l'espace artiste.
export default async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);
  const origin = req.headers.get("origin");
  if (!origin || origin !== new URL(req.url).origin) return json({ error: "Origine refusée" }, 403);

  let b: any;
  try {
    b = await req.json();
  } catch {
    return json({ error: "Requête invalide" }, 400);
  }
  if (b?.website) return json({ ok: true }, 201); // piège à robots

  const user = await getUser().catch(() => null);
  const body = clipText(b?.body, 2000);
  if (body.length < 2) return json({ error: "Écrivez quelques mots dans le livre d'or." }, 400);
  const name = user ? clip(user.name || String(user.email ?? "").split("@")[0], 60) : clip(b?.name, 60);
  if (!name) return json({ error: "Indiquez votre prénom ou pseudo." }, 400);
  // E-mail facultatif, laissé volontairement par un visiteur sans compte pour que l'artiste puisse répondre
  const email = user ? "" : clip(b?.email, 190);
  if (email && !EMAIL.test(email)) return json({ error: "Adresse e-mail invalide." }, 400);

  // Limites contre l'envoi en rafale
  if (user) {
    const [{ mine }] = await db
      .select({ mine: sql<number>`count(*)::int` })
      .from(guestbook)
      .where(and(eq(guestbook.userId, user.id), gt(guestbook.createdAt, sql`now() - interval '1 hour'`)));
    if (mine >= 5) return json({ error: "Vous avez déjà écrit plusieurs messages, réessayez plus tard." }, 429);
  }
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(guestbook)
    .where(gt(guestbook.createdAt, sql`now() - interval '1 minute'`));
  if (n > 15) return json({ error: "Beaucoup de messages en ce moment, réessayez dans une minute." }, 429);

  await db.insert(guestbook).values({ userId: user?.id ?? null, name, body: email ? `${body}\n\n— ${email}` : body });
  if (email) await rememberContact(name, email);
  return json({ ok: true }, 201);
};

export const config: Config = { path: "/api/guestbook" };
