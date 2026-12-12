import { createHash } from "node:crypto";

// Empreinte SHA-256 de l'adresse de l'artiste (le dépôt étant public, l'adresse n'y figure pas en clair).
// La variable d'environnement ADMIN_EMAIL, si elle est définie, permet d'ajouter une autre adresse.
const ADMIN_HASHES = ["2a33bcafbaba9c7178fe1990dfb0324fa3cd6df9ce0de012479eace6276edb06"];

export function isAdminEmail(email?: string | null) {
  const e = String(email ?? "").trim().toLowerCase();
  if (!e) return false;
  const extra = (process.env.ADMIN_EMAIL || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (extra.includes(e)) return true;
  return ADMIN_HASHES.includes(createHash("sha256").update(e).digest("hex"));
}
