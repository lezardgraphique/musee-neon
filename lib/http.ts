import { getUser } from "@netlify/identity";
import { isAdminEmail } from "./roles.js";

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(data, { status, headers: { "cache-control": "no-store", ...headers } });

export const clip = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
export const clipText = (v: unknown, max: number) => String(v ?? "").replace(/\r\n?/g, "\n").trim().slice(0, max);

export const WINGS = ["Photographie", "Dessin"] as const;
export const wingOf = (v: unknown) => (v === "Dessin" ? "Dessin" : "Photographie");

const sameOrigin = (req: Request) => {
  if (req.method === "GET" || req.method === "HEAD") return true;
  const origin = req.headers.get("origin");
  return !!origin && origin === new URL(req.url).origin;
};

export const isAdmin = (user: { email?: string; roles?: string[] } | null) =>
  !!user && (user.roles?.includes("admin") || isAdminEmail(user.email));

// Visiteur connecté (compte Netlify Identity confirmé).
// Les requêtes qui modifient quelque chose doivent venir du site lui-même (protection CSRF).
export async function requireUser(req: Request) {
  if (!sameOrigin(req)) return { error: json({ error: "Origine refusée" }, 403) };
  const user = await getUser();
  if (!user) return { error: json({ error: "Connexion requise" }, 401) };
  return { user };
}

// Seul le compte de l'artiste (rôle « admin ») peut administrer le musée.
export async function requireAdmin(req: Request) {
  const r = await requireUser(req);
  if (r.error) return r;
  if (!isAdmin(r.user)) return { error: json({ error: "Réservé à l'artiste" }, 403) };
  return r;
}

// Visiteur sans compte : jeton aléatoire gardé dans son navigateur (en-tête « x-visiteur »)
export const ANON = /^[a-f0-9]{20,40}$/;
export const anonOf = (req: Request) => {
  const t = String(req.headers.get("x-visiteur") ?? "").toLowerCase();
  return ANON.test(t) ? t : null;
};
export const sameSite = sameOrigin;
export const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;
