// Écran du musée : les autres sites de l'artiste, présentés en diaporama au fond de la salle
import { getStore } from "@netlify/blobs";

// Un élément de l'écran : un lien, une image, un bloc de texte (annonce) ou un contenu externe intégré (vidéo, widget…)
export type TypeElement = "lien" | "image" | "texte" | "embed";
export const TYPES_ELEMENT: TypeElement[] = ["lien", "image", "texte", "embed"];
export type Lien = { type?: TypeElement; titre: string; url: string; texte: string; body?: string; visuel?: string };
// Visuel d'un lien : vide (pictogramme néon choisi selon le site), « picto:<nom> », ou une image du musée
export const PICTOS = ["palette", "chateau", "bouclier", "appareil", "crayon", "tasse", "globe"];
const visuelOk = (v: unknown) => { const s = String(v ?? ""); return (s.startsWith("picto:") && PICTOS.includes(s.slice(6))) || /^(\/api\/image\/[A-Za-z0-9._%-]+|oeuvres\/[a-z0-9-]+\.(webp|jpe?g|png))$/.test(s) ? s : ""; };
export type Ecran = { titre: string; liens: Lien[] };

export const ECRAN0: Ecran = {
  titre: "Mes autres univers",
  liens: [
    { titre: "LZG Paris", url: "https://lzgparis.webflow.io", texte: "Mon portfolio graphique." },
    { titre: "Fort Énigma", url: "https://fort-enigma.netlify.app", texte: "Un jeu d'énigmes dans une forteresse." },
    { titre: "Néoguet", url: "https://neoguet.netlify.app", texte: "L'appli néon qui déjoue les arnaques." },
    { titre: "Instagram", url: "https://www.instagram.com/thomas_lzg/", texte: "Mes photos au jour le jour." },
    { titre: "Behance", url: "https://www.behance.net/lzgonline", texte: "Mes projets graphiques." },
    { titre: "Ko-fi", url: "https://ko-fi.com/thomaslzg75", texte: "Me soutenir d'un café." },
  ],
};

const clip = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
// Texte long (annonce) : on garde les retours à la ligne
const clipBody = (v: unknown, n: number) => String(v ?? "").replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, n);
const urlOk = (v: unknown) => {
  try {
    const u = new URL(String(v ?? "").trim());
    return (u.protocol === "https:" || u.protocol === "http:") && u.href.length <= 300 ? u.href : "";
  } catch {
    return "";
  }
};

export function cleanEcran(e: any): Ecran {
  e = e && typeof e === "object" ? e : {};
  const liens = (Array.isArray(e.liens) ? e.liens : [])
    .map((l: any) => {
      const type: TypeElement = TYPES_ELEMENT.includes(l?.type) ? l.type : "lien";
      return { type, titre: clip(l?.titre, 40), url: urlOk(l?.url), texte: clip(l?.texte, 90), body: clipBody(l?.body, 400), visuel: visuelOk(l?.visuel) };
    })
    .filter((l: Lien) => {
      if (!l.titre) return false;
      if (l.type === "texte") return !!l.body;
      if (l.type === "image") return !!l.visuel;
      return !!l.url; // lien ou contenu externe intégré
    })
    .slice(0, 12);
  return { titre: clip(e.titre, 40) || ECRAN0.titre, liens };
}

const store = () => getStore("reglages");
export async function getEcran(): Promise<Ecran> {
  const e = await store().get("ecran", { type: "json" }).catch(() => null);
  return e ? cleanEcran(e) : ECRAN0;
}
export async function setEcran(e: unknown): Promise<Ecran> {
  const clean = cleanEcran(e);
  await store().setJSON("ecran", clean);
  return clean;
}
