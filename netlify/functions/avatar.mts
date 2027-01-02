import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { getUser } from "@netlify/identity";
import { randomBytes } from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import { eq } from "drizzle-orm";
import { db } from "../../db/index.js";
import { guests, profiles } from "../../db/schema.js";
import { EMAIL, anonOf, clip, json, purgeLimites, sameSite } from "../../lib/http.js";

// Portrait photoréaliste : le modèle Gemini 3 Pro Image a priorité ;
// s'il ne répond pas, on se replie sur Nano Banana 3.
const MODELS = ["gemini-3-pro-image", "gemini-nano-banana-3"];
const PER_DAY = 5;
// Sans compte : en plus de la limite par navigateur, au plus 6 portraits par jour depuis une même connexion
const ANON_PER_IP = 6;
const MAX_BYTES = 4_000_000;
const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

// Portrait en pied illustré (pas photoréaliste, pour ne pas rebuter) : reconnaissable, fond vert uni, détouré côté client
const PROMPT = `Full-length stylized digital illustration of the person from the reference photo, in the style of a friendly modern graphic-novel character: clean confident ink lines, soft cel shading, gently simplified features, slightly stylized proportions, warm and approachable expression. Keep the person recognizable: same hairstyle and hair color, same skin tone, same glasses or beard if any, same clothing colors and style from the reference photo; if the reference is a close-up, invent simple matching everyday trousers or skirt and shoes. Standing and facing the viewer, entire body visible from the top of the head to the shoes, feet fully in frame, relaxed natural pose with arms at the sides. Subtle pink and cyan neon rim light on the edges of the figure. Not photorealistic, no photographic skin texture, no uncanny realism, no 3D render look. Background: perfectly flat, uniform pure green (#00FF00), evenly lit, no shadow on the background, no floor line, no text.`;

// Vue de dos du même personnage, tirée du portrait de face : l'avatar reste le même quand on le suit
const PROMPT_DOS = `The reference image is a full-length illustrated character on a flat green background. Draw exactly the same character seen from directly behind (back view): same art style, same clean ink lines and soft cel shading, same proportions and height, same hairstyle and hair color seen from the back, same clothing with the same colors (show the back of the top, hood if any, trousers and heels of the shoes), same subtle pink and cyan neon rim light. Standing straight, arms relaxed at the sides, entire body visible from the top of the head to the shoes, feet fully in frame, same framing and scale as the reference. The face is not visible. Background: perfectly flat, uniform pure green (#00FF00), evenly lit, no shadow, no floor line, no text.`;
const dosOf = (key: string) => key.replace(/-pied\.(\w+)$/, "-dos.$1");

const today = () => new Date().toLocaleDateString("fr-CA", { timeZone: "Europe/Paris" });
const urlOf = (key: string | null | undefined) => (key ? `/api/portrait/${key}` : null);

async function profileOf(uid: string) {
  const [p] = await db.select().from(profiles).where(eq(profiles.userId, uid)).limit(1);
  return p;
}
const left = (p?: { genDay: string; genCount: number }) => (p && p.genDay === today() ? Math.max(0, PER_DAY - p.genCount) : PER_DAY);

async function genere(inMime: string, inData: string, prompt: string) {
  const ai = new GoogleGenAI({
    apiKey: process.env.NETLIFY_AI_GATEWAY_KEY,
    httpOptions: { baseUrl: process.env.NETLIFY_AI_GATEWAY_URL?.replace(/\/$/, "") },
  });
  for (const model of MODELS) {
    try {
      const res = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts: [{ inlineData: { mimeType: inMime, data: inData } }, { text: prompt }] }],
        config: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "9:16" } },
      });
      const part = (res.candidates?.[0]?.content?.parts ?? []).find((x) => x.inlineData?.data);
      if (part?.inlineData?.data) return { data: part.inlineData.data, mime: part.inlineData.mimeType || "image/png" };
    } catch (e) {
      if (model === MODELS[MODELS.length - 1]) throw e;
      console.error(`Portrait : ${model} indisponible, essai du modèle suivant`, e);
    }
  }
  return { data: undefined, mime: "image/png" };
}

