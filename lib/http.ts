import { getUser } from "@netlify/identity";
import { getStore } from "@netlify/blobs";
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
// Ou un appareil de confiance : clé aléatoire gardée dans ce navigateur (en-tête « x-cle-admin »),
// créée par l'artiste une fois connectée ; seule son empreinte SHA-256 est conservée, et elle se retire à tout moment.
export const CLE_ADMIN = /^[a-f0-9]{64}$/;
export const sha256 = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
export async function requireAdmin(req: Request) {
  const cle = String(req.headers.get("x-cle-admin") ?? "").toLowerCase();
  if (CLE_ADMIN.test(cle)) {
    if (!sameOrigin(req)) return { error: json({ error: "Origine refusée" }, 403) };
    const h = await sha256(cle);
    const md = await getStore({ name: "admin-cles", consistency: "strong" }).getMetadata(h).catch(() => null);
    if (md) return { user: { email: "", roles: ["admin"] } as any, appareil: h, nom: String(md.metadata?.nom ?? "") };
    return { error: json({ error: "Cet appareil n'est plus autorisé : connectez-vous." }, 401) };
  }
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

// Limitation des abus : les compteurs IP du store « limites » portent leur date dans leur nom
// (portrait-AAAA-MM-JJ-ip, contact-AAAA-MM-JJTHH-ip) et ne servent que dans leur fenêtre
// temporelle. On supprime occasionnellement ceux de plus de 48 h pour borner la conservation
// des adresses IP (RGPD, art. 5(1)(e)) — la politique de confidentialité l'annonce.
export async function purgeLimites() {
  if (Math.random() >= 0.02) return;
  try {
    const lim = getStore({ name: "limites", consistency: "strong" });
    const { blobs } = await lim.list();
    const now = Date.now();
    await Promise.all(
      blobs.map((b) => {
        const m = /^(?:portrait|contact|avis)-(\d{4}-\d{2}-\d{2})(?:T(\d{2}))?-/.exec(b.key);
        if (!m) return null;
        const t = Date.parse(`${m[1]}T${m[2] ?? "00"}:00:00Z`);
        return now - t > 48 * 3600 * 1000 ? lim.delete(b.key).catch(() => {}) : null;
      }),
    );
  } catch {}
}
