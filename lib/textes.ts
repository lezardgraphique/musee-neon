// Textes de l'artiste, posés sur des emplacements prévus du hall ou d'une salle (murs du fond et d'entrée)
import { getStore } from "@netlify/blobs";

export const PLACES = ["fond-gauche", "fond-centre", "fond-droite", "entree-gauche", "entree-droite", "cote-gauche-entree", "cote-droite-entree", "cote-gauche-fond", "cote-droite-fond"] as const;
export const STYLES = ["neon", "peint", "grave"] as const;
const OLD: Record<string, string> = { plaque: "grave", elegant: "peint" };
export type Texte = { id: string; espace: string; place: string; texte: string; style: string; couleur: string; taille: number; signature: boolean };

export const TEXTES0: Texte[] = [
  { id: "t1", espace: "", place: "fond-gauche", texte: "Les bons prompts font les bons amis", style: "neon", couleur: "", taille: 1, signature: true },
];

const clip = (v: unknown, n: number) => String(v ?? "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, n);

export function cleanTextes(v: unknown): Texte[] {
  const seen = new Set<string>();
  return (Array.isArray(v) ? v : [])
    .map((t: any, i: number) => ({
      id: /^[a-z0-9]{1,12}$/.test(String(t?.id ?? "")) ? String(t.id) : "t" + (i + 1),
      espace: /^[a-z0-9-]{0,40}$/.test(String(t?.espace ?? "")) ? String(t?.espace ?? "") : "",
      place: (PLACES as readonly string[]).includes(t?.place) ? t.place : "fond-gauche",
      texte: clip(t?.texte, 240),
      style: (STYLES as readonly string[]).includes(OLD[t?.style] ?? t?.style) ? (OLD[t?.style] ?? t.style) : "neon",
      taille: Math.round(Math.min(1.5, Math.max(0.5, Number(t?.taille) || 1)) * 100) / 100,
      couleur: /^#[0-9a-f]{6}$/i.test(String(t?.couleur ?? "")) ? String(t.couleur).toLowerCase() : "",
      signature: t?.signature !== false,
    }))
    .filter((t) => {
      const k = t.espace + "|" + t.place;
      if (!t.texte || seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 30);
}

const store = () => getStore("reglages");
export async function getTextes(): Promise<Texte[]> {
  const v = await store().get("textes", { type: "json" }).catch(() => null);
  return Array.isArray(v) ? cleanTextes(v) : TEXTES0;
}
export async function setTextes(v: unknown): Promise<Texte[]> {
  const list = cleanTextes(v);
  await store().setJSON("textes", list);
  return list;
}