// Portrait du visiteur connecté : généré par IA à partir d'un selfie (le selfie n'est jamais conservé)
// Visiteur connecté (compte) ou, sans compte, visiteur reconnu par le jeton aléatoire de son navigateur.
export default async (req: Request, context: Context) => {
  if (!sameSite(req)) return json({ error: "Origine refusée" }, 403);
  const user = await getUser().catch(() => null);
  const anon = user ? null : anonOf(req);
  if (!user && !anon) return json({ error: "Visiteur non reconnu, rechargez la page." }, 401);
  const uid = user ? user.id : `anon:${anon}`;
  const store = getStore("portraits");

  // Contact laissé à l'artiste par un visiteur sans compte (prénom et e-mail facultatifs)
  const contactOf = async () => {
    if (!anon) return null;
    const [g] = await db.select({ name: guests.name, email: guests.email }).from(guests).where(eq(guests.userId, uid)).limit(1);
    return g ?? null;
  };
  const saveContact = async (b: any, keepEmpty: boolean) => {
    if (!anon) return null;
    const name = clip(b?.name, 60);
    const email = clip(b?.email, 190);
    if (email && !EMAIL.test(email)) return json({ error: "Adresse e-mail invalide." }, 400);
    const set: Record<string, unknown> = { lastVisit: new Date() };
    if (name || keepEmpty) set.name = name || "Visiteur sans compte";
    if (email || keepEmpty) set.email = email;
    await db
      .insert(guests)
      .values({ userId: uid, name: name || "Visiteur sans compte", email })
      .onConflictDoUpdate({ target: guests.userId, set });
    return null;
  };

  if (req.method === "GET") {
    const [p, c] = await Promise.all([profileOf(uid), contactOf()]);
    return json({ avatar: urlOf(p?.avatarKey), left: left(p), ...(anon ? { contact: c } : {}) });
  }

  if (req.method === "PATCH") {
    if (!anon) return json({ error: "Méthode non autorisée" }, 405);
    const b = await req.json().catch(() => null);
    const err = await saveContact(b, true);
    if (err) return err;
    return json({ ok: true, contact: await contactOf() });
  }

  if (req.method === "DELETE") {
    const p = await profileOf(uid);
    if (p?.avatarKey) await Promise.all([store.delete(p.avatarKey), store.delete(dosOf(p.avatarKey)).catch(() => {})]);
    if (p) await db.update(profiles).set({ avatarKey: null, updatedAt: new Date() }).where(eq(profiles.userId, uid));
    return json({ avatar: null, left: left(p) });
  }

  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);
  purgeLimites().catch(() => {});

  const b = await req.json().catch(() => null);
  // Vue de dos : une seule par portrait, tirée du portrait de face déjà créé (ne compte pas dans le quota)
  if (b?.dos === true) {
    const p = await profileOf(uid);
    if (!p?.avatarKey || !/-pied\.\w+$/.test(p.avatarKey)) return json({ error: "Aucun portrait en pied" }, 404);
    const dk = dosOf(p.avatarKey);
    if (await store.getMetadata(dk).catch(() => null)) return json({ dos: urlOf(dk) });
    const f = await store.getWithMetadata(p.avatarKey, { type: "arrayBuffer" });
    if (!f) return json({ error: "Portrait introuvable" }, 404);
    const fm = String((f.metadata as any)?.contentType || "image/png");
    try {
      const r = await genere(fm, Buffer.from(f.data as ArrayBuffer).toString("base64"), PROMPT_DOS);
      if (!r.data || !EXT[r.mime]) return json({ error: "Vue de dos indisponible" }, 422);
      const bytes = Buffer.from(r.data, "base64");
      // le portrait a pu changer pendant la génération : on ne range la vue de dos que s'il est toujours là
      const now = await profileOf(uid);
      if (now?.avatarKey !== p.avatarKey) return json({ error: "Portrait modifié" }, 409);
      await store.set(dk, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, { metadata: { contentType: r.mime } });
      return json({ dos: urlOf(dk) }, 201);
    } catch (e) {
      console.error("Vue de dos impossible", e);
      return json({ error: "Vue de dos indisponible" }, 502);
    }
  }
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(b?.image ?? ""));
  if (!m) return json({ error: "Photo invalide" }, 400);
  if (m[2].length * 0.75 > MAX_BYTES) return json({ error: "Photo trop lourde" }, 413);

  if (anon && b?.email && !EMAIL.test(clip(b.email, 190))) return json({ error: "Adresse e-mail invalide." }, 400);

  const p = await profileOf(uid);
  const remaining = left(p);
  if (remaining <= 0) return json({ error: "Vous avez déjà créé 5 portraits aujourd'hui. Réessayez demain !", left: 0 }, 429);
  if (anon) {
    const ip = String(context.ip || "inconnu").replace(/[^0-9a-f:.]/gi, "");
    const lim = getStore({ name: "limites", consistency: "strong" }), k = `portrait-${today()}-${ip}`;
    const n = Number((await lim.get(k).catch(() => null)) ?? 0);
    if (n >= ANON_PER_IP) return json({ error: "Beaucoup de portraits ont déjà été créés depuis cette connexion aujourd'hui. Réessayez demain, ou créez un compte gratuit.", left: 0 }, 429);
    await lim.set(k, String(n + 1));
  }
  // Le compteur est réservé avant l'appel pour éviter les envois en rafale
  const day = today();
  const count = PER_DAY - remaining + 1;
  await db
    .insert(profiles)
    .values({ userId: uid, genDay: day, genCount: count })
    .onConflictDoUpdate({ target: profiles.userId, set: { genDay: day, genCount: count, updatedAt: new Date() } });

  let data: string | undefined, mime = "image/png";
  try {
    ({ data, mime } = await genere(m[1], m[2], PROMPT));
  } catch (e) {
    console.error("Génération du portrait impossible", e);
    return json({ error: "Le portrait n'a pas pu être créé pour le moment. Réessayez dans un instant.", left: remaining - 1 }, 502);
  }
  if (!data || !EXT[mime]) {
    return json({ error: "Aucun portrait n'a pu être tiré de cette photo. Essayez un selfie de face, bien éclairé.", left: remaining - 1 }, 422);
  }

  // Sans compte, le nom du fichier est tiré au hasard : il ne révèle pas le jeton du navigateur
  const base = anon ? `v-${randomBytes(8).toString("hex")}` : uid.replace(/[^a-z0-9-]/gi, "").toLowerCase();
  // Suffixe « -pied » : photo en pied sur fond vert, détourée puis posée au sol côté client.
  const key = `${base}-${Date.now().toString(36)}-pied.${EXT[mime]}`;
  const bytes = Buffer.from(data, "base64");
  await store.set(key, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, { metadata: { contentType: mime } });
  if (p?.avatarKey) await Promise.all([store.delete(p.avatarKey).catch(() => {}), store.delete(dosOf(p.avatarKey)).catch(() => {})]);
  await db.update(profiles).set({ avatarKey: key, updatedAt: new Date() }).where(eq(profiles.userId, uid));
  // Sans compte : le visiteur apparaît dans les contacts de l'artiste, avec son portrait
  if (anon) await saveContact(b, false).catch((e) => console.error("Contact du visiteur", e));
  return json({ avatar: urlOf(key), left: remaining - 1 }, 201);
};

export const config: Config = { path: "/api/avatar" };
