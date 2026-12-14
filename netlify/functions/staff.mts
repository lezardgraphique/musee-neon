import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { GoogleGenAI } from "@google/genai";

// Personnel du musée (agents de salle, accueil) : des personnes fictives dont le visage est créé une seule fois par IA,
// puis gardé avec les portraits. Liste fixe : aucune autre image ne peut être demandée.
const MODEL = "gemini-3.1-flash-image";
const STAFF: Record<string, string> = {
  ines: "a fictional woman in her early thirties with warm medium-tan skin, dark brown eyes and dark curly hair neatly tied back",
  malik: "a fictional man in his forties with deep brown skin, short black hair and a neatly trimmed short beard",
  claire: "a fictional woman in her mid fifties with fair skin, short silver-grey hair and thin rectangular glasses",
  theo: "a fictional young man in his mid twenties with light skin, light freckles and short tousled light-brown hair",
};
const prompt = (who: string) => `Photorealistic close-up portrait photograph of ${who}, working as a friendly museum gallery attendant.
Framing: tight close-up of the face only, seen straight from the front, looking at the camera, centred; the face fills the whole square frame from the top of the hair to the chin. Only a hint of a dark navy uniform collar at the very bottom.
Lighting: soft natural gallery light, with a very subtle pink and cyan neon rim light on the edges of the face. Calm, kind, slight smile.
Plain dark plum background. Natural skin texture, realistic eyes. No text, no letters, no badge text, no border, a single person only.
This is an invented person, not a real or famous individual.`;

export default async (_req: Request, context: Context) => {
  const id = context.params.id ?? "";
  if (!STAFF[id]) return Response.json({ error: "Inconnu" }, { status: 404 });
  const store = getStore("portraits");
  const key = `personnel-${id}.png`;
  if (await store.getMetadata(key)) return Response.json({ key }, { headers: { "cache-control": "public, max-age=300" } });

  // Une seule création à la fois ; après un échec, nouvel essai possible au bout de 3 minutes
  const lock = await store.getMetadata(`verrou-${id}`);
  const t = Number(lock?.metadata?.t ?? 0);
  if (Date.now() - t < 180_000) return Response.json({ pending: true }, { status: 202 });
  await store.set(`verrou-${id}`, "1", { metadata: { t: Date.now() } });

  try {
    const ai = new GoogleGenAI({
      apiKey: process.env.NETLIFY_AI_GATEWAY_KEY,
      httpOptions: { baseUrl: process.env.NETLIFY_AI_GATEWAY_URL?.replace(/\/$/, "") },
    });
    const res = await ai.models.generateContent({
      model: MODEL,
      contents: [{ role: "user", parts: [{ text: prompt(STAFF[id]) }] }],
      config: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "1:1" } },
    });
    const part = (res.candidates?.[0]?.content?.parts ?? []).find((x) => x.inlineData?.data);
    if (!part?.inlineData?.data) throw new Error("aucune image");
    const bytes = Buffer.from(part.inlineData.data, "base64");
    await store.set(key, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, {
      metadata: { contentType: part.inlineData.mimeType || "image/png" },
    });
    return Response.json({ key });
  } catch (e) {
    console.error("Portrait du personnel impossible", id, e);
    return Response.json({ pending: true }, { status: 202 });
  }
};

export const config: Config = { path: "/api/personnel/:id", method: "GET" };
