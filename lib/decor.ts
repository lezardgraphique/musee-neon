// Décor de la salle choisi par l'artiste (murs, sol, plafond, lumière, néons), gardé dans Netlify Blobs
import { getStore } from "@netlify/blobs";

const MOTIFS = ["uni", "lambris", "rayures", "briques", "losanges", "neon"];
const SOLS = ["parquet", "beton", "marbre", "damier"];
const PLAFONDS = ["verriere", "sombre", "etoiles"];
const NEONS = ["rose-cyan", "violet-vert", "orange-bleu", "rouge-or", "blanc"];
export const DECOR0 = { affiche: "", mur: "#d9d3c9", motif: "uni", sol: "parquet", plafond: "verriere", lumiere: 1, neon: "rose-cyan", neonForce: 1, murImage: "", plafondImage: "", voile: 0.55,
  murMode: "repeter", murTaille: 1, murDecX: 0, murDecY: 0, plafMode: "repeter", plafTaille: 1, plafDec: 0, plafZone: "verriere", plafCouleur: "", realiste: false, cadre: "auto", enseigne: "", enseigneTrait: "", neonPlafond: "", neonPorte: "", ambiance: "aucune", acoustique: "naturelle", ambVol: 0.7, ambMix: false, solCire: false, cordons: false, details: false, logo: { on: false, mur: "gauche", pos: 50, rot: 0, taille: 100, recul: 0, couleur: "origine", cvSalles: [] as string[] }, playlist: { pistes: [] as { key: string; titre: string }[], lien: "", aleatoire: false }, playlistCV: {} as Record<string, any> };
const MODES = ["repeter", "miroir", "etirer"];
// Habillage : une œuvre du musée (image servie par le site), jamais une adresse extérieure
const IMG_OK = (v: unknown) => typeof v === "string" && /^(\/api\/image\/[A-Za-z0-9._%-]+|oeuvres\/[a-z0-9-]+\.(webp|jpe?g|png))$/.test(v);
export type Decor = typeof DECOR0 & { dj?: { on: boolean; mur: string; pos: number; rot: number; taille: number; recul: number } };
// Playlist d'un espace : morceaux importés par l'artiste (servis par /api/audio) et/ou lien vers une playlist en ligne
const PISTE = /^audio-[a-z0-9-]+\.(webm|mp3|m4a|ogg|wav)$/;
const LIEN_OK = /^https:\/\/((open\.spotify\.com|www\.deezer\.com|deezer\.com|link\.deezer\.com|www\.youtube\.com|youtube\.com|music\.youtube\.com|youtu\.be|soundcloud\.com|on\.soundcloud\.com)\/)/;
export function cleanPlaylist(p: any) {
  return {
    pistes: (Array.isArray(p?.pistes) ? p.pistes : [])
      // Uniquement les fichiers importés par l'artiste (plus aucune musique extérieure)
      .filter((x: any) => PISTE.test(String(x?.key ?? "")))
      .slice(0, 60)
      // droits : l'artiste atteste avoir les droits de diffusion publique du morceau (sinon il n'est pas joué aux visiteurs)
      .map((x: any) => ({ key: String(x.key), titre: String(x.titre ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || "Morceau", droits: x.droits === true,
        // crédit de l'auteur (licence Creative Commons BY : affiché aux visiteurs)
        ...(x.credit ? { credit: String(x.credit).replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 160) } : {}) })),
    lien: LIEN_OK.test(String(p?.lien ?? "")) ? String(p.lien).slice(0, 300) : "",
    aleatoire: p?.aleatoire === true,
    // la musique démarre d'elle-même au premier geste du visiteur
    auto: p?.auto === true,
    // les visiteurs peuvent télécharger les morceaux importés (ceux d'Audius renvoient vers la page de l'artiste)
    // les visiteurs peuvent télécharger les morceaux : seulement si l'artiste l'active (il doit en avoir le droit)
    telecharger: p?.telecharger === true,
    // ambiance composée par le musée quand l'espace n'a pas de morceaux importés (automatique selon la salle), ou « lien » pour la playlist en ligne
    theme: ["auto", "vernissage", "lofi", "jazz", "calme", "lien", "aucun"].includes(p?.theme) ? p.theme : "auto", // style de la salle (pour choisir les morceaux libres)
    // tempo du lecteur en ligne (BPM) pour le DJ panda ; 0 = non réglé (100 par défaut)
    bpm: Number.isFinite(Number(p?.bpm)) ? Math.max(0, Math.min(200, Math.round(Number(p.bpm)))) : 0,
  };
}

const bound = (v: unknown, a: number, b: number, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(Math.max(a, Math.min(b, n)) * 100) / 100 : d;
};

