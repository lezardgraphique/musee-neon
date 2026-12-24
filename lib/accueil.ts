// Réglages « vrai musée » gardés dans Netlify Blobs : par œuvre (phare, vitrine, esquisse, audioguide),
// et pour l'accueil (vernissage en direct, boutique)
import { getStore } from "@netlify/blobs";

const store = () => getStore("reglages");
const clip = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
export const IMG_OK = (v: unknown) =>
  typeof v === "string" && /^(\/api\/image\/[A-Za-z0-9._%-]+|oeuvres\/[a-z0-9-]+\.(webp|jpe?g|png))$/.test(v);
export const AUDIO_KEY = /^audio-[a-z0-9-]+\.(webm|mp3|m4a|ogg|wav)$/;
export const ART_KEY = /^a[0-9]{1,9}$/;

export type Extra = { phare: boolean; vitrine: boolean; geante: boolean; esquisse: string; audio: string };
const cleanExtra = (e: any): Extra => ({
  phare: e?.phare === true,
  vitrine: e?.vitrine === true,
  geante: e?.geante === true,
  esquisse: IMG_OK(e?.esquisse) ? String(e.esquisse) : "",
  audio: AUDIO_KEY.test(String(e?.audio ?? "")) ? String(e.audio) : "",
});

export async function getExtras(): Promise<Record<string, Extra>> {
  const v = (await store().get("extras", { type: "json" }).catch(() => null)) as any;
  const out: Record<string, Extra> = {};
  if (v && typeof v === "object") for (const [k, e] of Object.entries(v)) if (ART_KEY.test(k)) out[k] = cleanExtra(e);
  return out;
}
export async function setExtra(key: string, patch: Partial<Extra>) {
  const all = await getExtras();
  const next = cleanExtra({ ...(all[key] ?? {}), ...patch });
  if (!next.phare && !next.vitrine && !next.geante && !next.esquisse && !next.audio) delete all[key];
  else all[key] = next;
  await store().setJSON("extras", all);
  return next;
}

export type Article = { titre: string; prix: string; lien: string; image: string };
export type Accueil = { vernissage: { titre: string; debut: string; duree: number } | null; boutique: Article[]; personnel: string; holo: boolean; parole: boolean };
// Style du personnel : photo réaliste (personnes qui n'existent pas), illustré néon, ou dessiné au crayon
export const PERSONNEL = ["photo", "illustre", "dessin", "panda"];
export const ACCUEIL0: Accueil = {
  vernissage: null,
  boutique: [{ titre: "Soutenir l'artiste", prix: "Pourboire libre", lien: "https://ko-fi.com/thomaslzg75", image: "" }],
  personnel: "photo",
  holo: true,
  parole: true,
};
const urlOk = (v: unknown) => {
  try {
    const u = new URL(String(v ?? ""));
    return u.protocol === "https:" ? u.href.slice(0, 300) : "";
  } catch {
    return "";
  }
};
export function cleanAccueil(b: any): Accueil {
  const v = b?.vernissage;
  const debut = v && !isNaN(Date.parse(String(v.debut))) ? new Date(String(v.debut)).toISOString() : "";
  return {
    vernissage: debut ? { titre: clip(v.titre, 80) || "Vernissage", debut, duree: Math.max(0.5, Math.min(12, Number(v.duree) || 2)) } : null,
    boutique: (Array.isArray(b?.boutique) ? b.boutique : [])
      .slice(0, 12)
      .map((a: any) => ({ titre: clip(a?.titre, 60), prix: clip(a?.prix, 30), lien: urlOk(a?.lien), image: IMG_OK(a?.image) ? String(a.image) : "" }))
      .filter((a: Article) => a.titre && a.lien),
    personnel: PERSONNEL.includes(b?.personnel) ? b.personnel : "photo",
    // Pandas en hologramme (petits glitchs) et pandas qui parlent quand on les touche : activés par défaut
    holo: b?.holo !== false,
    parole: b?.parole !== false,
  };
}
export async function getAccueil(): Promise<Accueil> {
  const v = await store().get("accueil", { type: "json" }).catch(() => null);
  return v ? cleanAccueil(v) : ACCUEIL0;
}
export async function setAccueil(b: unknown) {
  const c = cleanAccueil(b);
  await store().setJSON("accueil", c);
  return c;
}
