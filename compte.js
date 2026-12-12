// Comptes du musée (Netlify Identity), partagé par l'accueil et l'espace artiste.
// La bibliothèque pose des cookies de session qui disparaissent à la fermeture du navigateur :
// on les rend persistants (1 an) et on renouvelle le jeton dès qu'il expire, pour rester connecté.
import * as id from 'https://esm.sh/@netlify/identity@2.0.1';
export * from 'https://esm.sh/@netlify/identity@2.0.1';

const YEAR = 365 * 24 * 3600;
const readCookie = n => { const m = document.cookie.match('(?:^|; )' + n + '=([^;]*)'); return m ? decodeURIComponent(m[1]) : null; };
const writeCookie = (n, v) => { document.cookie = `${n}=${encodeURIComponent(v)}; path=/; max-age=${YEAR}; secure; samesite=lax`; };
function stored() { try { return JSON.parse(localStorage.getItem('gotrue.user') || 'null')?.token || null; } catch { return null; } }

// Recopie la session (cookie actuel, sinon celle gardée dans le navigateur) dans des cookies durables
function keep() {
  const t = stored();
  const jwt = readCookie('nf_jwt') || t?.access_token, ref = readCookie('nf_refresh') || t?.refresh_token;
  if (!t && !readCookie('nf_jwt')) return;
  if (jwt) writeCookie('nf_jwt', jwt);
  if (ref) writeCookie('nf_refresh', ref);
}
keep();
id.onAuthChange(ev => { if (ev !== 'logout') keep(); });

// Empreinte de l'adresse de l'artiste (affichage seulement : le serveur vérifie lui-même)
const ADMIN_HASHES = ['2a33bcafbaba9c7178fe1990dfb0324fa3cd6df9ce0de012479eace6276edb06'];
async function sha(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
export async function isAdmin(user) {
  if (!user) return false;
  if (user.roles?.includes('admin')) return true;
  try { return ADMIN_HASHES.includes(await sha(String(user.email || '').trim().toLowerCase())); } catch { return false; }
}

// Utilisateur courant, avec un jeton valide (renouvelé si besoin)
export async function currentUser() {
  let user = null;
  try { user = await id.getUser(); } catch { return null; }
  if (!user) return null;
  try { await id.refreshSession(); keep(); } catch {}
  try { return await id.getUser(); } catch { return user; }
}

// Réessaie une fois après renouvellement du jeton si le serveur répond 401
export async function authFetch(url, opts = {}) {
  let r = await fetch(url, { credentials: 'same-origin', ...opts });
  if (r.status === 401) {
    try { if (await id.refreshSession()) { keep(); r = await fetch(url, { credentials: 'same-origin', ...opts }); } } catch {}
  }
  return r;
}

export function authMessage(err) {
  if (err instanceof id.MissingIdentityError) return 'La connexion n\'est pas disponible sur ce site.';
  if (err instanceof id.AuthError) {
    const m = String(err.message || '');
    if (/not confirmed/i.test(m)) return 'Adresse pas encore confirmée : cliquez sur le lien reçu par e-mail (pensez à regarder dans les indésirables).';
    if (err.status === 401 || err.status === 400) return 'E-mail ou mot de passe incorrect.';
    if (err.status === 403) return 'Les inscriptions sont fermées pour le moment.';
    if (err.status === 422) return /registered|exists/i.test(m) ? 'Un compte existe déjà avec cette adresse : connectez-vous.' : 'Mot de passe trop court (6 caractères minimum) ou adresse invalide.';
    if (err.status === 429) return 'Un e-mail vient déjà d\'être envoyé. Vérifiez votre boîte (et les indésirables) ou réessayez dans quelques minutes.';
    return m || 'Une erreur est survenue.';
  }
  return err?.message || 'Une erreur est survenue.';
}
