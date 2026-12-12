import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";

// Portraits publics des visiteurs (affichés sur leur avatar dans la salle)
export default async (_req: Request, context: Context) => {
  const key = context.params.key;
  if (!key || !/^[a-z0-9-]{8,80}\.(png|jpg|webp)$/.test(key)) return new Response("Introuvable", { status: 404 });
  const res = await getStore("portraits").getWithMetadata(key, { type: "stream" });
  if (!res) return new Response("Introuvable", { status: 404 });
  return new Response(res.data, {
    headers: {
      "content-type": String(res.metadata?.contentType || "image/png"),
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
};

export const config: Config = { path: "/api/portrait/:key", method: "GET" };
