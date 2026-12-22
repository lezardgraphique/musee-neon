import { sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { guests } from "../db/schema.js";

// Contact laissé volontairement par un visiteur sans compte (formulaire Contact, livre d'or) :
// gardé dans la liste « Visiteurs venus » de l'artiste, une ligne par adresse e-mail.
export async function rememberContact(name: string, email: string) {
  const mail = email.trim().toLowerCase();
  if (!mail) return;
  await db
    .insert(guests)
    .values({ userId: `mail:${mail}`.slice(0, 220), name: name || mail.split("@")[0], email: mail })
    .onConflictDoUpdate({
      target: guests.userId,
      set: {
        ...(name ? { name } : {}),
        visits: sql`${guests.visits} + case when ${guests.lastVisit} < now() - interval '30 minutes' then 1 else 0 end`,
        lastVisit: sql`now()`,
      },
    })
    .catch((e) => console.error("Contact du visiteur", e));
}
