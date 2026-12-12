import { getUser } from "@netlify/identity";

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(data, { status, headers: { "cache-control": "no-store", ...headers } });

export const clip = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
export const clipText = (v: unknown, max: number) => String(v ?? "").replace(/\r\n?/g, "\n").trim().slice(0, max);

export const WINGS = ["Photographie", "Dessin"] as const;
export const wingOf = (v: unknown) => (v === "Dessin" ? "Dessin" : "Photographie");

// Seuls les comptes Netlify Identity (inscription sur invitation uniquement) peuvent administrer.
// Les requêtes qui modifient quelque chose doivent venir du site lui-même (protection CSRF).
export async function requireAdmin(req: Request) {
  if (req.method !== "GET") {
    const origin = req.headers.get("origin");
    if (!origin || origin !== new URL(req.url).origin) return { error: json({ error: "Origine refusée" }, 403) };
  }
  const user = await getUser();
  if (!user) return { error: json({ error: "Connexion requise" }, 401) };
  return { user };
}
