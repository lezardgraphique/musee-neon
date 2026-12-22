import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { addSig, cleanSig, decodePng, getCfg, listSigs, overlaps, SIG_ID, store, type Signature } from "../../lib/signatures.js";

// Signatures des visiteurs sur les murs.
// GET /api/signatures : signatures publiées et réglages ; GET /api/signatures/<id>.png : le dessin d'une signature publiée ;
// POST /api/signatures : un visiteur signe (champ piège, 3 signatures par heure et par adresse, 40 par heure en tout).
export default async (req: Request, context: Context) => {
  const id = context.params?.id;
  if (req.method === "GET" && id) {
    if (!SIG_ID.test(id)) return new Response("Introuvable", { status: 404 });
    const s = store();
    const m = (await s.get("s/" + id, { type: "json" }).catch(() => null)) as Signature | null;
    if (!m || !m.ok) return new Response("Introuvable", { status: 404 });
    const png = await s.get("i/" + id, { type: "arrayBuffer" }).catch(() => null);
    if (!png) return new Response("Introuvable", { status: 404 });
    return new Response(png, { headers: { "content-type": "image/png", "cache-control": "public, max-age=31536000, immutable" } });
  }
  if (req.method === "GET") {
    const [cfg, all] = await Promise.all([getCfg(), listSigs()]);
    return Response.json(
      { reglages: cfg, signatures: cfg.on ? all.filter((x) => x.ok) : [] },
      { headers: { "cache-control": "public, max-age=30" } },
    );
  }
  if (req.method !== "POST") return Response.json({ error: "Méthode non autorisée" }, { status: 405 });
  const origin = req.headers.get("origin");
  if (!origin || origin !== new URL(req.url).origin) return Response.json({ error: "Origine refusée" }, { status: 403 });

  const b = await req.json().catch(() => null);
  if (!b || b.site) return Response.json({ ok: true, publie: false });
  const cfg = await getCfg();
  if (!cfg.on) return Response.json({ error: "Les signatures sur les murs sont fermées pour le moment." }, { status: 403 });
  const meta = cleanSig(b), png = decodePng(b.img);
  if (!meta || !png) return Response.json({ error: "Signature invalide : dessinez-la puis réessayez." }, { status: 400 });

  const ip = (context.ip || "inconnu").replace(/[^0-9a-f:.]/gi, ""), hour = new Date().toISOString().slice(0, 13);
  const lim = getStore({ name: "limites", consistency: "strong" });
  const kIp = `sig-${hour}-${ip}`, kAll = `sig-${hour}-tous`;
  const [nIp, nAll] = await Promise.all([lim.get(kIp), lim.get(kAll)].map((p) => p.catch(() => null).then((v) => Number(v ?? 0))));
  if (nIp >= 3) return Response.json({ error: "Vous avez déjà signé plusieurs fois. Réessayez dans une heure." }, { status: 429 });
  if (nAll >= 40) return Response.json({ error: "Beaucoup de signatures en ce moment, réessayez plus tard." }, { status: 429 });

  const all = await listSigs();
  if (all.filter((x) => !x.ok).length >= 80) return Response.json({ error: "Les signatures en attente sont nombreuses : réessayez plus tard." }, { status: 429 });
  if (all.some((x) => overlaps(meta, x))) return Response.json({ error: "Quelqu'un a déjà signé à cet endroit : choisissez un autre coin du mur." }, { status: 409 });

  await Promise.all([lim.set(kIp, String(nIp + 1)), lim.set(kAll, String(nAll + 1))]);
  const sig: Signature = { ...meta, id: crypto.randomUUID().replace(/-/g, "").slice(0, 16), date: new Date().toISOString(), ok: !cfg.moderation };
  await addSig(sig, png);
  return Response.json({ ok: true, publie: sig.ok, signature: sig.ok ? sig : null }, { status: 201 });
};

export const config: Config = { path: ["/api/signatures", "/api/signatures/:id.png"] };
