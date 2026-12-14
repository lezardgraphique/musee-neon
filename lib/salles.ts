// Salles du musée : nom, ordre et décor propre à chacune. Le hall d'accueil garde le décor « decor » d'origine.
import { getStore } from "@netlify/blobs";
import { cleanDecor, getDecor, type Decor } from "./decor.js";

export type Salle = { id: string; nom: string; decor: Decor; porte?: string; intro?: { titre: string; texte: string }; debut?: string; fin?: string };
// Texte de salle (titre d'exposition, introduction) et dates d'une exposition temporaire (AAAA-MM-JJ)
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const cleanIntro = (v: any) => ({ titre: clip(v?.titre, 80), texte: String(v?.texte ?? "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 700) });
export const cleanDate = (v: unknown) => (DATE.test(String(v ?? "")) ? String(v) : "");
// Habillage de la porte de la salle (dans le hall) : une image servie par le site
export const PORTE_OK = (v: unknown) => typeof v === "string" && /^(\/api\/image\/[A-Za-z0-9._%-]+|oeuvres\/[a-z0-9-]+\.(webp|jpe?g|png))$/.test(v);
export const MAX_SALLES = 12;
export const SALLE_ID = /^[a-z0-9-]{1,40}$/;

const store = () => getStore("reglages");
const clip = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

export function slug(nom: string, taken: Set<string>) {
  const base =
    nom
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 30) || "salle";
  let id = base, k = 2;
  while (taken.has(id)) id = `${base}-${k++}`;
  return id;
}

// Sans salle enregistrée, le musée a une seule salle « Galerie » qui reprend le décor actuel
export async function getSalles(): Promise<Salle[]> {
  const v = await store().get("salles", { type: "json" }).catch(() => null);
  const list = Array.isArray(v)
    ? v
        .filter((s: any) => s && SALLE_ID.test(String(s.id)))
        .map((s: any) => ({ id: String(s.id), nom: clip(s.nom, 40) || "Salle", decor: cleanDecor(s.decor), porte: PORTE_OK(s.porte) ? String(s.porte) : "", intro: cleanIntro(s.intro), debut: cleanDate(s.debut), fin: cleanDate(s.fin) }))
    : [];
  return list.length ? list : [{ id: "galerie", nom: "Galerie", decor: await getDecor() }];
}

export async function setSalles(list: Salle[]) {
  await store().setJSON("salles", list.slice(0, MAX_SALLES));
}
