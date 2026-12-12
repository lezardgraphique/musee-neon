import type { Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { GoogleGenAI } from "@google/genai";
import { eq } from "drizzle-orm";
import { db } from "../../db/index.js";
import { profiles } from "../../db/schema.js";
import { json, requireUser } from "../../lib/http.js";

const MODEL = "gemini-3.1-flash-image";
const PER_DAY = 5;
const MAX_BYTES = 4_000_000;
const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

const PROMPT = `Create a stylized illustrated portrait of the person in this photo for their avatar in a virtual neon art museum.
It must clearly resemble them: keep their face shape, skin tone, eye shape, eyebrows, nose, mouth, hairstyle and hair colour, facial hair, glasses and any other distinctive features. Keep their apparent age and expression friendly.
Framing: tight close-up of the face only, seen straight from the front, looking at the viewer, centred. The face fills the whole square frame, from the top of the hair to the chin; no shoulders, no hands.
Style: refined painterly digital illustration, soft shading, subtle pink and cyan neon rim light on the edges of the face. Plain dark plum background.
No text, no letters, no border, no frame, a single person only.`;

const today = () => new Date().toLocaleDateString("fr-CA", { timeZone: "Europe/Paris" });
const urlOf = (key: string | null | undefined) => (key ? `/api/portrait/${key}` : null);

async function profileOf(uid: string) {
  const [p] = await db.select().from(profiles).where(eq(profiles.userId, uid)).limit(1);
  return p;
}
const left = (p?: { genDay: string; genCount: number }) => (p && p.genDay === today() ? Math.max(0, PER_DAY - p.genCount) : PER_DAY);

// Portrait du visiteur connecté : généré par IA à partir d'un selfie (le selfie n'est jamais conservé)
export default async (req: Request) => {
  const auth = await requireUser(req);
  if (auth.error) return auth.error;
  const uid = auth.user.id;
  const store = getStore("portraits");

  if (req.method === "GET") {
    const p = await profileOf(uid);
    return json({ avatar: urlOf(p?.avatarKey), left: left(p) });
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

  const p = await profileOf(uid);
  const remaining = left(p);
  if (remaining <= 0) return json({ error: "Vous avez déjà créé 5 portraits aujourd'hui. Réessayez demain !", left: 0 }, 429);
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
    const res = await ai.models.generateContent({
      model: MODEL,
      contents: [{ role: "user", parts: [{ inlineData: { mimeType: m[1], data: m[2] } }, { text: PROMPT }] }],
      config: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "1:1" } },
    });
    const part = (res.candidates?.[0]?.content?.parts ?? []).find((x) => x.inlineData?.data);
    data = part?.inlineData?.data;
    if (part?.inlineData?.mimeType) mime = part.inlineData.mimeType;
  } catch (e) {
    console.error("Génération du portrait impossible", e);
    return json({ error: "Le portrait n'a pas pu être créé pour le moment. Réessayez dans un instant.", left: remaining - 1 }, 502);
  }
  if (!data || !EXT[mime]) {
    return json({ error: "Aucun portrait n'a pu être tiré de cette photo. Essayez un selfie de face, bien éclairé.", left: remaining - 1 }, 422);
  }

  const key = `${uid.replace(/[^a-z0-9-]/gi, "").toLowerCase()}-${Date.now().toString(36)}.${EXT[mime]}`;
  const bytes = Buffer.from(data, "base64");
  await store.set(key, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, { metadata: { contentType: mime } });
  if (p?.avatarKey) await store.delete(p.avatarKey).catch(() => {});
  await db.update(profiles).set({ avatarKey: key, updatedAt: new Date() }).where(eq(profiles.userId, uid));
  return json({ avatar: urlOf(key), left: remaining - 1 }, 201);
};

export const config: Config = { path: "/api/avatar" };
