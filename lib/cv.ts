// Aile CV du musée : contenu rédigé par l'artiste (premier jet à corriger dans l'admin), gardé dans Netlify Blobs.
// Format des sections : des blocs séparés par une ligne vide ; 1re ligne « Titre | Sous-titre | Dates | objet ou lien »,
// lignes suivantes : le texte (une ligne qui commence par « - » devient une puce).
// Champs facultatifs en plus : « | Chiffre clé | mot-clé, mot-clé » (affichés en grand sur le panneau), et pour un projet « | image ».
import { getStore } from "@netlify/blobs";

const store = () => getStore({ name: "reglages", consistency: "strong" });
const clip = (v: unknown, n: number) => String(v ?? "").replace(/\r/g, "").slice(0, n);
const url = (v: unknown) => { try { const u = new URL(String(v ?? "")); return u.protocol === "https:" ? u.href.slice(0, 300) : ""; } catch { return ""; } };

export type CV = {
  actif: boolean; nom: string; accroche: string;
  parcours: string; missions: string; competences: string; projets: string; formation: string;
  contact: { email: string; linkedin: string; instagram: string; kofi: string; site: string };
  // Habillage des portes de l'aile CV dans le hall (image d'habillage ou œuvre)
  portes: { parcours: string; missions: string; projets: string };
};
export const CV0: CV = {
  actif: true,
  nom: "Thomas Champeau",
  accroche: "Assistant marketing · emailings, webinaires et événementiel",
  parcours: `Assistant marketing | M2i Formation, aujourd'hui SKOLAE Formation · Paris | | badge | | Emailing, Webinaires, Événementiel
Je pilote les emailings et les webinaires, j'organise la présence sur les salons et je coordonne prestataires, imprimeurs et directeurs d'agence.
Au sein de SKOLAE Formation, je travaille pour la marque M2I.`,
  missions: `Emailings | HubSpot depuis 2024 · auparavant Ediware puis ClickDimensions | 2024 | emailing | | HubSpot, HubL, Newsletter
- Conception et envoi des campagnes emailing
- Création de modules email HubSpot (HubL), développés avec l'aide de l'IA
- Newsletter « Le Mag' IT »

Webinaires | Webikeo depuis 2020 · auparavant Livestorm | 2020 | webinaire | | Webikeo, Livestorm
- Organisation et pilotage des webinaires, de l'inscription à la diffusion

Salons et événementiel | Installation et désinstallation des stands | | salon | | Stands, Logistique, Goodies
- Supports, goodies et logistique
- Relation avec les prestataires logistiques et les imprimeurs

Signalétique d'agences | Inaugurations d'agences M2I et SKOLAE Formation | | signaletique | | Signalétique, Imprimeurs
- Mise en place de la signalétique pour les inaugurations
- Commandes spécifiques avec les directeurs d'agence

Campagnes multi-marques | O2I, 2I Academy, Adiict | | campagne | | Multi-marques, Emailing
- Campagnes emailing menées pour les marques O2I, 2I Academy et Adiict, du temps de M2i Formation`,
  competences: `Emailing et CRM | Outils
- HubSpot, HubL
- ClickDimensions, Ediware

Webinaires | Outils
- Webikeo, Livestorm

Événementiel | Savoir-faire
- Salons, stands, logistique
- Imprimeurs, goodies, signalétique

Web et outils | Projets personnels
- Webflow, Netlify, GitHub
- IA générative (Claude, Gemini)

Création | Passions
- Photographie
- Dessin au crayon
- Univers visuel néon`,
  projets: `Musée néon | Ce musée virtuel en 3D | | https://musee-neon.netlify.app/
Mes photos et dessins exposés dans un musée néon que l'on visite en ligne.

LZG Paris | Portfolio graphique | | https://lzgparis.webflow.io/
Mon portfolio de photographies et de créations graphiques.

Néoguet | Application anti-arnaques | | https://neoguet.netlify.app/
L'appli néon qui aide à repérer et déjouer les arnaques en ligne.

Fort Énigma | Jeu d'énigmes | | https://fort-enigma.netlify.app/
Un jeu d'aventure et d'énigmes dans une forteresse.

Neon Sandbox Pro | Création de modules email | |
Mon outil pour concevoir des modules email HubSpot (HubL).`,
  formation: "",
  portes: { parcours: "", missions: "", projets: "" },
  contact: { email: "", linkedin: "https://www.linkedin.com/in/thomas-champeau-481baba9/", instagram: "https://www.instagram.com/thomas_lzg/", kofi: "https://ko-fi.com/thomaslzg75", site: "https://lzgparis.webflow.io/" },
};
const IMG = (v: unknown) => (typeof v === "string" && /^(\/api\/image\/[A-Za-z0-9._%-]+|oeuvres\/[a-z0-9-]+\.(webp|jpe?g|png))$/.test(v) ? v : "");
export function cleanCV(b: any): CV {
  const c = b?.contact ?? {}, p = b?.portes ?? {};
  const email = String(c.email ?? "").trim();
  return {
    actif: b?.actif !== false,
    nom: clip(b?.nom, 80).trim() || CV0.nom,
    accroche: clip(b?.accroche, 140).trim(),
    parcours: clip(b?.parcours, 6000), missions: clip(b?.missions ?? "", 6000), competences: clip(b?.competences, 4000), projets: clip(b?.projets, 4000), formation: clip(b?.formation, 3000),
    portes: { parcours: IMG(p.parcours), missions: IMG(p.missions), projets: IMG(p.projets) },
    contact: { email: /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(email) ? email : "", linkedin: url(c.linkedin), instagram: url(c.instagram), kofi: url(c.kofi), site: url(c.site) },
  };
}
export async function getCV(): Promise<CV> {
  const v = await store().get("cv", { type: "json" }).catch(() => null);
  return v ? cleanCV(v) : CV0;
}
export async function setCV(b: unknown) { const c = cleanCV(b); await store().setJSON("cv", c); return c; }

