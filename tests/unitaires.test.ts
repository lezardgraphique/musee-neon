// Tests unitaires du Musée néon : validation des données envoyées par l'admin et par les visiteurs.
// Lancement : npm test (Node intégré, sans framework)
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanDecor, cleanPlaylist, DECOR0, publicDecor } from "../lib/decor.js";
import { cleanAccueil, IMG_OK, AUDIO_KEY, ART_KEY } from "../lib/accueil.js";
import { cleanCV, CV0 } from "../lib/cv.js";
import { clip, clipText, wingOf, sha256, CLE_ADMIN, EMAIL } from "../lib/http.js";
import { cleanSig, decodePng, overlaps } from "../lib/signatures.js";
import { cleanTextes } from "../lib/textes.js";
import { cleanEcran } from "../lib/ecran.js";
import { slug, cleanDate, PORTE_OK } from "../lib/salles.js";

test("décor : valeurs par défaut quand rien n'est envoyé", () => {
  const d = cleanDecor({});
  assert.equal(d.sol, DECOR0.sol);
  assert.equal(d.affiche, "");
  assert.deepEqual(d.accessoires, []);
  assert.equal(d.cvDeco, true);
});

test("décor : images acceptées seulement depuis le musée", () => {
  assert.equal(cleanDecor({ affiche: "/api/image/a12.webp" }).affiche, "/api/image/a12.webp");
  assert.equal(cleanDecor({ affiche: "https://pirate.example/x.png" }).affiche, "");
  assert.equal(cleanDecor({ murImage: "javascript:alert(1)" }).murImage, "");
  assert.equal(IMG_OK("oeuvres/mon-dessin.jpg"), true);
  assert.equal(IMG_OK("../secret.png"), false);
});

test("décor : accessoires bornés et nettoyés", () => {
  const acc = Array.from({ length: 20 }, () => ({ t: "totem", x: 500, p: -9, rot: 999, taille: 9999, texte: "<b>NÉON</b>", couleur: "rouge" }));
  const d = cleanDecor({ accessoires: [...acc, { t: "fusée" }] });
  assert.equal(d.accessoires.length, 12, "12 accessoires au maximum");
  const a = d.accessoires[0];
  assert.equal(a.x, 100); assert.equal(a.p, 0); assert.equal(a.rot, 180); assert.equal(a.taille, 200);
  assert.equal(a.texte, "bNÉON/b", "pas de balises HTML");
  assert.equal(a.couleur, "#ff2d95", "couleur invalide remplacée");
  assert.ok(!d.accessoires.some((x: any) => x.t === "fusée"), "type inconnu refusé");
});

test("décor : accessoires des salles CV et décor par défaut", () => {
  const d = cleanDecor({ accCV: { parcours: [{ t: "plante" }], inconnue: [{ t: "banc" }] }, cvDeco: false });
  assert.equal(d.accCV.parcours.length, 1);
  assert.deepEqual(d.accCV.missions, []);
  assert.ok(!("inconnue" in d.accCV));
  assert.equal(d.cvDeco, false);
});

test("playlist : 60 morceaux au maximum, clés audio vérifiées", () => {
  const p = cleanPlaylist({ pistes: Array.from({ length: 80 }, (_, i) => ({ key: `audio-${i}.mp3`, titre: "T" + i })) });
  assert.equal(p.pistes.length, 60);
  assert.equal(AUDIO_KEY.test("audio-abc.mp3"), true);
  assert.equal(AUDIO_KEY.test("../../etc/passwd"), false);
});

test("accueil : hologramme et parole activés par défaut", () => {
  const a = cleanAccueil({});
  assert.equal(a.holo, true); assert.equal(a.parole, true);
  assert.equal(cleanAccueil({ holo: false }).holo, false);
  assert.equal(cleanAccueil({ personnel: "robot" }).personnel, "photo");
  assert.equal(ART_KEY.test("a123"), true); assert.equal(ART_KEY.test("a12;drop"), false);
});

test("CV : champs texte bornés, sans perdre la structure", () => {
  const c = cleanCV({ ...CV0, accroche: "x".repeat(5000) });
  assert.ok(c.accroche.length <= 300);
  assert.equal(typeof c.parcours, "string");
});

