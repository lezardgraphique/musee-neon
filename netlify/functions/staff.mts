import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { GoogleGenAI } from "@google/genai";
import { PANDA_REF } from "../../lib/panda-ref.js";
import { DJ_REF } from "../../lib/dj-ref.js";

// Personnel du musée (agents de salle, accueil) : des personnes fictives dont le visage est créé une seule fois par IA,
// puis gardé avec les portraits. Liste fixe : aucune autre image ne peut être demandée.
const MODEL = "gemini-3.1-flash-image";
const STAFF: Record<string, string> = {
  ines: "a fictional woman in her early thirties with warm medium-tan skin, dark brown eyes and dark curly hair neatly tied back",
  malik: "a fictional man in his forties with deep brown skin, short black hair and a neatly trimmed short beard",
  claire: "a fictional woman in her mid fifties with fair skin, short silver-grey hair and thin rectangular glasses",
  theo: "a fictional young man in his mid twenties with light skin, light freckles and short tousled light-brown hair",
};
// Visiteurs sans compte : 12 visages de personnes inventées, dessinés au crayon dans le style de l'artiste,
// créés une seule fois puis attribués à chaque visiteur anonyme (toujours le même pour lui)
const VISITEURS = [
  "a young woman in her twenties with long straight dark hair", "an elderly man in his seventies with a white beard and a flat cap",
  "a teenage-looking young man around twenty with curly hair", "a woman in her forties with a short bob haircut and earrings",
  "a man in his thirties with a shaved head and round glasses", "a woman in her sixties with wavy grey hair tied up",
  "a young man in his twenties with braided hair", "a woman in her thirties with freckles and a messy bun",
  "a man in his fifties with short salt-and-pepper hair and a moustache", "a young woman in her twenties with a pixie cut",
  "a man in his forties with long hair tied back and a short beard", "a woman in her fifties with short curly hair and glasses",
];
const visage = (who: string) => `The attached images are drawings by the artist Thomas. Use them ONLY as a reference for the drawing technique: graphite pencil, soft hatching and smudged shading, fine outlines. Do not copy their subjects.
In exactly that hand-drawn pencil style, draw a tight close-up portrait of ${who}, an invented museum visitor: the face seen straight from the front, looking at the viewer, centred, filling the whole square frame from the top of the hair to the chin, calm friendly expression.
Greyscale graphite only, on a plain soft warm light-grey paper background. No text, no signature, a single person only. This is an invented person, not a real or famous individual.`;
const prompt = (who: string) => `Photorealistic close-up portrait photograph of ${who}, working as a friendly museum gallery attendant.
Framing: tight close-up of the face only, seen straight from the front, looking at the camera, centred; the face fills the whole square frame from the top of the hair to the chin. Only a hint of a dark navy uniform collar at the very bottom.
Lighting: soft natural gallery light, with a very subtle pink and cyan neon rim light on the edges of the face. Calm, kind, slight smile.
Plain dark plum background. Natural skin texture, realistic eyes. No text, no letters, no badge text, no border, a single person only.
This is an invented person, not a real or famous individual.`;

// Photo en pied (uniforme), puis la même personne qui fait un petit signe de la main, sur fond uni à détourer
const corps = (who: string) => `Photorealistic full-body photograph of ${who}, working as a museum gallery attendant.
Outfit: tailored dark navy blazer and matching trousers, white shirt, black shoes, a pink lanyard with a small white badge on the chest.
Pose: standing upright, facing the camera, arms relaxed along the body, friendly calm expression. The whole body is visible from the top of the head to the shoes, centred, with a little margin above and below.
Background: perfectly flat, uniform pure green (#00FF00) studio background, evenly lit, no shadow on the background, no floor line.
Soft natural lighting. No text, no logo, a single person only. This is an invented person, not a real or famous individual.`;
const SALUT = `Same person, same outfit, same framing, same lighting and the same flat pure green (#00FF00) background: now raising one hand to shoulder height in a small friendly welcoming wave, with a warm smile. Keep the whole body visible from head to shoes. No text.`;

