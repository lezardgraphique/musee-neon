import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { AUDIO_KEY } from "../../lib/accueil.js";

// Audioguide enregistré par l'artiste
export default async (_req: Request, context: Context) => {
  const key = context.params.key;
  if (!key || !AUDIO_KEY.test(key)) return new Response("Introuvable", { status: 404 });
  const res = await getStore("oeuvres").getWithMetadata(key, { type: "arrayBuffer" });
  if (!res) return new Response("Introuvable", { status: 404 });
  return new Response(res.data, {
    headers: {
      "content-type": String(res.metadata?.contentType || "audio/mpeg"),
      "accept-ranges": "none",
      "cache-control": "public, max-age=31536000, immutable",
      "netlify-cdn-cache-control": "public, max-age=604800, durable",
      "x-content-type-options": "nosniff",
    },
  });
};

export const config: Config = { path: "/api/audio/:key", method: "GET" };
