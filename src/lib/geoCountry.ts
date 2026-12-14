// Pays du visiteur, déduit de son IP par Apache (mod_maxminddb) : le serveur pose l'en-tête X-Geo-Country sur /geo.txt.
// Aucun service tiers, aucune IP ne quitte le serveur. Toute absence (module non installé, développement local,
// erreur, délai dépassé) renvoie null : l'appelant se rabat sur le fuseau horaire.

const URL = "/geo.txt";
const HEADER = "x-geo-country";
const CACHE_KEY = "ecomfy-geo-country";
const CACHE_MS = 24 * 3600 * 1000;
const TIMEOUT_MS = 1500;

/** Code pays ISO sur deux lettres en majuscules, ou null. « ZZ »/« XX » (inconnu) comptent pour rien. */
export function normalizeCountry(value: string | null | undefined): string | null {
  const code = String(value ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) && code !== "ZZ" && code !== "XX" ? code : null;
}

function readCache(now: number): string | null | undefined {
  try {
    const raw = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "null");
    if (raw && typeof raw.at === "number" && now - raw.at < CACHE_MS) return normalizeCountry(raw.country);
  } catch {
    /* cache illisible : on redemande */
  }
  return undefined;
}

function writeCache(country: string | null, now: number) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ country, at: now }));
  } catch {
    /* stockage indisponible : un appel par page */
  }
}

export async function fetchVisitorCountry(): Promise<string | null> {
  const now = Date.now();
  const cached = readCache(now);
  if (cached !== undefined) return cached;
  try {
    const response = await fetch(URL, { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    const country = response.ok ? normalizeCountry(response.headers.get(HEADER)) : null;
    // Un échec n'est pas mis en cache : le prochain chargement réessaie.
    if (country) writeCache(country, now);
    return country;
  } catch {
    return null;
  }
}
