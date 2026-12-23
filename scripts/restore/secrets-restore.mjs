// Remet sur le VPS ce que contient secrets.enc, sans écrire de valeur en clair sur le disque du poste.
//
//   node scripts/restore/secrets-restore.mjs check <secrets.enc>
//   node scripts/restore/secrets-restore.mjs vault <secrets.enc>      env VPS_DB_URL, VPS_INTERNAL_URL (défaut http://api-gw:8000)
//   node scripts/restore/secrets-restore.mjs cron <extras.json>       env VPS_DB_URL
//   node scripts/restore/secrets-restore.mjs edge-env <secrets.enc>   écrit functions.env sur la SORTIE STANDARD (à envoyer par ssh)
//   node scripts/restore/secrets-restore.mjs auth-show <secrets.enc>  réglages Auth du cloud et secrets citant supabase.co, SANS aucune valeur secrète
// Tous : BACKUP_PASSPHRASE (secrets.enc seulement).
// REPETITION=1 : secrets du Vault remplacés par une valeur factice, tâches cron recréées inactives.
import { spawnSync } from 'node:child_process'
import { createDecipheriv, scryptSync } from 'node:crypto'
import { readFileSync } from 'node:fs'

const [mode, file] = process.argv.slice(2)
const { BACKUP_PASSPHRASE, VPS_DB_URL, VPS_INTERNAL_URL = 'http://api-gw:8000', REPETITION } = process.env
if (!['check', 'vault', 'cron', 'edge-env', 'auth-show'].includes(mode) || !file) throw new Error('Usage : secrets-restore.mjs check|vault|cron|edge-env|auth-show <fichier>')

