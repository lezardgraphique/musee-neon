// Signatures des visiteurs sur les murs du musée (hors tableaux), gardées dans Netlify Blobs.
// Chaque signature : une fiche « s/<id> » et son dessin « i/<id> » (PNG, traits blancs sur fond transparent).
import { getStore } from "@netlify/blobs";

export const store = () => getStore({ name: "signatures", consistency: "strong" });

export type Signature = {
  id: string;
  espace: string; // "" pour le hall, sinon l'identifiant de la salle
  mur: "g" | "d" | "f"; // mur gauche, droit ou du fond
  p: number; // position le long du mur (mètres)
  y: number; // hauteur du centre (mètres)
  couleur: string;
  nom: string;
  date: string;
  ok: boolean; // publiée (validée par l'artiste ou publication directe)
};

export const COULEURS = ["#ff2d95", "#22e4ff", "#b46bff", "#ffd23f", "#3dff9a", "#ffffff"];
const clip = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

export function cleanSig(b: any): Omit<Signature, "id" | "date" | "ok"> | null {
  const espace = String(b?.espace ?? "");
  if (!/^[a-z0-9-]{0,60}$/.test(espace)) return null;
  const mur = ["g", "d", "f"].includes(b?.mur) ? b.mur : null;
  const p = Number(b?.p), y = Number(b?.y);
  if (!mur || !Number.isFinite(p) || !Number.isFinite(y) || Math.abs(p) > 400 || y < 0.6 || y > 2.7) return null;
  return {
    espace,
    mur,
    p: Math.round(p * 100) / 100,
    y: Math.round(y * 100) / 100,
    couleur: COULEURS.includes(b?.couleur) ? b.couleur : COULEURS[0],
    nom: clip(b?.nom, 40),
  };
}

// Dessin : PNG en data URL, 150 Ko au plus, 800 × 400 px au plus
export function decodePng(v: unknown): Uint8Array | null {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(v ?? ""));
  if (!m || m[1].length > 205000) return null;
  const bin = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bin.length < 33 || sig.some((x, i) => bin[i] !== x)) return null;
  const dv = new DataView(bin.buffer);
  const w = dv.getUint32(16), h = dv.getUint32(20);
  if (!w || !h || w > 800 || h > 400) return null;
  return bin;
}

export async function listSigs(): Promise<Signature[]> {
  const s = store();
  const { blobs } = await s.list({ prefix: "s/" });
  const all = await Promise.all(blobs.map((b) => s.get(b.key, { type: "json" }).catch(() => null)));
  return (all.filter(Boolean) as Signature[]).sort((a, b) => a.date.localeCompare(b.date));
}

// Deux signatures ne se chevauchent pas sur un même mur
export const overlaps = (a: { espace: string; mur: string; p: number; y: number }, b: Signature) =>
  a.espace === b.espace && a.mur === b.mur && Math.abs(a.p - b.p) < 0.85 && Math.abs(a.y - b.y) < 0.5;

export async function addSig(meta: Signature, png: Uint8Array) {
  const s = store();
  await s.set("i/" + meta.id, png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) as ArrayBuffer);
  await s.setJSON("s/" + meta.id, meta);
}
export async function setSigOk(id: string, ok: boolean) {
  const s = store();
  const m = (await s.get("s/" + id, { type: "json" }).catch(() => null)) as Signature | null;
  if (!m) return null;
  m.ok = ok;
  await s.setJSON("s/" + id, m);
  return m;
}
export async function delSig(id: string) {
  const s = store();
  await Promise.all([s.delete("s/" + id), s.delete("i/" + id)]);
}
export const SIG_ID = /^[a-z0-9]{8,24}$/;

export type SigCfg = { on: boolean; moderation: boolean };
export const CFG0: SigCfg = { on: true, moderation: true };
export async function getCfg(): Promise<SigCfg> {
  const v = (await store().get("reglages", { type: "json" }).catch(() => null)) as any;
  return v ? { on: v.on !== false, moderation: v.moderation !== false } : CFG0;
}
export async function setCfg(b: any): Promise<SigCfg> {
  const c = { on: b?.on !== false, moderation: b?.moderation !== false };
  await store().setJSON("reglages", c);
  return c;
}