// Messages de la salle Contact
export type Message = { id: string; nom: string; email: string; texte: string; date: string };
const msgs = () => getStore({ name: "messages", consistency: "strong" });
export async function listMessages(): Promise<Message[]> {
  const { blobs } = await msgs().list();
  const out = await Promise.all(blobs.map((b) => msgs().get(b.key, { type: "json" }).catch(() => null)));
  return (out.filter(Boolean) as Message[]).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 200);
}
export async function addMessage(m: Omit<Message, "id" | "date">) {
  const id = new Date().toISOString().replace(/[:.]/g, "-") + "-" + crypto.randomUUID().slice(0, 8);
  const msg = { id, date: new Date().toISOString(), ...m };
  await msgs().setJSON(id, msg);
  return msg;
}
export async function deleteMessage(id: string) { if (/^[0-9TZ-]{20,40}-[0-9a-f]{8}$/.test(id)) await msgs().delete(id); }

// Mesure de l'aile CV : visites par salle et visites express, par mois
const stats = () => getStore({ name: "cv-stats", consistency: "strong" });
const MOIS = () => new Date().toISOString().slice(0, 7);
export async function countCV(ev: string) {
  if (!/^(salle:cv-[a-z]{3,20}|express:(debut|fin)|lien)$/.test(ev)) return;
  const k = MOIS(), cur = ((await stats().get(k, { type: "json" }).catch(() => null)) as Record<string, number>) ?? {};
  cur[ev] = (cur[ev] ?? 0) + 1;
  await stats().setJSON(k, cur);
}
export async function getCVStats() {
  const now = new Date(), prev = new Date(now.getFullYear(), now.getMonth() - 1, 15).toISOString().slice(0, 7);
  const get = async (k: string) => ((await stats().get(k, { type: "json" }).catch(() => null)) as Record<string, number>) ?? {};
  return { mois: MOIS(), cur: await get(MOIS()), prev: await get(prev), moisPrec: prev };
}
