// Test de charge de la fiche produit sur le serveur de TEST (VPS). Mode d'emploi : README.md.
// Une « page vue » = HTML + RPC de la fiche + réglages et audios + image principale + enregistrement de la visite.
// N'appelle ni paiement, ni e-mail, ni pixel publicitaire. Seule écriture : table shop_visits,
// avec un session_id préfixé « loadtest- » (nettoyage : cleanup.sql).
import http from 'k6/http';
import exec from 'k6/execution';
import { Counter, Rate } from 'k6/metrics';

const FRONT = (__ENV.FRONT_URL || 'https://test.ecomfy.cloud').replace(/\/$/, '');
const API = (__ENV.API_URL || 'https://supabase.ecomfy.cloud').replace(/\/$/, '');
const ANON = __ENV.ANON_KEY;

// Garde-fou : seuls le serveur de test et un simulateur local sont acceptés. La prod est refusée.
const ALLOWED = ['test.ecomfy.cloud', 'supabase.ecomfy.cloud', 'localhost', '127.0.0.1', 'host.docker.internal'];
for (const url of [FRONT, API]) {
  const m = url.match(/^https?:\/\/([^/:?#]+)/);
  if (!m || ALLOWED.indexOf(m[1]) === -1) throw new Error(`Cible refusée : ${url}`);
}
if (!ANON) throw new Error('ANON_KEY manquante (clé publique du VPS).');

const MODE = __ENV.MODE || 'smoke';
const IMAGES = __ENV.IMAGES !== '0';
const RAMP = Number(__ENV.RAMP || (MODE === 'smoke' ? 5 : 15)); // secondes de montée vers le palier
const HOLD = Number(__ENV.HOLD || (MODE === 'smoke' ? 30 : 75)); // secondes de palier mesuré
const RATES = (__ENV.RATES || (MODE === 'smoke' ? '1' : '2,5,10,20,30,45,60,80,100')).split(',').map(Number);
if (RATES.some((r) => !(r >= 1 && r <= 150))) throw new Error('RATES : valeurs entre 1 et 150 pages vues par seconde.');

// Hypothèses du rapport, pour convertir le résultat en comptes.
const PEAK_FACTOR = 4;
const SECONDS_PER_MONTH = 30 * 24 * 3600;
const VISITS_AVERAGE = 280;
const VISITS_TODAY = 2800;

const bad = new Rate('bad');
const pages = new Counter('pages');

const thresholds = {
  // Arrêt automatique du test.
  bad: [{ threshold: 'rate<0.05', abortOnFail: true, delayAbortEval: '30s' }],
  'http_req_duration{kind:rpc}': [{ threshold: 'p(95)<3000', abortOnFail: true, delayAbortEval: '30s' }],
  'http_req_duration{kind:visit}': [{ threshold: 'p(95)<3000', abortOnFail: true, delayAbortEval: '30s' }],
};
// Seuils toujours vrais : ils obligent k6 à calculer les mesures palier par palier.
for (const r of RATES) {
  for (const kind of ['html', 'rpc', 'image', 'visit']) {
    thresholds[`http_req_duration{step:r${r},kind:${kind}}`] = ['p(95)<3600000'];
  }
  thresholds[`bad{step:r${r}}`] = ['rate<=1'];
  thresholds[`pages{step:r${r}}`] = ['count>=0'];
}
// Décomposition du temps de réponse : distingue le réseau/la machine de test (attente et ouverture de connexion)
// de la réponse du serveur.
for (const kind of ['html', 'rpc', 'visit']) {
  for (const part of ['blocked', 'connecting', 'tls_handshaking', 'waiting']) {
    thresholds[`http_req_${part}{kind:${kind}}`] = ['p(95)<3600000'];
  }
}

const stages = [];
for (const r of RATES) {
  stages.push({ target: r, duration: `${RAMP}s` });
  stages.push({ target: r, duration: `${HOLD}s` });
}

export const options = {
  userAgent: 'ecomfy-loadtest (Mobile)',
  scenarios: {
    storefront: {
      executor: 'ramping-arrival-rate',
      startRate: 1,
      timeUnit: '1s',
      // Peu d'utilisateurs préparés : k6 les fait tourner à tour de rôle, et un utilisateur resté inactif plus de
      // quelques secondes perd sa connexion (chaque page rouvrirait alors une connexion sécurisée, ce qui fausse
      // le test). k6 en ajoute seulement quand le rythme l'exige, jusqu'à maxVUs.
      preAllocatedVUs: 10,
      maxVUs: MODE === 'smoke' ? 20 : 500,
      stages,
      gracefulStop: '15s',
    },
  },
  thresholds,
};

const AUTH = { apikey: ANON, Authorization: `Bearer ${ANON}`, Origin: FRONT };
const JSON_HEADERS = Object.assign({ 'Content-Type': 'application/json' }, AUTH);

function rpcRequest(page, tags) {
  return http.post(
    `${API}/rest/v1/rpc/get_public_product_page`,
    JSON.stringify({ p_shop_slug: page.shop, p_product_slug: page.product }),
    { headers: JSON_HEADERS, tags, timeout: '10s' },
  );
}

// L'image est toujours demandée au serveur testé, même si l'adresse enregistrée en base pointe ailleurs (prod).
function imageUrl(stored) {
  const marker = '/storage/v1/object/public/';
  const at = (stored || '').indexOf(marker);
  if (at === -1) return null;
  const path = stored.slice(at + marker.length).split('?')[0];
  return `${API}/storage/v1/render/image/public/${path}?width=800&quality=75&resize=contain`;
}

export function setup() {
  const get = (path) => {
    const res = http.get(`${API}/rest/v1/${path}`, { headers: AUTH, tags: { kind: 'setup' } });
    if (res.status !== 200) throw new Error(`Préparation impossible : ${path} -> HTTP ${res.status}`);
    return res.json();
  };
  const shops = {};
  let missingImages = 0;
  for (const s of get('shops_public?select=id,slug&limit=500')) shops[s.id] = s.slug;
  const list = [];
  for (const p of get('products?select=id,slug,shop_id&is_published=eq.true&limit=200')) {
    if (list.length >= 40) break;
    if (!p.slug || !shops[p.shop_id]) continue;
    const page = { shop: shops[p.shop_id], product: p.slug };
    const res = rpcRequest(page, { kind: 'setup' });
    const body = res.status === 200 ? res.json() : null;
    if (!body || !body.shop || !body.product) continue;
    const images = (body.product.product_images || []).slice().sort((a, b) => Number(b.is_primary) - Number(a.is_primary));
    page.shopId = body.shop.id;
    page.productId = body.product.id;
    page.image = images.length ? imageUrl(images[0].image_url) : null;
    // Une image absente du serveur de test (copie de la prod incomplète) fausserait le résultat : on l'écarte.
    if (IMAGES && page.image) {
      const probe = http.get(page.image, { headers: { Accept: 'image/webp,image/*' }, responseType: 'none', tags: { kind: 'setup' }, timeout: '10s' });
      if (probe.status !== 200) { missingImages++; page.image = null; }
    }
    list.push(page);
  }
  if (!list.length) throw new Error('Aucune fiche produit publique trouvée sur le serveur.');
  console.log(`${list.length} fiches produit utilisées, ${list.filter((p) => p.image).length} avec image` +
    (missingImages ? ` (${missingImages} image(s) absente(s) du serveur, ignorée(s)).` : '.'));
  return { list, run: String(Date.now()) };
}

function currentStep() {
  const elapsed = (Date.now() - exec.scenario.startTime) / 1000;
  const index = Math.floor(elapsed / (RAMP + HOLD));
  if (index >= RATES.length || elapsed % (RAMP + HOLD) < RAMP) return 'ramp';
  return `r${RATES[index]}`;
}

let logged = 0; // échecs affichés par utilisateur virtuel (2 au plus), pour comprendre sans inonder l'écran

export default function (data) {
  const step = currentStep();
  const page = data.list[Math.floor(Math.random() * data.list.length)];
  const path = `/shop/${encodeURIComponent(page.shop)}/p/${encodeURIComponent(page.product)}`;
  const tags = (kind) => ({ kind, step, name: kind });
  let ok = true;
  const check = (label, res, passed) => {
    if (passed === undefined) passed = res.status === 200;
    if (passed) return;
    ok = false;
    if (logged < 2) {
      logged++;
      console.warn(`Échec ${label} : HTTP ${res.status} ${res.error || ''} ${String(res.body || '').slice(0, 120)} (${page.shop}/${page.product})`);
    }
  };

  check('html', http.get(`${FRONT}${path}`, { tags: tags('html'), timeout: '10s' }));
  check('fiche', rpcRequest(page, tags('rpc')));

  const id = encodeURIComponent(page.productId);
  const extras = http.batch([
    ['GET', `${API}/rest/v1/product_theme_settings?select=*&product_id=eq.${id}`, null, { headers: AUTH, tags: tags('extra'), timeout: '10s' }],
    ['GET', `${API}/rest/v1/product_audios?select=*&product_id=eq.${id}&is_active=eq.true`, null, { headers: AUTH, tags: tags('extra'), timeout: '10s' }],
  ]);
  check('réglages', extras[0]);
  check('audios', extras[1]);

  if (IMAGES && page.image) {
    check('image', http.get(page.image, { headers: { Accept: 'image/webp,image/*' }, responseType: 'none', tags: tags('image'), timeout: '10s' }));
  }

  const visit = http.post(
    `${API}/functions/v1/track-shop-visit`,
    JSON.stringify({
      shop_id: page.shopId,
      product_id: page.productId,
      session_id: `loadtest-${data.run}-${exec.scenario.iterationInTest}`,
      referrer: '',
      page_path: path,
      url_search: '',
    }),
    { headers: JSON_HEADERS, tags: tags('visit'), timeout: '10s' },
  );
  check('visite', visit, visit.status === 200 && String(visit.body).indexOf('"success":true') !== -1);

  bad.add(!ok, { step });
  pages.add(1, { step });
}

export function handleSummary(data) {
  const value = (metric, field) => {
    const m = data.metrics[metric];
    return m && m.values[field] !== undefined ? m.values[field] : null;
  };
  const ms = (v) => (v === null || v === 0 ? '-' : `${Math.round(v)} ms`);
  const lines = ['', `RÉSULTAT (${MODE}${IMAGES ? '' : ', SANS images'})`, '',
    'Palier   Réalisé  Échecs   p95 HTML  p95 fiche  p95 image  p95 visite  Verdict'];
  const steps = [];
  let capacity = 0;
  let stillPassing = true;

  for (const r of RATES) {
    const count = value(`pages{step:r${r}}`, 'count') || 0;
    if (!count) { stillPassing = false; continue; }
    const achieved = count / HOLD;
    const errors = value(`bad{step:r${r}}`, 'rate') || 0;
    const p95 = {};
    for (const kind of ['html', 'rpc', 'image', 'visit']) p95[kind] = value(`http_req_duration{step:r${r},kind:${kind}}`, 'p(95)');
    const passed = errors < 0.01 && p95.rpc < 1500 && p95.visit < 1500 && achieved >= r * 0.9;
    if (passed && stillPassing) capacity = r; else stillPassing = false;
    steps.push({ target: r, pages: count, achieved, errors, p95, passed });
    lines.push([
      `${r}/s`.padEnd(9), `${achieved.toFixed(1)}/s`.padEnd(9), `${(errors * 100).toFixed(1)} %`.padEnd(9),
      ms(p95.html).padEnd(10), ms(p95.rpc).padEnd(11), ms(p95.image).padEnd(11), ms(p95.visit).padEnd(12),
      passed ? 'OK' : (count < 20 ? `INCOMPLET (${count} pages)` : 'DÉPASSÉ'),
    ].join(''));
  }

  // Décomposition des temps (95 % des requêtes sous cette valeur), tous paliers confondus.
  const breakdown = [];
  for (const [kind, label] of [['html', 'HTML'], ['rpc', 'fiche'], ['visit', 'visite']]) {
    const waiting = value(`http_req_waiting{kind:${kind}}`, 'p(95)');
    if (waiting === null) continue;
    const blocked = value(`http_req_blocked{kind:${kind}}`, 'p(95)') || 0;
    const connect = (value(`http_req_connecting{kind:${kind}}`, 'p(95)') || 0) + (value(`http_req_tls_handshaking{kind:${kind}}`, 'p(95)') || 0);
    breakdown.push(`${label.padEnd(8)}${ms(blocked).padEnd(14)}${ms(connect).padEnd(16)}${ms(waiting)}`);
  }
  if (breakdown.length) {
    lines.push('', 'Temps par requête (p95)',
      `${'Requête'.padEnd(8)}${'Attente'.padEnd(14)}${'Connexion+TLS'.padEnd(16)}Réponse du serveur`, ...breakdown);
  }

  const monthly = (capacity / PEAK_FACTOR) * SECONDS_PER_MONTH;
  lines.push('');
  if (MODE === 'smoke') {
    lines.push('Mode vérification : aucune capacité à déduire.');
  } else if (!capacity) {
    lines.push('Aucun palier réussi : voir les échecs et les temps de réponse.');
  } else {
    const reached = capacity === RATES[RATES.length - 1];
    lines.push(`Pointe tenue : ${capacity} pages vues/s${reached ? ' (limite non atteinte)' : ''}`);
    lines.push(`Visites par mois (pointe = ${PEAK_FACTOR} x moyenne) : ${(monthly / 1e6).toFixed(1)} millions`);
    lines.push(`Comptes à activité moyenne (${VISITS_AVERAGE} visites/mois) : ${Math.round(monthly / VISITS_AVERAGE)}`);
    lines.push(`Comptes à activité actuelle (${VISITS_TODAY} visites/mois) : ${Math.round(monthly / VISITS_TODAY)}`);
    lines.push('Capacité processeur/réponse seulement : le disque et les fichiers JavaScript ne sont pas mesurés.');
  }
  const dropped = value('dropped_iterations', 'count');
  if (dropped) lines.push(`Pages non lancées par la machine de test ou en attente du serveur : ${dropped}`);
  const received = value('data_received', 'rate');
  if (received) lines.push(`Débit moyen reçu : ${((received * 8) / 1e6).toFixed(1)} Mbit/s (le comparer à votre connexion)`);
  lines.push('');

  return {
    stdout: lines.join('\n'),
    'loadtest-result.json': JSON.stringify({ mode: MODE, images: IMAGES, capacity, steps }, null, 2),
  };
}
