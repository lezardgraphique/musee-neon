import type { UserLoginEvent, UserSignupEvent } from "@netlify/functions";
import { isAdminEmail } from "../../lib/roles.js";

// Rôles attribués automatiquement : « admin » pour l'artiste, « visiteur » pour tous les autres.
// La confirmation de l'adresse par e-mail reste obligatoire, personne ne peut donc se faire passer pour l'artiste.
function withRole(user: UserSignupEvent["user"]) {
  const app = (user.appMetadata ?? {}) as Record<string, unknown>;
  const current = Array.isArray(app.roles) ? (app.roles as string[]) : [];
  const role = isAdminEmail(user.email) ? "admin" : "visiteur";
  if (current.includes(role)) return undefined;
  return { user: { ...user, appMetadata: { ...app, roles: [...current.filter((r) => r !== "visiteur"), role] } } };
}

export default {
  userSignup(event: UserSignupEvent) {
    return withRole(event.user);
  },
  userLogin(event: UserLoginEvent) {
    return withRole(event.user);
  },
};
