import type { Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { and, asc, desc, eq, gte, ne, notInArray, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { artworks, comments, favorites, guestbook, guests, museum, profiles, visitLog } from "../../db/schema.js";
import { clip, clipText, json, requireAdmin, sha256, wingOf } from "../../lib/http.js";
import { getDecor, getHabillages, setDecor, setHabillages } from "../../lib/decor.js";
import { getEcran, setEcran } from "../../lib/ecran.js";
import { getPlaylists, setPlaylists } from "../../lib/playlists.js";
import { cleanDate, cleanIntro, getSalles, MAX_SALLES, PORTE_OK, SALLE_ID, setSalles, slug } from "../../lib/salles.js";
import { deleteMessage, getCV, getCVStats, listMessages, setCV } from "../../lib/cv.js";
import { ART_KEY, AUDIO_KEY, getAccueil, getExtras, IMG_OK, setAccueil, setExtra } from "../../lib/accueil.js";
import { getTextes, setTextes } from "../../lib/textes.js";
import { cleanDecor as cleanDecorSrv } from "../../lib/decor.js";
import { delSig, getCfg, listSigs, setCfg, setSigOk, SIG_ID, store as sigStore } from "../../lib/signatures.js";

const TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};
const MAX_PLACES = 60;
const EXT_TYPES: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", avif: "image/avif" };

// Les œuvres déposées dans le dépôt GitHub (oeuvres.json + dossier oeuvres/) sont copiées une fois
// dans la base, pour être gérées depuis l'espace artiste comme les autres. Le magasin « depot » garde
// la trace de chaque fichier importé : une œuvre décrochée ensuite ne revient pas.
async function importDepot(origin: string, budgetMs = 7000) {
  const t0 = Date.now();
  let list: any[] = [];
  try {
    const r = await fetch(origin + "/oeuvres.json", { cache: "no-store" });
    if (r.ok) list = await r.json();
  } catch {}
  if (!Array.isArray(list) || !list.length) return 0;
  const depot = getStore("depot");
  const done = new Set((await depot.list()).blobs.map((b) => b.key));
  let left = 0;
  for (const o of list) {
    const fichier = String(o?.fichier || "");
    const m = fichier.match(/^oeuvres\/([a-z0-9-]+)\.(jpg|png|webp|gif|avif)$/);
    if (!m || done.has(fichier)) continue;
    if (Date.now() - t0 > budgetMs) { left++; continue; }
    if (await depot.get(fichier)) continue;
    const img = await fetch(origin + "/" + fichier).catch(() => null);
    if (!img || !img.ok) continue;
    await depot.set(fichier, "en-cours");
    const imageKey = `depot-${m[1]}.${m[2]}`;
    await getStore("oeuvres").set(imageKey, await img.arrayBuffer(), { metadata: { contentType: EXT_TYPES[m[2]] } });
    const wing = wingOf(o.aile);
    const [{ max }] = await db
      .select({ max: sql<number>`coalesce(max(${artworks.position}), -1)::int` })
      .from(artworks)
      .where(eq(artworks.wing, wing));
    const [row] = await db
      .insert(artworks)
      .values({
        title: clip(o.titre, 120) || "Sans titre",
        wing,
        technique: clip(o.technique, 120),
        description: clipText(o.texte, 600),
        imageKey,
        aspect: Math.max(0.2, Math.min(5, Number(o.ratio) || 1)),
        position: max + 1,
      })
      .returning();
    // Les avis et favoris déjà laissés sur cette œuvre la suivent
    const oldKey = "j:" + fichier.slice(0, 190);
    await db.update(comments).set({ artKey: "a" + row.id }).where(eq(comments.artKey, oldKey));
    await db.update(favorites).set({ artKey: "a" + row.id }).where(eq(favorites.artKey, oldKey)).catch(() => {});
    await depot.set(fichier, String(row.id));
  }
  return left;
}

const listArtworks = () =>
  db.select().from(artworks).orderBy(asc(artworks.wing), asc(artworks.position), asc(artworks.id));

async function getPlaces() {
  const [row] = await db.select().from(museum).where(eq(museum.id, 1));
  return row?.places ?? 0;
}

// Renumérote les œuvres d'une aile dans l'ordre donné
async function renumber(wing: string, ids?: number[]) {
  const rows = await db
    .select({ id: artworks.id })
    .from(artworks)
    .where(eq(artworks.wing, wing))
    .orderBy(asc(artworks.position), asc(artworks.id));
  let order = rows.map((r) => r.id);
  if (ids) order = [...ids.filter((id) => order.includes(id)), ...order.filter((id) => !ids.includes(id))];
  await Promise.all(order.map((id, i) => db.update(artworks).set({ position: i }).where(eq(artworks.id, id))));
}

export default async (req: Request) => {
  const auth = await requireAdmin(req);
  if (auth.error) return auth.error;

  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/api\/admin\/?/, "").split("/").filter(Boolean);
  const [res, idStr, action] = parts;
  const id = Number(idStr);
  const m = req.method;

  // Qui suis-je
  if (res === "me" && m === "GET") return json({ email: auth.user.email });

  // Appareils de confiance : accrocher ses tableaux sans se connecter
  if (res === "cles") {
    const st = getStore({ name: "admin-cles", consistency: "strong" });
    const cur = (auth as any).appareil || "";
    if (!idStr && m === "GET") {
      const { blobs } = await st.list();
      const L = await Promise.all(blobs.map(async (b) => { const md = await st.getMetadata(b.key).catch(() => null); return { id: b.key, nom: String(md?.metadata?.nom ?? "Appareil"), date: String(md?.metadata?.date ?? ""), actuel: b.key === cur }; }));
      return json(L.sort((a, b) => b.date.localeCompare(a.date)));
    }
    // Créer une clé : seulement depuis une vraie connexion (un appareil de confiance ne peut pas en créer d'autres)
    if (!idStr && m === "POST") {
      if (cur) return json({ error: "Connectez-vous avec votre compte pour autoriser un nouvel appareil." }, 403);
      const { blobs } = await st.list();
      if (blobs.length >= 10) return json({ error: "10 appareils au maximum : retirez-en un d'abord." }, 400);
      const b = await req.json().catch(() => ({}));
      const cle = [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, "0")).join("");
      await st.set(await sha256(cle), "", { metadata: { nom: clip(b.nom, 60) || "Appareil", date: new Date().toISOString() } });
      return json({ cle }, 201);
    }
    if (idStr && m === "DELETE" && /^[a-f0-9]{64}$/.test(idStr)) { await st.delete(idStr).catch(() => {}); return new Response(null, { status: 204 }); }
  }

  // Vue d'ensemble pour l'espace admin
  if (res === "state" && m === "GET") {
    const depotLeft = await importDepot(url.origin).catch(() => 0);
    const [art, places, pending, published, decor, habillages, ecran, salles, textes, extras, accueil, cv, messages, cvStats, signatures, sigCfg, playlists] = await Promise.all([
      listArtworks(),
      getPlaces(),
      db.select().from(comments).where(eq(comments.approved, false)).orderBy(desc(comments.createdAt)).limit(200),
      db.select().from(comments).where(eq(comments.approved, true)).orderBy(desc(comments.createdAt)).limit(200),
      getDecor(),
      getHabillages(),
      getEcran(),
      getSalles(),
      getTextes(),
      getExtras(),
      getAccueil(),
      getCV(),
      listMessages().catch(() => []),
      getCVStats().catch(() => null),
      listSigs().catch(() => []),
      getCfg(),
      getPlaylists(),
    ]);
    return json({
      signatures,
      sigCfg,
      cv,
      cvStats,
      messages,
      salles,
      textes,
      extras,
      accueil,
      email: auth.user.email,
      depotLeft,
      decor,
      ecran,
      playlists,
      habillages: habillages.map((h) => ({ ...h, src: "/api/image/" + h.key })),
      places,
      artworks: art.map((r) => ({ ...r, src: "/api/image/" + encodeURIComponent(r.imageKey) })),
      pending,
      published,
    });
  }

  // Images d'habillage importées pour le décor (hors musée) : rangées avec les images, sous le préfixe « habillage- »
  if (res === "habillages") {
    if (!idStr && m === "POST") {
      const form = await req.formData().catch(() => null);
      const file = form?.get("image");
      if (!form || !(file instanceof File)) return json({ error: "Image manquante" }, 400);
      const ext = TYPES[file.type];
      if (!ext) return json({ error: "Format accepté : JPEG, PNG, WebP, GIF ou AVIF" }, 400);
      if (file.size > 5.5 * 1024 * 1024) return json({ error: "Image trop lourde (5 Mo maximum)" }, 400);
      const key = `habillage-${crypto.randomUUID()}.${ext}`;
      await getStore("oeuvres").set(key, await file.arrayBuffer(), { metadata: { contentType: file.type } });
      const list = await getHabillages();
      const item = { key, name: clip(form.get("name"), 80) || "Image d'habillage" };
      await setHabillages([item, ...list].slice(0, 60));
      return json({ ...item, src: "/api/image/" + key }, 201);
    }
    if (idStr && m === "DELETE") {
      if (!/^habillage-[a-z0-9-]+\.(jpg|png|webp|gif|avif)$/.test(idStr)) return json({ error: "Image inconnue" }, 404);
      await getStore("oeuvres").delete(idStr).catch(() => {});
      await setHabillages((await getHabillages()).filter((h) => h.key !== idStr));
      return new Response(null, { status: 204 });
    }
  }

  // Œuvre : phare, vitrine, esquisse
  if (res === "extras" && idStr && ART_KEY.test(idStr) && m === "PUT") {
    const b = await req.json().catch(() => ({}));
    const patch: Record<string, unknown> = {};
    if (b.phare !== undefined) patch.phare = b.phare === true;
    if (b.vitrine !== undefined) patch.vitrine = b.vitrine === true;
    if (b.geante !== undefined) patch.geante = b.geante === true;
    if (b.esquisse !== undefined) patch.esquisse = IMG_OK(b.esquisse) ? b.esquisse : "";
    return json(await setExtra(idStr, patch as any));
  }

  // Audioguide : enregistrement de l'artiste pour une œuvre (fichier ou micro)
  if (res === "audio" && idStr && ART_KEY.test(idStr)) {
    const old = (await getExtras())[idStr]?.audio;
    if (m === "POST") {
      const form = await req.formData().catch(() => null);
      const file = form?.get("audio");
      if (!form || !(file instanceof File)) return json({ error: "Son manquant" }, 400);
      const AT: Record<string, string> = { "audio/webm": "webm", "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/aac": "m4a", "audio/ogg": "ogg", "audio/wav": "wav", "audio/x-wav": "wav" };
      const type = file.type.split(";")[0];
      const ext = AT[type];
      if (!ext) return json({ error: "Format accepté : MP3, M4A, OGG, WAV ou WebM" }, 400);
      if (file.size > 5.5 * 1024 * 1024) return json({ error: "Son trop lourd (5,5 Mo maximum, environ 5 minutes en MP3)" }, 400);
      const key = `audio-${crypto.randomUUID()}.${ext}`;
      await getStore("oeuvres").set(key, await file.arrayBuffer(), { metadata: { contentType: ext === "m4a" ? "audio/mp4" : ext === "mp3" ? "audio/mpeg" : "audio/" + ext } });
      if (old && AUDIO_KEY.test(old)) await getStore("oeuvres").delete(old).catch(() => {});
      return json(await setExtra(idStr, { audio: key }), 201);
    }
    if (m === "DELETE") {
      if (old && AUDIO_KEY.test(old)) await getStore("oeuvres").delete(old).catch(() => {});
      return json(await setExtra(idStr, { audio: "" }));
    }
  }

  // Morceaux des playlists : importés par l'artiste, rangés avec les sons (préfixe « audio- »)
  if (res === "pistes") {
    if (!idStr && m === "POST") {
      const form = await req.formData().catch(() => null);
      const file = form?.get("audio");
      if (!form || !(file instanceof File)) return json({ error: "Son manquant" }, 400);
      const AT: Record<string, string> = { "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/aac": "m4a", "audio/ogg": "ogg", "audio/wav": "wav", "audio/x-wav": "wav", "audio/webm": "webm" };
      const ext = AT[file.type.split(";")[0]];
      if (!ext) return json({ error: "Format accepté : MP3, M4A, OGG, WAV ou WebM" }, 400);
      if (file.size > 5.5 * 1024 * 1024) return json({ error: "Morceau trop lourd (5,5 Mo maximum, environ 5 minutes en MP3)" }, 400);
      const key = `audio-${crypto.randomUUID()}.${ext}`;
      await getStore("oeuvres").set(key, await file.arrayBuffer(), { metadata: { contentType: ext === "m4a" ? "audio/mp4" : ext === "mp3" ? "audio/mpeg" : "audio/" + ext } });
      return json({ key, titre: clip(form.get("titre"), 80) || "Morceau" }, 201);
    }
    // Gros morceaux : envoyés en tranches de 4 Mo (une requête Netlify ne dépasse pas 6 Mo)
    // 1) POST pistes/debut {type,size,titre}  2) PUT pistes/<clé>/<n> (tranche brute)  3) POST pistes/<clé>/fin {parts}
    const PT: Record<string, string> = { "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/aac": "m4a", "audio/ogg": "ogg", "audio/wav": "wav", "audio/x-wav": "wav", "audio/webm": "webm" };
    if (idStr === "debut" && m === "POST") {
      const b = await req.json().catch(() => ({}));
      const ext = PT[String(b.type || "").split(";")[0]];
      if (!ext) return json({ error: "Format accepté : MP3, M4A, OGG, WAV ou WebM" }, 400);
      if (!(Number(b.size) > 0) || Number(b.size) > 40 * 1024 * 1024) return json({ error: "Morceau trop lourd (40 Mo maximum)" }, 400);
      return json({ key: `audio-${crypto.randomUUID()}.${ext}` }, 201);
    }
    if (idStr && AUDIO_KEY.test(idStr) && action && m === "PUT" && /^\d{1,2}$/.test(action)) {
      const buf = await req.arrayBuffer();
      if (!buf.byteLength || buf.byteLength > 4.5 * 1024 * 1024) return json({ error: "Tranche invalide" }, 400);
      await getStore("oeuvres").set(`part-${idStr}-${action}`, buf);
      return json({ ok: true });
    }
    if (idStr && AUDIO_KEY.test(idStr) && action === "fin" && m === "POST") {
      const b = await req.json().catch(() => ({}));
      const n = Math.round(Number(b.parts)), st = getStore("oeuvres");
      if (!(n >= 1 && n <= 12)) return json({ error: "Envoi incomplet" }, 400);
      const sizes: number[] = [];
      for (let k = 0; k < n; k++) { const md = await st.getMetadata(`part-${idStr}-${k}`).catch(() => null); if (!md) return json({ error: "Envoi incomplet, réessayez" }, 400); const p = await st.get(`part-${idStr}-${k}`, { type: "arrayBuffer" }); sizes.push((p as ArrayBuffer).byteLength); }
      const ext = idStr.split(".").pop()!;
      await st.set(idStr, "", { metadata: { contentType: ext === "m4a" ? "audio/mp4" : ext === "mp3" ? "audio/mpeg" : "audio/" + ext, parts: n, sizes: sizes.join(",") } });
      return json({ key: idStr, titre: clip(b.titre, 80) || "Morceau" }, 201);
    }
    if (idStr && m === "DELETE") {
      if (!AUDIO_KEY.test(idStr)) return json({ error: "Morceau inconnu" }, 404);
      const md = await getStore("oeuvres").getMetadata(idStr).catch(() => null);
      for (let k = 0; k < Number(md?.metadata?.parts || 0); k++) await getStore("oeuvres").delete(`part-${idStr}-${k}`).catch(() => {});
      await getStore("oeuvres").delete(idStr).catch(() => {});
      return new Response(null, { status: 204 });
    }
  }

  // Aile CV
  if (res === "cv" && m === "PUT") {
    const b = await req.json().catch(() => ({}));
    return json(await setCV(b));
  }
  // Messages reçus dans la salle Contact
  if (res === "messages" && idStr && m === "DELETE") {
    await deleteMessage(idStr);
    return new Response(null, { status: 204 });
  }

  // Musique automatique : morceaux d'artistes indépendants trouvés sur Audius selon une ambiance, lus en entier dans le musée.
  // L'API ouverte d'Audius est gratuite ; on garde le titre, l'artiste et le lien de sa page pour le créditer.
  // Playlist composée par l'IA pour un espace : elle lit le nom, l'introduction et les œuvres de la salle,
  // choisit une ambiance et des recherches, puis sélectionne des morceaux libres et complets sur Audius (artiste crédité)
  if (res === "musique-ia" && m === "GET") {
    const esp = String(url.searchParams.get("espace") ?? "");
    const n = Math.max(4, Math.min(14, Number(url.searchParams.get("n")) || 8));
    const exclure = new Set(String(url.searchParams.get("sauf") ?? "").split(",").filter(Boolean));
    const salles = await getSalles();
    const sa = esp ? salles.find((x) => x.id === esp) : null;
    if (esp && !sa) return json({ error: "Salle inconnue" }, 404);
    const arts = (await db.select().from(artworks)).filter((w) => (esp ? (w.salle || salles[0]?.id) === esp : false)).slice(0, 30);
    const ctx = [
      `Espace : ${sa ? sa.nom : "Hall d'accueil du musée (accueil des visiteurs, DJ panda, ambiance de vernissage)"}`,
      sa?.intro?.titre || sa?.intro?.texte ? `Introduction : ${clip(sa.intro.titre, 80)} — ${clip(sa.intro.texte, 400)}` : "",
      arts.length ? `Œuvres : ${arts.map((w) => `${clip(w.title, 60)}${w.technique ? ` (${clip(w.technique, 40)})` : ""}${w.wing ? ` [${w.wing}]` : ""}`).join(" ; ")}` : "",
      "Univers du musée : néon rose et cyan, photographies et dessins au crayon de Thomas Champeau.",
    ].filter(Boolean).join("\n");
    let ia = false;
    let plan: { ambiance: string; requetes: string[]; bpm: [number, number] } = { ambiance: "Ambiance calme de galerie", requetes: ["ambient piano", "chill electronic", "lofi chill"], bpm: [60, 110] };
    try {
      const { GoogleGenAI } = await import("@google/genai");
      const ai = new GoogleGenAI({ apiKey: process.env.NETLIFY_AI_GATEWAY_KEY, httpOptions: { baseUrl: process.env.NETLIFY_AI_GATEWAY_URL?.replace(/\/$/, "") } });
      const r = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: [{ role: "user", parts: [{ text: `Tu es programmateur musical d'un musée virtuel. Compose l'ambiance sonore de cet espace, pour accompagner la visite sans distraire.\n${ctx}\n\nRéponds en JSON : {"ambiance": "une phrase courte en français décrivant l'ambiance", "requetes": ["3 ou 4 recherches en anglais de 1 à 3 mots, genres ou humeurs instrumentales (ex. ambient piano, synthwave, lofi jazz)"], "bpm": [min, max]}` }] }],
        config: { responseMimeType: "application/json", temperature: 0.7 },
      });
      const j = JSON.parse(String(r.text ?? "{}"));
      const rq = (Array.isArray(j.requetes) ? j.requetes : []).map((q: unknown) => clip(q, 40).replace(/[^\p{L}\p{N} &-]/gu, "")).filter(Boolean).slice(0, 4);
      if (rq.length) ia = true, plan = { ambiance: clip(j.ambiance, 140) || plan.ambiance, requetes: rq, bpm: [Math.max(40, Number(j.bpm?.[0]) || 60), Math.min(200, Number(j.bpm?.[1]) || 130)] };
    } catch { /* sans IA : ambiance calme par défaut */ }
    const found: any[] = [];
    for (const q of plan.requetes) {
      const r = await fetch(`https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(q)}&limit=30&app_name=MuseeNeon`).catch(() => null);
      const j: any = r && r.ok ? await r.json().catch(() => null) : null;
      for (const t of j?.data ?? []) {
        if (!t?.id || t.is_streamable === false || t.stream_conditions || t.is_delete || exclure.has(t.id)) continue;
        if (!(t.duration >= 90 && t.duration <= 480) || found.some((f) => f.audius === t.id)) continue;
        const bpm = Math.round(Number(t.bpm) || 0);
        found.push({ audius: String(t.id), titre: String(t.title ?? "Morceau").slice(0, 80), artiste: String(t.user?.name ?? "").slice(0, 60),
          lien: t.permalink ? `https://audius.co${t.permalink}` : "", bpm, dl: t.is_downloadable === true || t.download_conditions === null && t.is_downloadable === true,
          score: (Number(t.play_count) || 0) * (bpm && (bpm < plan.bpm[0] || bpm > plan.bpm[1]) ? 0.3 : 1), q });
      }
    }
    if (!found.length) return json({ error: "Aucun morceau trouvé pour le moment. Réessayez dans un instant." }, 502);
    // Un peu de chaque recherche, les mieux écoutés d'abord, avec un brin de hasard pour varier d'un essai à l'autre
    found.sort((a, b) => b.score - a.score);
    const pick: any[] = [];
    for (let round = 0; pick.length < n && round < 20; round++)
      for (const q of plan.requetes) { const t = found.filter((f) => f.q === q && !pick.includes(f))[Math.floor(Math.random() * 2)]; if (t && pick.length < n) pick.push(t); }
    return json({ ia, ambiance: plan.ambiance, requetes: plan.requetes, pistes: pick.map(({ score, q, dl, ...t }) => t) });
  }

  if (res === "musique-auto" && m === "GET") {
    const AMB: Record<string, string[]> = {
      calme: ["ambient piano", "ambient calm"],
      lofi: ["lofi chill", "lofi beats"],
      jazz: ["jazz lounge", "smooth jazz"],
      electro: ["chillwave", "chill electronic"],
      synthwave: ["synthwave", "retrowave"],
      classique: ["classical piano", "neoclassical"],
      vernissage: ["deep house lounge", "nu disco"],
    };
    const amb = AMB[String(url.searchParams.get("ambiance"))] ? String(url.searchParams.get("ambiance")) : "calme";
    const n = Math.max(1, Math.min(10, Number(url.searchParams.get("n")) || 6));
    const exclure = new Set(String(url.searchParams.get("sauf") ?? "").split(",").filter(Boolean));
    const found: any[] = [];
    for (const q of AMB[amb]) {
      const r = await fetch(`https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(q)}&limit=40&app_name=MuseeNeon`).catch(() => null);
      const j: any = r && r.ok ? await r.json().catch(() => null) : null;
      for (const t of j?.data ?? []) {
        if (!t?.id || t.is_streamable === false || t.stream_conditions || t.is_delete || exclure.has(t.id)) continue;
        if (!(t.duration >= 90 && t.duration <= 480)) continue;
        if (found.some((f) => f.audius === t.id)) continue;
        found.push({
          audius: String(t.id),
          titre: String(t.title ?? "Morceau").slice(0, 80),
          artiste: String(t.user?.name ?? "").slice(0, 60),
          lien: t.permalink ? `https://audius.co${t.permalink}` : "",
          bpm: Math.round(Number(t.bpm) || 0),
          plays: Number(t.play_count) || 0,
        });
      }
    }
    if (!found.length) return json({ error: "Aucun morceau trouvé pour cette ambiance pour le moment. Réessayez dans un instant." }, 502);
    // Les plus écoutés d'abord, puis un peu de hasard pour varier d'un clic à l'autre
    found.sort((a, b) => b.plays - a.plays);
    const pool = found.slice(0, Math.max(n * 3, 12)).sort(() => Math.random() - 0.5).slice(0, n).map(({ plays, ...t }) => t);
    return json({ ambiance: amb, pistes: pool });
  }

  // Signatures des visiteurs sur les murs : réglages, dessin (même en attente), validation, suppression
  if (res === "signatures") {
    if (!idStr && m === "PUT") return json(await setCfg(await req.json().catch(() => ({}))));
    if (!idStr || !SIG_ID.test(idStr)) return json({ error: "Signature inconnue" }, 404);
    if (m === "GET") {
      const png = await sigStore().get("i/" + idStr, { type: "arrayBuffer" }).catch(() => null);
      return png ? new Response(png, { headers: { "content-type": "image/png", "cache-control": "no-store" } }) : json({ error: "Introuvable" }, 404);
    }
    if (m === "PUT") {
      const b = await req.json().catch(() => ({}));
      const r = await setSigOk(idStr, b?.ok === true);
      return r ? json(r) : json({ error: "Signature inconnue" }, 404);
    }
    if (m === "DELETE") {
      await delSig(idStr);
      return new Response(null, { status: 204 });
    }
  }

  // Accueil : vernissage et boutique
  if (res === "accueil" && m === "PUT") {
    const b = await req.json().catch(() => ({}));
    return json(await setAccueil(b));
  }

  // Textes posés dans les espaces
  if (res === "textes" && m === "PUT") {
    const b = await req.json().catch(() => ({}));
    return json({ textes: await setTextes(b.textes) });
  }

  // Écran : liens vers les autres sites de l'artiste
  if (res === "ecran" && m === "PUT") {
    const b = await req.json().catch(() => ({}));
    return json({ ecran: await setEcran(b) });
  }

  // Playlists nommées : bibliothèque de sélections de morceaux réutilisables
  if (res === "playlists" && m === "PUT") {
    const b = await req.json().catch(() => ({}));
    return json({ playlists: await setPlaylists(b.playlists) });
  }

  // Salles : liste ordonnée (nom), création, suppression ; décor propre à chaque salle
  if (res === "salles") {
    if (!idStr && m === "PUT") {
      const b = await req.json().catch(() => ({}));
      const cur = await getSalles();
      const byId = new Map(cur.map((s) => [s.id, s]));
      const taken = new Set<string>();
      const next = (Array.isArray(b.salles) ? b.salles : []).slice(0, MAX_SALLES).flatMap((s: any) => {
        const nom = clip(s?.nom, 40);
        if (!nom) return [];
        const old = SALLE_ID.test(String(s?.id ?? "")) ? byId.get(String(s.id)) : undefined;
        const id = old && !taken.has(old.id) ? old.id : slug(nom, new Set([...taken, ...byId.keys()]));
        taken.add(id);
        return [{ id, nom, decor: old ? old.decor : cleanDecorSrv(cur[0]?.decor), porte: PORTE_OK(s?.porte) ? String(s.porte) : "", intro: cleanIntro(s?.intro ?? old?.intro), debut: cleanDate(s?.debut), fin: cleanDate(s?.fin) }];
      });
      if (!next.length) return json({ error: "Gardez au moins une salle" }, 400);
      await setSalles(next);
      // Les œuvres d'une salle supprimée rejoignent la première salle
      const ids = next.map((s: { id: string }) => s.id);
      await db.update(artworks).set({ salle: "" }).where(ids.length ? and(ne(artworks.salle, ""), notInArray(artworks.salle, ids)) : ne(artworks.salle, ""));
      return json({ salles: next });
    }
    if (idStr && action === "decor" && m === "PUT") {
      const b = await req.json().catch(() => ({}));
      const list = await getSalles();
      const s = list.find((x) => x.id === idStr);
      if (!s) return json({ error: "Salle inconnue" }, 404);
      s.decor = cleanDecorSrv(b);
      await setSalles(list);
      return json({ decor: s.decor });
    }
  }

  // Décor du hall d'accueil
  if (res === "decor" && m === "PUT") {
    const b = await req.json().catch(() => ({}));
    return json({ decor: await setDecor(b) });
  }

  // Taille du musée : nombre d'emplacements par aile
  if (res === "museum" && m === "PUT") {
    const b = await req.json().catch(() => ({}));
    const places = Math.max(0, Math.min(MAX_PLACES, Math.trunc(Number(b.places) || 0)));
    await db
      .insert(museum)
      .values({ id: 1, places })
      .onConflictDoUpdate({ target: museum.id, set: { places, updatedAt: sql`now()` } });
    return json({ places });
  }

  // Œuvres
  if (res === "artworks") {
    if (!idStr && m === "POST") {
      const form = await req.formData().catch(() => null);
      const file = form?.get("image");
      if (!form || !(file instanceof File)) return json({ error: "Image manquante" }, 400);
      const ext = TYPES[file.type];
      if (!ext) return json({ error: "Format accepté : JPEG, PNG, WebP, GIF ou AVIF" }, 400);
      if (file.size > 5.5 * 1024 * 1024) return json({ error: "Image trop lourde (5 Mo maximum)" }, 400);
      const aspect = Math.max(0.2, Math.min(5, Number(form.get("aspect")) || 1));
      const wing = wingOf(form.get("wing"));
      const imageKey = `${crypto.randomUUID()}.${ext}`;
      await getStore("oeuvres").set(imageKey, await file.arrayBuffer(), { metadata: { contentType: file.type } });
      const [{ max }] = await db
        .select({ max: sql<number>`coalesce(max(${artworks.position}), -1)::int` })
        .from(artworks)
        .where(eq(artworks.wing, wing));
      const [row] = await db
        .insert(artworks)
        .values({
          title: clip(form.get("title"), 120) || "Sans titre",
          wing,
          technique: clip(form.get("technique"), 120),
          description: clipText(form.get("description"), 600),
          imageKey,
          aspect,
          position: max + 1,
          salle: await (async () => { const v = String(form.get("salle") ?? ""); return (await getSalles()).some((s) => s.id === v) ? v : ""; })(),
        })
        .returning();
      return json(row, 201);
    }

    if (Number.isInteger(id) && id > 0) {
      const [cur] = await db.select().from(artworks).where(eq(artworks.id, id));
      if (!cur) return json({ error: "Œuvre introuvable" }, 404);

      if (action === "move" && m === "POST") {
        const b = await req.json().catch(() => ({}));
        const rows = await db
          .select({ id: artworks.id })
          .from(artworks)
          .where(eq(artworks.wing, cur.wing))
          .orderBy(asc(artworks.position), asc(artworks.id));
        const ids = rows.map((r) => r.id);
        const i = ids.indexOf(id),
          j = Math.max(0, Math.min(ids.length - 1, i + (Number(b.dir) < 0 ? -1 : 1)));
        [ids[i], ids[j]] = [ids[j], ids[i]];
        await renumber(cur.wing, ids);
        return json({ ok: true });
      }

      if (!action && m === "PATCH") {
        const b = await req.json().catch(() => ({}));
        const wing = b.wing === undefined ? cur.wing : wingOf(b.wing);
        const set: Partial<typeof artworks.$inferInsert> = {
          title: b.title === undefined ? cur.title : clip(b.title, 120) || "Sans titre",
          technique: b.technique === undefined ? cur.technique : clip(b.technique, 120),
          description: b.description === undefined ? cur.description : clipText(b.description, 600),
          wing,
        };
        if (b.salle !== undefined) {
          const ids = (await getSalles()).map((s) => s.id);
          set.salle = ids.includes(String(b.salle)) ? String(b.salle) : "";
        }
        if (wing !== cur.wing) {
          const [{ max }] = await db
            .select({ max: sql<number>`coalesce(max(${artworks.position}), -1)::int` })
            .from(artworks)
            .where(eq(artworks.wing, wing));
          set.position = max + 1;
        }
        const [row] = await db.update(artworks).set(set).where(eq(artworks.id, id)).returning();
        if (wing !== cur.wing) await renumber(cur.wing);
        return json(row);
      }

      if (!action && m === "DELETE") {
        await db.delete(artworks).where(eq(artworks.id, id));
        await db.delete(comments).where(eq(comments.artKey, "a" + id));
        await db.delete(favorites).where(eq(favorites.artKey, "a" + id));
        await getStore("oeuvres").delete(cur.imageKey);
        await renumber(cur.wing);
        return new Response(null, { status: 204 });
      }
    }
  }

  // Visiteurs venus (avec leur portrait) et livre d'or : réservés à l'artiste
  // Journal des visites : toutes les visites des derniers jours, comptes connectés compris
  if (res === "journal" && m === "GET") {
    const jours = Math.max(1, Math.min(400, Number(url.searchParams.get("jours")) || 30));
    const since = sql`now() - (${jours} * interval '1 day')`;
    // Jour calendaire à Paris (et non en UTC) pour que chaque visite tombe dans la bonne journée
    const day = sql<string>`to_char(${visitLog.startedAt} at time zone 'Europe/Paris', 'YYYY-MM-DD')`;
    const [rows, [stats], days] = await Promise.all([
      db
        .select({
          name: visitLog.name,
          connected: sql<boolean>`${visitLog.userId} is not null`,
          device: visitLog.device,
          city: visitLog.city,
          country: visitLog.country,
          startedAt: visitLog.startedAt,
          seconds: sql<number>`extract(epoch from ${visitLog.lastSeen} - ${visitLog.startedAt})::int`,
          here: sql<boolean>`${visitLog.lastSeen} > now() - interval '45 seconds'`,
          rooms: visitLog.rooms,
          seen: sql<number>`case when ${visitLog.seen} = '' then 0 else array_length(string_to_array(${visitLog.seen}, ','), 1) end`,
        })
        .from(visitLog)
        .where(gte(visitLog.startedAt, since))
        .orderBy(desc(visitLog.startedAt))
        .limit(1000),
      db
        .select({
          total: sql<number>`count(*)::int`,
          connected: sql<number>`count(${visitLog.userId})::int`,
          accounts: sql<number>`count(distinct ${visitLog.userId})::int`,
          today: sql<number>`count(*) filter (where ${visitLog.startedAt} >= date_trunc('day', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris')::int`,
        })
        .from(visitLog)
        .where(gte(visitLog.startedAt, since)),
      // Récapitulatif par journée, sur toutes les visites de la période (sans la limite des 1 000 lignes)
      db
        .select({
          day,
          total: sql<number>`count(*)::int`,
          connected: sql<number>`count(${visitLog.userId})::int`,
          accounts: sql<number>`count(distinct ${visitLog.userId})::int`,
          seconds: sql<number>`coalesce(sum(extract(epoch from ${visitLog.lastSeen} - ${visitLog.startedAt})), 0)::int`,
          mobile: sql<number>`count(*) filter (where ${visitLog.device} <> 'ordinateur')::int`,
        })
        .from(visitLog)
        .where(gte(visitLog.startedAt, since))
        .groupBy(day)
        .orderBy(desc(day)),
    ]);
    return json({ jours, stats, days, visits: rows.map((r) => ({ ...r, day: new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(new Date(r.startedAt)) })) });
  }

  if (res === "visitors" && m === "GET") {
    const [people, book, [{ unseen }]] = await Promise.all([
      db
        .select({
          ref: sql<string>`md5(${guests.userId})`,
          kind: sql<string>`case when ${guests.userId} like 'anon:%' then 'anon' when ${guests.userId} like 'mail:%' then 'mail' else 'compte' end`,
          name: guests.name,
          email: guests.email,
          visits: guests.visits,
          firstVisit: guests.firstVisit,
          lastVisit: guests.lastVisit,
          avatar: profiles.avatarKey,
          here: sql<boolean>`exists (select 1 from visitors v where coalesce(v.user_id, 'anon:' || v.anon) = ${guests.userId} and v.last_seen > now() - interval '12 seconds')`,
        })
        .from(guests)
        .leftJoin(profiles, eq(profiles.userId, guests.userId))
        .orderBy(desc(guests.lastVisit))
        .limit(500),
      db.select().from(guestbook).orderBy(desc(guestbook.createdAt)).limit(300),
      db.select({ unseen: sql<number>`count(*)::int` }).from(guestbook).where(eq(guestbook.seen, false)),
    ]);
    return json({
      guests: people.map(({ avatar, ...g }) => ({ ...g, avatar: avatar ? "/api/portrait/" + avatar : null })),
      guestbook: book,
      unseen,
    });
  }
  // Oublier un contact de la liste (il réapparaît s'il revient avec son compte ou son portrait)
  if (res === "visitors" && idStr && /^[a-f0-9]{32}$/.test(idStr) && m === "DELETE") {
    await db.delete(guests).where(sql`md5(${guests.userId}) = ${idStr}`);
    return json({ ok: true });
  }
  if (res === "guestbook") {
    if (idStr === "seen" && m === "POST") {
      await db.update(guestbook).set({ seen: true }).where(eq(guestbook.seen, false));
      return json({ ok: true });
    }
    if (Number.isInteger(id) && id > 0 && !action && m === "DELETE") {
      await db.delete(guestbook).where(eq(guestbook.id, id));
      return new Response(null, { status: 204 });
    }
  }

  // Modération des avis
  if (res === "comments" && Number.isInteger(id) && id > 0) {
    if (action === "approve" && m === "POST") {
      await db.update(comments).set({ approved: true }).where(eq(comments.id, id));
      return json({ ok: true });
    }
    if (action === "unpublish" && m === "POST") {
      await db.update(comments).set({ approved: false }).where(and(eq(comments.id, id), eq(comments.approved, true)));
      return json({ ok: true });
    }
    if (!action && m === "DELETE") {
      await db.delete(comments).where(eq(comments.id, id));
      return new Response(null, { status: 204 });
    }
  }

  return json({ error: "Introuvable" }, 404);
};

export const config: Config = { path: ["/api/admin", "/api/admin/*"] };