// Même format que scripts/backup/secrets.mjs (ECOMFY1 + sel + IV + tag + données, AES-256-GCM, scrypt).
function decrypt(buf) {
  if (!BACKUP_PASSPHRASE) throw new Error('BACKUP_PASSPHRASE requis')
  if (buf.subarray(0, 7).toString() !== 'ECOMFY1') throw new Error('Format inconnu')
  const key = scryptSync(BACKUP_PASSPHRASE, buf.subarray(7, 23), 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
  const d = createDecipheriv('aes-256-gcm', key, buf.subarray(23, 35))
  d.setAuthTag(buf.subarray(35, 51))
  try { return Buffer.concat([d.update(buf.subarray(51)), d.final()]).toString('utf8') }
  catch { throw new Error('Phrase de passe incorrecte ou fichier abîmé') }
}

function psql(sql) {
  if (!VPS_DB_URL) throw new Error('VPS_DB_URL requis')
  if (!/@(127\.0\.0\.1|localhost):\d+\//.test(VPS_DB_URL) || /supabase\.(co|com)/.test(VPS_DB_URL)) throw new Error('VPS_DB_URL doit passer par le tunnel local')
  const r = spawnSync('psql', ['-X', '-w', '-v', 'ON_ERROR_STOP=1', '-At', '-f', '-', VPS_DB_URL], { input: sql, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`psql : ${(r.stderr || '').slice(-600)}`)
  return r.stdout
}
const lit = (s) => `'${String(s).replace(/'/g, "''")}'` // littéral SQL

if (mode === 'check') {
  const r = JSON.parse(decrypt(readFileSync(file)))
  const got = r.edge_secrets ?? {}
  const missing = r.edge_secret_names.filter((n) => !got[n])
  console.log(`Projet ${r.project_ref}, sauvegarde du ${r.created_at}`)
  console.log(`Vault : ${r.vault.length} (${r.vault.map((v) => v.name).join(', ')})`)
  console.log(`Edge Functions : ${r.edge_secret_names.length} secrets, ${r.edge_secret_names.length - missing.length} valeurs présentes`)
  if (missing.length) console.log(`  SANS VALEUR (à saisir à la main) : ${missing.join(', ')}`)
} else if (mode === 'auth-show') {
  // Lecture seule, rien de secret à l'écran : pour préparer le .env de la pile du VPS.
  const r = JSON.parse(decrypt(readFileSync(file)))
  const a = r.config?.['config/auth']
  if (!a || a.erreur) throw new Error(`Réglages Auth absents de la sauvegarde (${a?.erreur ?? 'pas de jeton'})`)
  const secret = /pass|secret|key|token|private/i
  const keys = Object.keys(a).filter((k) => /^(site_url|uri_allow_list|jwt_exp|disable_signup|mailer_|smtp_|external_(email|phone|google|anonymous)|hook_|sms_provider|security_|rate_limit_email)/.test(k)).sort()
  for (const k of keys) {
    const v = a[k]
    if (v === null || v === '' || v === undefined) continue
    if (secret.test(k) && typeof v === 'string') console.log(`${k} = <présent, ${v.length} car.${/\*{3,}/.test(v) ? ', MASQUÉ par Supabase' : ''}>`)
    else console.log(`${k} = ${typeof v === 'string' && v.length > 160 && k !== 'uri_allow_list' ? v.slice(0, 160) + '…' : JSON.stringify(v)}`)
  }
  const cites = Object.entries(r.edge_secrets ?? {}).filter(([, v]) => /supabase\.co/.test(String(v))).map(([k]) => k)
  console.log(`Secrets des Edge Functions citant supabase.co : ${cites.length ? cites.join(', ') : 'aucun'}`)
} else if (mode === 'vault') {
  const r = JSON.parse(decrypt(readFileSync(file)))
  const stmts = ['delete from vault.secrets;']
  for (const v of r.vault) {
    // supabase_project_url du cloud n'a aucun sens sur le VPS : adresse interne de la passerelle.
    const value = v.name === 'supabase_project_url' ? VPS_INTERNAL_URL : REPETITION && v.secret ? 'factice-repetition' : v.secret
    if (!value) { console.error(`  vide, ignoré : ${v.name}`); continue }
    stmts.push(`select vault.create_secret(${lit(value)}, ${lit(v.name)}, ${lit(v.description ?? '')});`)
  }
  psql(stmts.join('\n'))
  console.log(`Vault : ${r.vault.length} secrets recréés${REPETITION ? ', valeurs FACTICES' : ''} (supabase_project_url = ${VPS_INTERNAL_URL})`)
} else if (mode === 'cron') {
  // extras.json : sortie de « supabase db query -o json » ; on cherche l'objet « snapshot » où qu'il soit.
  const find = (o) => (o && typeof o === 'object' ? (o.snapshot ?? Object.values(o).map(find).find(Boolean)) : null)
  let snap = find(JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')))
  if (typeof snap === 'string') snap = JSON.parse(snap)
  if (!snap?.cron_jobs) throw new Error('cron_jobs introuvable dans extras.json')
  // Une seule transaction : aucune tâche ne peut se lancer avant d'être désactivée.
  const stmts = ['begin;', 'select cron.unschedule(jobid) from cron.job;']
  const warn = []
  for (const j of snap.cron_jobs) {
    if (/supabase\.co/.test(j.command)) warn.push(`${j.jobname ?? j.jobid} : la commande contient une adresse supabase.co`)
    stmts.push(j.jobname
      ? `select cron.schedule(${lit(j.jobname)}, ${lit(j.schedule)}, ${lit(j.command)});`
      : `select cron.schedule(${lit(j.schedule)}, ${lit(j.command)});`)
    // alter_job et non UPDATE : le rôle postgres n'a pas le droit d'écrire dans cron.job.
    if (j.active === false || REPETITION) stmts.push(`select cron.alter_job(jobid, active := false) from cron.job where ${j.jobname ? `jobname = ${lit(j.jobname)}` : `command = ${lit(j.command)}`};`)
  }
  stmts.push('commit;')
  psql(stmts.join('\n'))
  console.log(`Cron : ${snap.cron_jobs.length} tâches recréées${REPETITION ? ', toutes INACTIVES' : ''}`)
  for (const w of warn) console.log(`  A VERIFIER : ${w}`)
} else {
  const r = JSON.parse(decrypt(readFileSync(file)))
  const vals = r.edge_secrets
  if (!vals) throw new Error('Les valeurs des secrets des Edge Functions ne sont pas dans la sauvegarde (relancer backup-prod.ps1 -WithEdgeSecrets)')
  const lines = []
  for (const [k, v] of Object.entries(vals)) {
    if (k.startsWith('SUPABASE_')) continue            // fournis par la pile du VPS (URL, clés, base)
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) { console.error(`nom de variable invalide, ignoré : ${k}`); continue }
    if (/[\r\n]/.test(v)) { console.error(`valeur multiligne ignorée : ${k}`); continue }
    // Docker Compose interprète les env_file (espaces, #, guillemets, $VAR) : entre apostrophes, la valeur est littérale.
    if (v.includes("'")) { console.error(`valeur avec apostrophe, à saisir à la main : ${k}`); continue }
    lines.push(`${k}='${v}'`)
  }
  const cron = r.vault.find((v) => v.name === 'cron_secret')?.secret
  if (cron && vals.CRON_SECRET && cron !== vals.CRON_SECRET) console.error('ATTENTION : CRON_SECRET des fonctions différent du cron_secret du Vault')
  process.stdout.write(lines.join('\n') + '\n')
  console.error(`functions.env : ${lines.length} variables (SUPABASE_* exclues)`)
}
