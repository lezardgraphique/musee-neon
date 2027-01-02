import type { Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { asc, eq, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { artworks, comments, museum } from "../../db/schema.js";
import { json } from "../../lib/http.js";
import { getDecor, publicDecor } from "../../lib/decor.js";
import { getEcran } from "../../lib/ecran.js";
import { getSalles } from "../../lib/salles.js";
import { getTextes } from "../../lib/textes.js";
import { getAccueil, getExtras } from "../../lib/accueil.js";
import { getCV } from "../../lib/cv.js";

// Contenu public du musée : œuvres, taille de la salle, notes moyennes
export default async () => {
  const [rows, settings, ratings, imported, decor, ecran, salles, textes, extras, accueil, cv] = await Promise.all([
    db.select().from(artworks).orderBy(asc(artworks.wing), asc(artworks.position), asc(artworks.id)),
    db.select().from(museum).where(eq(museum.id, 1)),
    db
      .select({ key: comments.artKey, avg: sql<number>`avg(${comments.rating})::float`, n: sql<number>`count(*)::int` })
      .from(comments)
      .where(eq(comments.approved, true))
      .groupBy(comments.artKey),
    getStore("depot").list().then((r) => r.blobs.map((b) => b.key)).catch(() => [] as string[]),
    getDecor(),
    getEcran(),
    getSalles(),
    getTextes(),
    getExtras(),
    getAccueil(),
    getCV(),
  ]);
  return json({
    // Fichiers du dépôt déjà copiés dans la base : la page ne les affiche plus depuis oeuvres.json
    imported,
    // decor : celui du hall d'accueil ; chaque salle a le sien (sans les morceaux dont les droits ne sont pas attestés)
    decor: publicDecor(decor),
    ecran,
    salles: salles.map((s: any) => (s.decor ? { ...s, decor: publicDecor(s.decor) } : s)),
    textes,
    accueil,
    cv,
    places: settings[0]?.places ?? 0,
    artworks: rows.map((r) => ({
      key: "a" + r.id,
      id: r.id,
      t: r.title,
      wing: r.wing,
      tech: r.technique,
      desc: r.description,
      a: r.aspect,
      salle: r.salle,
      pos: r.position,
      src: "/api/image/" + encodeURIComponent(r.imageKey),
      // Œuvre phare, en vitrine, esquisse liée, audioguide enregistré
      ...(() => {
        const e = extras["a" + r.id];
        return e ? { phare: e.phare, vitrine: e.vitrine, geante: e.geante, esquisse: e.esquisse, audio: e.audio ? "/api/audio/" + e.audio : "" } : {};
      })(),
    })),
    ratings: Object.fromEntries(ratings.map((r) => [r.key, { avg: Math.round(r.avg * 10) / 10, n: r.n }])),
  });
};

export const config: Config = { path: "/api/museum", method: "GET" };
