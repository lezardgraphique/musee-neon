import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { getUser } from "@netlify/identity";
import { randomBytes } from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import { eq } from "drizzle-orm";
import { db } from "../../db/index.js";
import { guests, profiles } from "../../db/schema.js";
import { EMAIL, anonOf, clip, json, sameSite } from "../../lib/http.js";

// Rendu « avatar 3D façon Blender » : le modèle Gemini 3 Pro Image donne le rendu le plus proche d'un vrai modèle 3D ;
// s'il ne répond pas, on se replie sur Nano Banana 3
const MODELS = ["gemini-3-pro-image", "gemini-nano-banana-3"];
const PER_DAY = 5;
// Sans compte : en plus de la limite par navigateur, au plus 6 portraits par jour depuis une même connexion
const ANON_PER_IP = 6;
const MAX_BYTES = 4_000_000;
const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

const PROMPT = `3D avatar, rendered in Blender, blurred background, high-quality 3D model.
Turn the person in this photo into their 3D avatar: a high-quality, slightly stylized 3D character model, sculpted, textured and rendered in Blender with Cycles, clearly a CG render and not a photograph. Smooth sculpted forms, soft subsurface scattering on the skin, groomed 3D hair strands, physically based materials, soft studio key light with a gentle rim light, shallow depth of field.
It must clearly be the same person: keep their face shape, skin tone, eye shape and colour, eyebrows, nose, mouth, hairstyle and hair colour, facial hair, glasses and any other distinctive features, and their apparent age. Warm, friendly expression with a slight smile.
Framing: head and top of the shoulders, seen straight from the front, looking at the viewer, centred horizontally. The top of the hair is at about 8% of the height from the top edge, the eyes at about 40% of the height, the chin at about 66% of the height; the face is about a third of the image width.
Background: softly blurred, out-of-focus art museum interior with warm lights and faint pink and cyan neon glows.
No text, no letters, no logo, no border, no frame, a single person only.`;

const today = () => new Date().toLocaleDateString("fr-CA", { timeZone: "Europe/Paris" });
const urlOf = (key: string | null | undefined) => (key ? `/api/portrait/${key}` : null);

async function profileOf(uid: string) {
  const [p] = await db.select().from(profiles).where(eq(profiles.userId, uid)).limit(1);
  return p;
}
const left = (p?: { genDay: string; genCount: number }) => (p && p.genDay === today() ? Math.max(0, PER_DAY - p.genCount) : PER_DAY);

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
    if (p?.avatarKey) await store.delete(p.avatarKey);
    if (p) await db.update(profiles).set({ avatarKey: null, updatedAt: new Date() }).where(eq(profiles.userId, uid));
    return json({ avatar: null, left: left(p) });
  }

  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);

  const b = await req.json().catch(() => null);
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
    const ai = new GoogleGenAI({
      apiKey: process.env.NETLIFY_AI_GATEWAY_KEY,
      httpOptions: { baseUrl: process.env.NETLIFY_AI_GATEWAY_URL?.replace(/\/$/, "") },
    });
    for (const model of MODELS) {
      try {
        const res = await ai.models.generateContent({
          model,
          contents: [{ role: "user", parts: [{ inlineData: { mimeType: m[1], data: m[2] } }, { text: PROMPT }] }],
          config: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "1:1" } },
        });
        const part = (res.candidates?.[0]?.content?.parts ?? []).find((x) => x.inlineData?.data);
        data = part?.inlineData?.data;
        if (part?.inlineData?.mimeType) mime = part.inlineData.mimeType;
        if (data) break;
      } catch (e) {
        if (model === MODELS[MODELS.length - 1]) throw e;
        console.error(`Portrait : ${model} indisponible, essai du modèle suivant`, e);
      }
    }
  } catch (e) {
    console.error("Génération du portrait impossible", e);
    return json({ error: "Le portrait n'a pas pu être créé pour le moment. Réessayez dans un instant.", left: remaining - 1 }, 502);
  }
  if (!data || !EXT[mime]) {
    return json({ error: "Aucun portrait n'a pu être tiré de cette photo. Essayez un selfie de face, bien éclairé.", left: remaining - 1 }, 422);
  }

  // Sans compte, le nom du fichier est tiré au hasard : il ne révèle pas le jeton du navigateur
  const base = anon ? `v-${randomBytes(8).toString("hex")}` : uid.replace(/[^a-z0-9-]/gi, "").toLowerCase();
  // Suffixe « -3d » : le navigateur sait que le portrait est un rendu 3D sur fond flou, à recadrer sur la tête
  const key = `${base}-${Date.now().toString(36)}-3d.${EXT[mime]}`;
  const bytes = Buffer.from(data, "base64");
  await store.set(key, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, { metadata: { contentType: mime } });
  if (p?.avatarKey) await store.delete(p.avatarKey).catch(() => {});
  await db.update(profiles).set({ avatarKey: key, updatedAt: new Date() }).where(eq(profiles.userId, uid));
  // Sans compte : le visiteur apparaît dans les contacts de l'artiste, avec son portrait
  if (anon) await saveContact(b, false).catch((e) => console.error("Contact du visiteur", e));
  return json({ avatar: urlOf(key), left: remaining - 1 }, 201);
};

export const config: Config = { path: "/api/avatar" };