// Version « dessin » : le personnel redessiné dans le style de l'artiste (crayon graphite), d'après ses dessins sans visage
const STYLE_REFS = ["48812bdd-f9cd-4264-9453-78d5b47ef157.jpg", "f977f30b-8aea-4fbb-88ed-240ae0e474fd.jpg"]; // « La main », « Dans le TER »
const dessin = (who: string) => `The attached images are drawings by the artist Thomas. Use them ONLY as a reference for the drawing technique: graphite pencil, soft hatching and smudged shading, fine confident outlines, light paper texture. Do not copy their subjects.
Draw, in exactly that hand-drawn pencil style, a full-body portrait of ${who}, an invented museum gallery attendant: tailored blazer and trousers, shirt, shoes, a lanyard with a small badge. Standing upright, facing the viewer, arms relaxed, friendly calm expression. Whole body visible from the top of the head to the shoes, centred.
The figure is a finished pencil drawing in greyscale graphite tones, with only a very light touch of navy on the blazer and pink on the lanyard. The figure is drawn fully opaque on white paper tones inside its outline.
Background: perfectly flat, uniform pure green (#00FF00) everywhere outside the figure, no paper texture, no shadow, no floor line.
No text, no signature, no letters, a single person only. This is an invented person, not a real or famous individual.`;
const DESSIN_SALUT = `Same drawing, same person, same pencil style, same framing and the same flat pure green (#00FF00) background: now the person raises one hand to shoulder height in a small friendly welcoming wave, with a warm smile. Whole body visible from head to shoes. No text, no signature.`;

// Version « panda » : le personnel devient le panda dessiné par l'artiste, debout et en tenue, chacun reconnaissable à sa tenue
const PANDA_TENUE: Record<string, string> = {
  ines: "a tailored dark navy blazer and trousers, a white shirt, a pink lanyard with a small white badge on the chest (museum gallery attendant)",
  malik: "a dark navy suit with a narrow dark tie, a pink lanyard with a small white badge, and a tiny earpiece (museum security attendant)",
  claire: "a navy blazer over a white blouse, a light silk scarf around the neck and thin rectangular glasses (museum shop hostess)",
  theo: "a light blue shirt with rolled-up sleeves, a dark knitted tie and a pink lanyard with a small white badge, holding a small notebook (museum recruiter)",
};
const panda = (k: string) => `The attached image is a graphite pencil drawing by the artist Thomas of a smiling giant panda (his own artwork).
Draw THIS same panda character, in exactly the same hand-drawn pencil style (soft hatching, smudged shading, fine outlines, light paper feel): same gentle smile, same round fluffy ears, same dark eye patches, same nose.
Here the panda is a friendly museum staff member standing upright on its two hind legs like a person, facing the viewer, arms relaxed along the body. Whole body visible from the tips of the ears to the feet, centred, with a little margin above and below.
Outfit: ${PANDA_TENUE[k]}.
Greyscale graphite tones, with only a very light touch of colour on the clothes (navy, pink lanyard). The figure is drawn fully opaque inside its outline, white paper tones on the white fur.
Background: perfectly flat, uniform pure green (#00FF00) everywhere outside the figure, no paper texture, no shadow, no floor line.
No text, no signature, no letters, a single panda only.`;
// Vue de dos, tirée de l'image de face : même personnage, même style, même cadrage (on la voit quand on passe derrière)
const DOS = `The reference image is a full-length character on a flat pure green (#00FF00) background. Draw exactly the same character seen from directly behind (back view): same art style and rendering, same proportions, height and framing, same outfit with the same colors seen from the back (back of the jacket or top, trousers, heels of the shoes), same hair or fur and ears seen from the back. Standing straight, arms relaxed at the sides, entire body visible from the top of the head to the feet. The face is not visible. Same flat pure green (#00FF00) background, evenly lit, no shadow, no floor line, no text.`;
const PANDA_SALUT = `Same drawing, same panda, same outfit, same pencil style, same framing and the same flat pure green (#00FF00) background: now the panda raises one paw to shoulder height in a small friendly welcoming wave, with a warm smile. Whole body visible from the ears to the feet. No text, no signature.`;

// DJ panda du hall : le panda de l'artiste aux platines de son dessin « Platines », deux poses qui alternent au rythme
const DJ = `The first attached image is a graphite pencil drawing by the artist Thomas of a smiling giant panda (his own artwork). The second attached image is his pencil drawing of a DJ setup: two turntables with vinyl records and a mixer in the middle.
Draw THIS same panda as a happy DJ, seen from the front, standing BEHIND exactly this DJ setup (same two turntables and mixer, same hand-drawn look, placed on a simple DJ table at the bottom of the image, seen slightly from above).
The panda wears big over-ear headphones, one side pressed to one ear, a dark t-shirt, and is mixing: one paw on the left vinyl record, the other paw on a mixer knob, head slightly tilted, eyes half-closed, enjoying the music.
Same graphite pencil technique as the two drawings (soft hatching, smudged shading, fine outlines, light paper tones), greyscale with only a very light touch of pink and cyan neon on the headphones.
Whole panda and whole DJ table visible, centred, with a little margin. The figure and the table are fully opaque.
Background: perfectly flat, uniform pure green (#00FF00) everywhere outside the panda and the table, no paper texture, no shadow, no floor line.
No text, no letters, no signature, a single panda only.`;
const DJ2 = `Same drawing, same panda DJ, same DJ table and turntables, same pencil style, same framing and the same flat pure green (#00FF00) background: now the panda raises one paw high in the air to the beat, the other paw still on the turntable, head nodding, a big smile. No text, no signature.`;

