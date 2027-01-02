import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { AUDIO_KEY } from "../../lib/accueil.js";
import { keysSansDroits } from "../../lib/decor.js";

// Audioguide enregistré par l'artiste
// Lecture par plages (Range) : indispensable à Safari sur iPhone pour lire un son
export default async (req: Request, context: Context) => {
  const key = context.params.key;
  if (!key || !AUDIO_KEY.test(key)) return new Response("Introuvable", { status: 404 });
  // Morceau de playlist dont l'artiste n'a pas attesté les droits de diffusion : pas de diffusion publique
  if ((await keysSansDroits().catch(() => new Set<string>())).has(key)) return new Response("Morceau non diffusé", { status: 403, headers: { "cache-control": "no-store" } });
  const res = await getStore("oeuvres").getWithMetadata(key, { type: "arrayBuffer" });
  if (!res) return new Response("Introuvable", { status: 404 });
  // Morceau envoyé en tranches : on sert la tranche demandée (Range) ou l'ensemble en flux
  const parts = Number(res.metadata?.parts || 0);
  if (parts) {
    const st = getStore("oeuvres"), sizes = String(res.metadata?.sizes || "").split(",").map(Number), total = sizes.reduce((s, v) => s + v, 0);
    const type = String(res.metadata?.contentType || "audio/mpeg"), cache = { "cache-control": "public, max-age=3600", "netlify-cdn-cache-control": "public, max-age=3600", "x-content-type-options": "nosniff" };
    const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
    if (r && (r[1] || r[2])) {
      const start = r[1] ? Number(r[1]) : Math.max(0, total - Number(r[2]));
      let end = r[1] && r[2] ? Math.min(Number(r[2]), total - 1) : total - 1;
      if (start >= total || start > end) return new Response(null, { status: 416, headers: { "content-range": `bytes */${total}` } });
      let k = 0, off = 0; while (off + sizes[k] <= start) { off += sizes[k]; k++; }
      end = Math.min(end, off + sizes[k] - 1); // une seule tranche par réponse : le lecteur redemande la suite
      const p = new Uint8Array((await st.get(`part-${key}-${k}`, { type: "arrayBuffer" })) as ArrayBuffer);
      return new Response(p.slice(start - off, end - off + 1), { status: 206, headers: { "content-type": type, "accept-ranges": "bytes", "content-range": `bytes ${start}-${end}/${total}`, "content-length": String(end - start + 1), ...cache } });
    }
    let k = 0;
    const body = new ReadableStream({ async pull(c) { if (k >= parts) return c.close(); c.enqueue(new Uint8Array((await st.get(`part-${key}-${k++}`, { type: "arrayBuffer" })) as ArrayBuffer)); } });
    return new Response(body, { headers: { "content-type": type, "accept-ranges": "bytes", "content-length": String(total), ...cache } });
  }
  const buf = new Uint8Array(res.data as ArrayBuffer), total = buf.length;
  const type = String(res.metadata?.contentType || "audio/mpeg");
  const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (r && (r[1] || r[2])) {
    const start = r[1] ? Number(r[1]) : Math.max(0, total - Number(r[2]));
    const end = r[1] && r[2] ? Math.min(Number(r[2]), total - 1) : total - 1;
    if (start >= total || start > end) return new Response(null, { status: 416, headers: { "content-range": `bytes */${total}` } });
    return new Response(buf.slice(start, end + 1), {
      status: 206,
      headers: { "content-type": type, "accept-ranges": "bytes", "content-range": `bytes ${start}-${end}/${total}`, "content-length": String(end - start + 1), "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" },
    });
  }
  return new Response(buf, {
    headers: {
      "content-type": type,
      "accept-ranges": "bytes",
      "content-length": String(total),
      "cache-control": "public, max-age=31536000, immutable",
      "netlify-cdn-cache-control": "public, max-age=604800, durable",
      "x-content-type-options": "nosniff",
    },
  });
};

export const config: Config = { path: "/api/audio/:key", method: "GET" };
