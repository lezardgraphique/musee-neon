import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { addMessage } from "../../lib/cv.js";
import { rememberContact } from "../../lib/contacts.js";
import { purgeLimites } from "../../lib/http.js";

// Salle Contact : un visiteur écrit à l'artiste. Champ piège contre les robots, 3 messages par heure et par adresse.
export default async (req: Request, context: Context) => {
  const origin = req.headers.get("origin");
  if (!origin || origin !== new URL(req.url).origin) return Response.json({ error: "Origine refusée" }, { status: 403 });
  const b = await req.json().catch(() => null);
  if (!b || b.site) return Response.json({ ok: true });
  purgeLimites().catch(() => {});
  const nom = String(b.nom ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  const email = String(b.email ?? "").trim().slice(0, 190);
  const texte = String(b.texte ?? "").replace(/\r/g, "").trim().slice(0, 2000);
  if (!nom || !texte || texte.length < 5) return Response.json({ error: "Indiquez votre nom et votre message." }, { status: 400 });
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(email)) return Response.json({ error: "Adresse e-mail invalide." }, { status: 400 });
  const ip = context.ip || "inconnu", hour = new Date().toISOString().slice(0, 13);
  const lim = getStore({ name: "limites", consistency: "strong" }), k = `contact-${hour}-${ip.replace(/[^0-9a-f:.]/gi, "")}`;
  const n = Number((await lim.get(k).catch(() => null)) ?? 0);
  if (n >= 3) return Response.json({ error: "Trop de messages envoyés. Réessayez dans une heure." }, { status: 429 });
  await lim.set(k, String(n + 1));
  await addMessage({ nom, email, texte });
  await rememberContact(nom, email);
  return Response.json({ ok: true });
};

export const config: Config = { path: "/api/contact", method: "POST" };