// DJ panda en entier (sans table : la cabine est en 3D dans le musée)
const DJ_DEBOUT = `The attached image is a graphite pencil drawing by the artist Thomas of a smiling giant panda (his own artwork).
Draw THIS same panda as a happy DJ, whole body visible from the tips of the ears to the feet, standing upright on its hind legs like a person, facing the viewer, centred, with a little margin above and below.
He wears big over-ear headphones (one paw lightly holding one ear cup), a dark t-shirt, and his other arm is bent forward with the paw at waist height, as if touching an invisible turntable in front of him. Head slightly tilted, eyes half-closed, smiling, enjoying the music.
Same graphite pencil technique as the drawing (soft hatching, smudged shading, fine outlines, light paper tones), greyscale with only a very light touch of pink and cyan neon on the headphones.
No table, no turntables, no objects: only the panda. The figure is fully opaque.
Background: perfectly flat, uniform pure green (#00FF00) everywhere outside the panda, no paper texture, no shadow, no floor line.
No text, no letters, no signature.`;
const DJ_DEBOUT2 = `Same drawing, same panda DJ, same headphones and t-shirt, same pencil style, same size and position in the frame and the same flat pure green (#00FF00) background: now the panda raises one paw high in the air to the beat, the other paw still forward at waist height, head nodding, a big smile. Whole body visible from the ears to the feet. No table, no text, no signature.`;

// Corps du DJ sans le bras avant (le bras est animé à part dans le musée)
const DJ_SANS_BRAS = `Same drawing, exactly the same panda, same headphones, same t-shirt, same pencil style, same size and exact same position in the frame, same flat pure green (#00FF00) background.
Only change: the arm that was bent forward at waist height is now hidden behind his back, so it is not visible at all; the t-shirt sleeve and the body side are drawn cleanly where the arm was. The other paw still holds the headphones. Do not move or resize anything else. No text, no signature.`;

async function gen(parts: any[], ratio: string) {
  const ai = new GoogleGenAI({
    apiKey: process.env.NETLIFY_AI_GATEWAY_KEY,
    httpOptions: { baseUrl: process.env.NETLIFY_AI_GATEWAY_URL?.replace(/\/$/, "") },
  });
  const res = await ai.models.generateContent({
    model: MODEL,
    contents: [{ role: "user", parts }],
    config: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: ratio } },
  });
  const part = (res.candidates?.[0]?.content?.parts ?? []).find((x: any) => x.inlineData?.data);
  if (!part?.inlineData?.data) throw new Error("aucune image");
  return { data: part.inlineData.data as string, mime: part.inlineData.mimeType || "image/png" };
}

