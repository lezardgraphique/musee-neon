import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";

export default async (_req: Request, context: Context) => {
  const key = context.params.key;
  if (!key || !/^[a-z0-9-]+\.(jpg|png|webp|gif|avif)$/.test(key)) return new Response("Introuvable", { status: 404 });
  const res = await getStore("oeuvres").getWithMetadata(key, { type: "stream" });
  if (!res) return new Response("Introuvable", { status: 404 });
  return new Response(res.data, {
    headers: {
      "content-type": String(res.metadata?.contentType || "image/jpeg"),
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
};

export const config: Config = { path: "/api/image/:key", method: "GET" };