// Accessoires posés au sol : kakémono, chevalet, panneau, totem néon, plante, banc (12 au maximum)
const cleanAcc = (l: any) => (Array.isArray(l) ? l : [])
      .filter((a: any) => a && ["kakemono", "chevalet", "panneau", "totem", "plante", "banc"].includes(a.t))
      .slice(0, 12)
      .map((a: any) => ({
        t: String(a.t),
        x: Math.max(-100, Math.min(100, Math.round(Number(a.x)) || 0)),
        p: Math.max(0, Math.min(100, Math.round(Number(a.p ?? 50)) || 0)),
        rot: Math.max(-180, Math.min(180, Math.round(Number(a.rot)) || 0)),
        taille: Math.max(50, Math.min(200, Math.round(Number(a.taille ?? 100)) || 100)),
        img: IMG_OK(a.img) ? a.img : "",
        texte: String(a.texte ?? "").replace(/[<>]/g, "").slice(0, 60),
        couleur: /^#[0-9a-f]{6}$/i.test(String(a.couleur)) ? String(a.couleur) : "#ff2d95",
      }));

export function cleanDecor(d: any): Decor {
  d = d && typeof d === "object" ? d : {};
  return {
    mur: /^#[0-9a-f]{6}$/i.test(String(d.mur ?? "")) ? String(d.mur).toLowerCase() : DECOR0.mur,
    motif: MOTIFS.includes(d.motif) ? d.motif : DECOR0.motif,
    sol: SOLS.includes(d.sol) ? d.sol : DECOR0.sol,
    plafond: PLAFONDS.includes(d.plafond) ? d.plafond : DECOR0.plafond,
    lumiere: bound(d.lumiere, 0.3, 1.6, DECOR0.lumiere),
    neon: NEONS.includes(d.neon) ? d.neon : DECOR0.neon,
    neonForce: bound(d.neonForce, 0, 1.5, DECOR0.neonForce),
    // Néons et musique : « doux » (teinte qui glisse), « fort » (couleur qui change à chaque temps), « off »
    neonMusique: ["auto", "doux", "fort", "off"].includes(d.neonMusique) ? d.neonMusique : "auto",
    murImage: IMG_OK(d.murImage) ? d.murImage : "",
    // Écran d'ouverture : une image en plein écran à l'arrivée dans l'espace, comme une affiche
    affiche: IMG_OK(d.affiche) ? d.affiche : "",
    plafondImage: IMG_OK(d.plafondImage) ? d.plafondImage : "",
    voile: bound(d.voile, 0, 0.9, DECOR0.voile),
    murMode: MODES.includes(d.murMode) ? d.murMode : DECOR0.murMode,
    murTaille: bound(d.murTaille, 0.25, 3, DECOR0.murTaille),
    murDecX: bound(d.murDecX, 0, 1, 0),
    murDecY: bound(d.murDecY, 0, 1, 0),
    plafMode: MODES.includes(d.plafMode) ? d.plafMode : DECOR0.plafMode,
    plafTaille: bound(d.plafTaille, 0.25, 3, DECOR0.plafTaille),
    plafDec: bound(d.plafDec, 0, 1, 0),
    plafZone: ["verriere", "autour", "tout"].includes(d.plafZone) ? d.plafZone : DECOR0.plafZone,
    realiste: d.realiste === true,
    ambiance: ["aucune", "musee", "galerie", "vernissage", "pluie", "musique", "nuit"].includes(d.ambiance) ? d.ambiance : "aucune",
    acoustique: ["seche", "naturelle", "grande", "cathedrale"].includes(d.acoustique) ? d.acoustique : "naturelle",
    ambVol: Number.isFinite(Number(d.ambVol)) && d.ambVol !== null && d.ambVol !== "" ? Math.max(0, Math.min(1, Number(d.ambVol))) : 0.7,
    ambMix: d.ambMix === true,
    solCire: d.solCire === true,
    cordons: d.cordons === true,
    details: d.details === true,
    // DJ panda : absent du réglage tant que l'artiste ne l'a pas réglé (le hall l'affiche alors par défaut)
    ...(d.dj && typeof d.dj === "object"
      ? {
          dj: {
            on: d.dj.on === true,
            mur: ["gauche", "droite", "fond", "entree"].includes(d.dj.mur) ? d.dj.mur : "gauche",
            pos: Math.max(0, Math.min(100, Math.round(Number(d.dj.pos ?? 50)) || 0)),
            rot: Math.max(-180, Math.min(180, Math.round(Number(d.dj.rot ?? 0)) || 0)),
            taille: Math.max(50, Math.min(200, Math.round(Number(d.dj.taille ?? 100)) || 100)),
            recul: Math.max(0, Math.min(200, Math.round(Number(d.dj.recul ?? 0)) || 0)),
          },
        }
      : {}),
    // Accessoires posés au sol : kakémono, chevalet, panneau, totem néon, plante, banc (12 au maximum)
    accessoires: cleanAcc(d.accessoires),
    // Accessoires des salles CV (rangés dans le décor du hall, qu'elles reprennent)
    cvDeco: d.cvDeco !== false,
    accCV: Object.fromEntries(["parcours", "missions", "projets"].map((k) => [k, cleanAcc(d.accCV?.[k])])),
    // Playlist propre à chaque salle du CV (rangée dans le décor du hall, que les salles CV reprennent)
    playlistCV: Object.fromEntries(["parcours", "missions", "projets"].map((k) => [k, cleanPlaylist(d.playlistCV?.[k])])),
    // Logo LZG en relief, debout contre un mur : mur, position le long du mur (%), rotation (°), taille (%)
    logo: {
      on: d.logo?.on === true,
      mur: ["gauche", "droite", "fond", "entree"].includes(d.logo?.mur) ? d.logo.mur : "gauche",
      pos: Math.max(0, Math.min(100, Math.round(Number(d.logo?.pos ?? 50)) || 0)),
      rot: Math.max(-180, Math.min(180, Math.round(Number(d.logo?.rot ?? 0)) || 0)),
      taille: Math.max(40, Math.min(250, Math.round(Number(d.logo?.taille ?? 100)) || 100)),
      recul: Math.max(0, Math.min(200, Math.round(Number(d.logo?.recul ?? 0)) || 0)),
      cvSalles: Array.isArray(d.logo?.cvSalles) ? ["parcours", "missions", "projets"].filter((k) => d.logo.cvSalles.includes(k)) : [],
      couleur: d.logo?.couleur === "neon" || /^#[0-9a-f]{6}$/i.test(String(d.logo?.couleur ?? "")) ? d.logo.couleur : "origine",
    },
    playlist: cleanPlaylist(d.playlist),
    neonPorte: /^#[0-9a-f]{6}$/i.test(String(d.neonPorte ?? "")) ? String(d.neonPorte).toLowerCase() : "",
    neonPlafond: /^#[0-9a-f]{6}$/i.test(String(d.neonPlafond ?? "")) ? String(d.neonPlafond).toLowerCase() : "",
    enseigne: /^#[0-9a-f]{6}$/i.test(String(d.enseigne ?? "")) ? String(d.enseigne).toLowerCase() : "",
    enseigneTrait: /^#[0-9a-f]{6}$/i.test(String(d.enseigneTrait ?? "")) ? String(d.enseigneTrait).toLowerCase() : "",
    cadre: ["auto", "noir", "bois", "chene", "dore", "blanc", "aucun"].includes(d.cadre) ? d.cadre : "auto",
    plafCouleur: /^#[0-9a-f]{6}$/i.test(String(d.plafCouleur ?? "")) ? String(d.plafCouleur).toLowerCase() : "",
  };
}