export default async (req: Request, context: Context) => {
  const id = context.params.id ?? "";
  if (id === "dj") return dj(req);
  const vis = /^visiteur-(\d{1,2})$/.exec(id), vi = vis ? Number(vis[1]) : 0;
  if (!STAFF[id] && !(vi >= 1 && vi <= VISITEURS.length)) return Response.json({ error: "Inconnu" }, { status: 404 });
  const store = getStore({ name: "portraits", consistency: "strong" });
  const v = new URL(req.url).searchParams.get("v") ?? "";
  if (STAFF[id] && /^(dessin-|panda-)?(corps|salut|dos)$/.test(v)) {
    const key = `personnel-${id}-${v}.png`;
    if (await store.getMetadata(key)) return Response.json({ key }, { headers: { "cache-control": "public, max-age=300" } });
    const lk = `verrou-${id}-${v}`, lt = Number((await store.getMetadata(lk))?.metadata?.t ?? 0);
    if (Date.now() - lt < 180_000) return Response.json({ pending: true }, { status: 202 });
    let base: string | null = null;
    if (v.endsWith("salut") || v.endsWith("dos")) {
      const src = `personnel-${id}-${v.replace(/(salut|dos)$/, "corps")}.png`;
      if (!(await store.getMetadata(src))) return Response.json({ pending: true }, { status: 202 });
      // L'image de départ est envoyée réduite (JPEG 640 px) : la taille d'une requête à l'IA est limitée
      const r = await fetch(new URL(`/.netlify/images?url=${encodeURIComponent("/api/portrait/" + src)}&w=640&fm=jpg&q=82`, req.url));
      if (!r.ok) return Response.json({ pending: true }, { status: 202 });
      base = Buffer.from(await r.arrayBuffer()).toString("base64");
    }
    await store.set(lk, "1", { metadata: { t: Date.now() } });
    try {
      let img;
      if (base) img = await gen([{ inlineData: { mimeType: "image/jpeg", data: base } }, { text: v.endsWith("dos") ? DOS : v === "salut" ? SALUT : v === "panda-salut" ? PANDA_SALUT : DESSIN_SALUT }], "9:16");
      else if (v === "panda-corps") img = await gen([{ inlineData: { mimeType: "image/jpeg", data: PANDA_REF } }, { text: panda(id) }], "9:16");
      else if (v === "dessin-corps") {
        const refs = [];
        for (const k of STYLE_REFS) {
          const r = await getStore("oeuvres").getWithMetadata(k, { type: "arrayBuffer" }).catch(() => null);
          if (r) refs.push({ inlineData: { mimeType: String(r.metadata?.contentType || "image/jpeg"), data: Buffer.from(r.data as ArrayBuffer).toString("base64") } });
        }
        img = await gen([...refs, { text: dessin(STAFF[id]) }], "9:16");
      } else img = await gen([{ text: corps(STAFF[id]) }], "9:16");
      const bytes = Buffer.from(img.data, "base64");
      await store.set(key, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, { metadata: { contentType: img.mime } });
      return Response.json({ key });
    } catch (e) {
      console.error("Photo du personnel impossible", id, v, e);
      return Response.json({ pending: true }, { status: 202 });
    }
  }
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
    const refs: any[] = [];
    if (vi) for (const k of STYLE_REFS) {
      const r = await getStore("oeuvres").getWithMetadata(k, { type: "arrayBuffer" }).catch(() => null);
      if (r) refs.push({ inlineData: { mimeType: String(r.metadata?.contentType || "image/jpeg"), data: Buffer.from(r.data as ArrayBuffer).toString("base64") } });
    }
    const res = await ai.models.generateContent({
      model: MODEL,
      contents: [{ role: "user", parts: vi ? [...refs, { text: visage(VISITEURS[vi - 1]) }] : [{ text: prompt(STAFF[id]) }] }],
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

// Le DJ panda : deux poses (aux platines, patte levée), créées une fois puis gardées
async function dj(req: Request) {
  const store = getStore({ name: "portraits", consistency: "strong" });
  const q = new URL(req.url).searchParams.get("v"), v = q === "2" || q === "3" || q === "4" || q === "5" ? q : "1";
  const key = `personnel-dj-panda-${v}.png`;
  if (await store.getMetadata(key)) return Response.json({ key }, { headers: { "cache-control": "public, max-age=300" } });
  const lk = `verrou-dj-${v}`, lt = Number((await store.getMetadata(lk))?.metadata?.t ?? 0);
  if (Date.now() - lt < 180_000) return Response.json({ pending: true }, { status: 202 });
  let base: string | null = null;
  if (v === "2" || v === "4" || v === "5") {
    const src = `personnel-dj-panda-${v === "2" ? 1 : 3}.png`;
    if (!(await store.getMetadata(src))) return Response.json({ pending: true }, { status: 202 });
    const r = await fetch(new URL(`/.netlify/images?url=${encodeURIComponent("/api/portrait/" + src)}&w=720&fm=jpg&q=82`, req.url));
    if (!r.ok) return Response.json({ pending: true }, { status: 202 });
    base = Buffer.from(await r.arrayBuffer()).toString("base64");
  }
  await store.set(lk, "1", { metadata: { t: Date.now() } });
  try {
    const img =
      v === "3" ? await gen([{ inlineData: { mimeType: "image/jpeg", data: PANDA_REF } }, { text: DJ_DEBOUT }], "9:16")
      : v === "4" ? await gen([{ inlineData: { mimeType: "image/jpeg", data: base! } }, { text: DJ_DEBOUT2 }], "9:16")
      : v === "5" ? await gen([{ inlineData: { mimeType: "image/jpeg", data: base! } }, { text: DJ_SANS_BRAS }], "9:16")
      : base ? await gen([{ inlineData: { mimeType: "image/jpeg", data: base } }, { text: DJ2 }], "4:3")
      : await gen([{ inlineData: { mimeType: "image/jpeg", data: PANDA_REF } }, { inlineData: { mimeType: "image/jpeg", data: DJ_REF } }, { text: DJ }], "4:3");
    const bytes = Buffer.from(img.data, "base64");
    await store.set(key, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, { metadata: { contentType: img.mime } });
    return Response.json({ key });
  } catch (e) {
    console.error("DJ panda impossible", v, e);
    return Response.json({ pending: true }, { status: 202 });
  }
}
