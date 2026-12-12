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
    // Compte Netlify Identity du visiteur, s'il est connecté (pour afficher son portrait)
    userId: text("user_id"),
    // Compte reconnu pendant cette visite (gardé même après déconnexion, pour le journal de l'artiste)
    accountId: text("account_id"),
    city: text().notNull().default(""),
    country: text().notNull().default(""),
    device: text().notNull().default(""),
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

// Profil public des visiteurs connectés : portrait stylisé généré par IA (image dans Netlify Blobs)
export const profiles = pgTable("profiles", {
  userId: text("user_id").primaryKey(),
  avatarKey: text("avatar_key"),
  genDay: text("gen_day").notNull().default(""),
  genCount: integer("gen_count").notNull().default(0),
  // Apparence du personnage, tirée une fois pour toutes à la première visite du compte
  lookSeed: text("look_seed"),
  name: text().notNull().default(""),
  email: text().notNull().default(""),
  firstVisit: timestamp("first_visit", { withTimezone: true }),
  lastVisit: timestamp("last_visit", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
