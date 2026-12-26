import { pgTable, text, real, integer, serial, boolean, timestamp, index, primaryKey } from "drizzle-orm/pg-core";

// Une ligne par visite (un onglet ouvert sur le musée)
export const visitors = pgTable(
  "visitors",
  {
    id: text().primaryKey(),
    x: real().notNull().default(0),
    z: real().notNull().default(0),
    yaw: real().notNull().default(0),
    art: integer().notNull().default(-1),
    // Espace où se trouve le visiteur : "" pour le hall d'accueil, sinon l'identifiant de la salle
    room: text().notNull().default(""),
    // Compte Netlify Identity du visiteur, s'il est connecté (pour afficher son portrait)
    userId: text("user_id"),
    // Visiteur sans compte qui a créé son portrait : jeton aléatoire gardé par son navigateur
    anon: text(),
    // Faux pour les sessions de l'artiste : ses visites ne comptent pas dans le compteur du musée
    counted: boolean("counted").notNull().default(true),
    firstSeen: timestamp("first_seen", { withTimezone: true }).notNull().defaultNow(),
    lastSeen: timestamp("last_seen", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("visitors_last_seen_idx").on(t.lastSeen), index("visitors_first_seen_idx").on(t.firstSeen)],
);

// Œuvres ajoutées depuis l'espace admin (image stockée dans Netlify Blobs)
export const artworks = pgTable(
  "artworks",
  {
    id: serial().primaryKey(),
    title: text().notNull(),
    wing: text().notNull().default("Photographie"),
    technique: text().notNull().default(""),
    description: text().notNull().default(""),
    imageKey: text("image_key").notNull(),
    aspect: real().notNull().default(1),
    position: integer().notNull().default(0),
    // Salle du musée où l'œuvre est accrochée (identifiant de salle ; vide = première salle)
    salle: text().notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("artworks_wing_position_idx").on(t.wing, t.position)],
);

// Réglages du musée (une seule ligne, id = 1)
export const museum = pgTable("museum", {
  id: integer().primaryKey(),
  places: integer().notNull().default(5),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Avis des visiteurs : invisibles tant qu'ils ne sont pas approuvés
export const comments = pgTable(
  "comments",
  {
    id: serial().primaryKey(),
    artKey: text("art_key").notNull(),
    artTitle: text("art_title").notNull().default(""),
    name: text().notNull().default(""),
    rating: integer().notNull(),
    body: text().notNull().default(""),
    approved: boolean().notNull().default(false),
    // Compte Netlify Identity de l'auteur (avis signés)
    userId: text("user_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("comments_art_key_idx").on(t.artKey, t.approved), index("comments_approved_idx").on(t.approved, t.createdAt)],
);

// Œuvres favorites des visiteurs connectés
export const favorites = pgTable(
  "favorites",
  {
    userId: text("user_id").notNull(),
    artKey: text("art_key").notNull(),
    artTitle: text("art_title").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.artKey] })],
);

// Profil public des visiteurs connectés : portrait photoréaliste généré par IA (image dans Netlify Blobs)
export const profiles = pgTable("profiles", {
  userId: text("user_id").primaryKey(),
  avatarKey: text("avatar_key"),
  genDay: text("gen_day").notNull().default(""),
  genCount: integer("gen_count").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Comptes venus au musée (vu seulement par l'artiste dans son espace)
export const guests = pgTable(
  "guests",
  {
    userId: text("user_id").primaryKey(),
    name: text().notNull().default(""),
    email: text().notNull().default(""),
    visits: integer().notNull().default(1),
    firstVisit: timestamp("first_visit", { withTimezone: true }).notNull().defaultNow(),
    lastVisit: timestamp("last_visit", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("guests_last_visit_idx").on(t.lastVisit)],
);

// Livre d'or : messages des visiteurs à l'artiste (lus seulement par elle)
export const guestbook = pgTable(
  "guestbook",
  {
    id: serial().primaryKey(),
    userId: text("user_id"),
    name: text().notNull().default(""),
    body: text().notNull(),
    seen: boolean().notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("guestbook_created_at_idx").on(t.createdAt)],
);

// Journal des visites : une ligne par visite (onglet ouvert), avec le nom du compte s'il est connecté.
// Consulté par l'artiste seule ; aucune adresse IP n'est enregistrée.
export const visitLog = pgTable(
  "visit_log",
  {
    id: serial().primaryKey(),
    sessionId: text("session_id").notNull().unique(),
    userId: text("user_id"),
    name: text().notNull().default(""),
    device: text().notNull().default(""),
    // Approximation géographique ajoutée au journal, effacée après 30 jours
    city: text().notNull().default(""),
    country: text().notNull().default(""),
    // Parcours discret : espaces traversés et œuvres regardées (identifiants), sans donnée personnelle
    rooms: text().notNull().default(""),
    seen: text().notNull().default(""),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeen: timestamp("last_seen", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("visit_log_started_idx").on(t.startedAt), index("visit_log_user_idx").on(t.userId)],
);