test("outils : clip, wingOf, e-mail", () => {
  assert.equal(clip("  a   b  ", 10), "a b");
  assert.equal(clip("abcdef", 3), "abc");
  assert.equal(clipText("a\r\nb", 10), "a\nb");
  assert.equal(wingOf("Dessin"), "Dessin"); assert.equal(wingOf("autre"), "Photographie");
  assert.equal(EMAIL.test("thomas@exemple.fr"), true); assert.equal(EMAIL.test("pas un email"), false);
});

test("accès sans connexion : clé et empreinte", async () => {
  const h = await sha256("abc");
  assert.equal(h, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(CLE_ADMIN.test(h), true);
  assert.equal(CLE_ADMIN.test("trop-court"), false);
});

test("signatures : contenu validé, image PNG reconnue, chevauchement détecté", () => {
  assert.equal(cleanSig({}), null, "signature vide refusée");
  assert.equal(decodePng("pas une image"), null);
  const sig: any = { espace: "hall", mur: "gauche", p: 50, y: 50, id: "x", date: "", ok: true };
  assert.equal(overlaps({ espace: "hall", mur: "gauche", p: 50.5, y: 50.2 }, sig), true);
  assert.equal(overlaps({ espace: "hall", mur: "gauche", p: 52, y: 50 }, sig), false, "à 2 m, pas de chevauchement");
  assert.equal(overlaps({ espace: "galerie", mur: "gauche", p: 50, y: 50 }, sig), false);
});

test("textes muraux et écran du hall : entrées invalides écartées", () => {
  assert.ok(Array.isArray(cleanTextes("n'importe quoi")));
  const e = cleanEcran({ liens: [{ titre: "OK", url: "https://lzgparis.webflow.io" }, { titre: "KO", url: "javascript:alert(1)" }] });
  assert.ok(!e.liens.some((l) => l.url.startsWith("javascript:")), "lien javascript refusé");
});

test("salles : identifiants, dates et images de porte", () => {
  const s = slug("Black & White !", new Set(["black-white"]));
  assert.match(s, /^[a-z0-9-]+$/); assert.notEqual(s, "black-white", "identifiant unique");
  assert.equal(cleanDate("2026-12-28"), "2026-12-28"); assert.equal(cleanDate("demain"), "");
  assert.equal(PORTE_OK("oeuvres/porte.webp"), true); assert.equal(PORTE_OK("http://x/y.png"), false);
});

test("playlist : téléchargement seulement si l'artiste l'active", () => {
  assert.equal(cleanPlaylist({}).telecharger, false);
  assert.equal(cleanPlaylist({ telecharger: true }).telecharger, true);
});

test("playlist : uniquement les morceaux importés par l'artiste, aucune musique extérieure", () => {
  const p = cleanPlaylist({ pistes: [{ key: "audio-a.mp3", titre: "Le mien" }, { audius: "abc123", titre: "Extérieur" }] });
  assert.deepEqual(p.pistes, [{ key: "audio-a.mp3", titre: "Le mien", droits: false }]);
});

test("playlist : ambiance composée automatique par défaut, thèmes connus seulement", () => {
  assert.equal(cleanPlaylist({}).theme, "auto");
  assert.equal(cleanPlaylist({ theme: "jazz" }).theme, "jazz");
  assert.equal(cleanPlaylist({ theme: "lien" }).theme, "lien");
  assert.equal(cleanPlaylist({ theme: "pirate" }).theme, "auto");
});

test("néons : réglés selon l'ambiance de la salle par défaut", () => {
  assert.equal(cleanDecor({}).neonMusique, "auto");
  assert.equal(cleanDecor({ neonMusique: "off" }).neonMusique, "off");
});

test("droits : seuls les morceaux attestés sont envoyés aux visiteurs", () => {
  const d = cleanDecor({ playlist: { pistes: [{ key: "audio-a.mp3", titre: "À moi", droits: true }, { key: "audio-b.mp3", titre: "Chanson commerciale" }] } });
  assert.deepEqual(publicDecor(d).playlist.pistes.map((x: any) => x.key), ["audio-a.mp3"]);
  assert.equal(d.playlist.pistes.length, 2, "l'artiste garde ses fichiers dans l'admin");
});
