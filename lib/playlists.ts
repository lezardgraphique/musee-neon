// Playlists nommées : des sélections de morceaux que l'artiste garde pour les recharger quand il veut (ex. « Noël »)
import { getStore } from "@netlify/blobs";
import { cleanPlaylist } from "./decor.js";

export type Playlist = { nom: string } & ReturnType<typeof cleanPlaylist>;
const clip = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

export function cleanPlaylists(list: any): Playlist[] {
  const seen = new Set<string>();
  return (Array.isArray(list) ? list : [])
    .map((p: any) => ({ nom: clip(p?.nom, 40), ...cleanPlaylist(p) }))
    .filter((p: Playlist) => {
      const k = p.nom.toLowerCase();
      // Un nom est obligatoire et unique ; une playlist sans aucun morceau ni lien n'est pas gardée
      if (!p.nom || seen.has(k) || (!p.pistes.length && !p.lien)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 30);
}

const store = () => getStore("reglages");
export async function getPlaylists(): Promise<Playlist[]> {
  const l = await store().get("playlists", { type: "json" }).catch(() => null);
  return l ? cleanPlaylists(l) : [];
}
export async function setPlaylists(list: unknown): Promise<Playlist[]> {
  const clean = cleanPlaylists(list);
  await store().setJSON("playlists", clean);
  return clean;
}
