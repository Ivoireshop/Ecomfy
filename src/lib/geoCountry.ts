// Pays du visiteur, déduit de son IP par Apache (mod_maxminddb) : le serveur pose l'en-tête X-Geo-Country sur /geo.txt.
// Aucun service tiers, aucune IP ne quitte le serveur. Toute absence (module non installé, développement local,
// erreur, délai dépassé) renvoie null : l'appelant se rabat sur le fuseau horaire.

const URL = "/geo.txt";
const HEADER = "x-geo-country";
const CACHE_KEY = "ecomfy-geo-country";
const TIMEOUT_MS = 1500;

/** Code pays ISO sur deux lettres en majuscules, ou null. « ZZ »/« XX » (inconnu) comptent pour rien. */
export function normalizeCountry(value: string | null | undefined): string | null {
  const code = String(value ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) && code !== "ZZ" && code !== "XX" ? code : null;
}

// Cache de session (sessionStorage) : le pays vaut pour l'onglet ouvert, une nouvelle visite le relit. Un changement
// de pays (déplacement, VPN) n'est ainsi jamais ignoré plus longtemps que la session.
function readCache(): string | null {
  try {
    return normalizeCountry(sessionStorage.getItem(CACHE_KEY));
  } catch {
    return null;
  }
}

function writeCache(country: string) {
  try {
    sessionStorage.setItem(CACHE_KEY, country);
  } catch {
    /* stockage indisponible : un appel par page */
  }
}

export async function fetchVisitorCountry(): Promise<string | null> {
  const cached = readCache();
  if (cached) return cached;
  try {
    const response = await fetch(URL, { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    const country = response.ok ? normalizeCountry(response.headers.get(HEADER)) : null;
    // Un échec n'est pas mis en cache : le prochain chargement réessaie.
    if (country) writeCache(country);
    return country;
  } catch {
    return null;
  }
}