const store = () => getStore("reglages");
// Version publique d'un décor : seuls les morceaux dont l'artiste a attesté les droits de diffusion sont envoyés aux visiteurs
export function publicDecor<T extends { playlist?: any }>(d: T): T {
  if (!d || !d.playlist) return d;
  return { ...d, playlist: { ...d.playlist, pistes: (d.playlist.pistes || []).filter((x: any) => x.droits === true) } };
}
// Clés des morceaux de playlist sans attestation de droits : le serveur audio refuse de les diffuser
export async function keysSansDroits(): Promise<Set<string>> {
  const { getSalles } = await import("./salles.js");
  const all = [await getDecor(), ...(await getSalles()).map((s: any) => s.decor)].filter(Boolean);
  const ok = new Set<string>(), ko = new Set<string>();
  for (const d of all) for (const x of d.playlist?.pistes || []) (x.droits === true ? ok : ko).add(x.key);
  for (const k of ok) ko.delete(k);
  return ko;
}
export async function getDecor(): Promise<Decor> {
  const d = await store().get("decor", { type: "json" }).catch(() => null);
  return cleanDecor(d);
}
export async function setDecor(d: unknown): Promise<Decor> {
  const clean = cleanDecor(d);
  await store().setJSON("decor", clean);
  return clean;
}

// Liste des images d'habillage importées par l'artiste (hors musée)
export type Habillage = { key: string; name: string };
export async function getHabillages(): Promise<Habillage[]> {
  const v = await store().get("habillages", { type: "json" }).catch(() => null);
  return Array.isArray(v) ? v.filter((h) => h && typeof h.key === "string" && typeof h.name === "string") : [];
}
export async function setHabillages(list: Habillage[]) {
  await store().setJSON("habillages", list);
}
