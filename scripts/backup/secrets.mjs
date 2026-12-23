// Rassemble les secrets d'un projet Supabase et les écrit CHIFFRÉS (aucun clair sur le disque).
//
//   node scripts/backup/secrets.mjs export <fichier secrets.enc>
//     env : PROJECT_REF, BACKUP_PASSPHRASE, SUPABASE_ACCESS_TOKEN (facultatif : réglages Auth),
//           WITH_EDGE_SECRETS=1 (déploie une fonction TEMPORAIRE sur le projet, seule écriture)
//   node scripts/backup/secrets.mjs check <fichier secrets.enc>        (noms et comptes seulement, aucune valeur)
//   node scripts/backup/secrets.mjs decrypt <fichier secrets.enc>      (affiche TOUT à l'écran, valeurs comprises)
import { spawnSync } from 'node:child_process'
import {
  constants, createCipheriv, createDecipheriv, createHash, generateKeyPairSync, privateDecrypt, randomBytes, scryptSync,
} from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const [mode, file] = process.argv.slice(2)
const { PROJECT_REF, BACKUP_PASSPHRASE, SUPABASE_ACCESS_TOKEN, WITH_EDGE_SECRETS } = process.env

const KDF = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
const keyFrom = (salt) => scryptSync(BACKUP_PASSPHRASE, salt, 32, KDF)

function encrypt(text) {
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', keyFrom(salt), iv)
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()])
  return Buffer.concat([Buffer.from('ECOMFY1'), salt, iv, c.getAuthTag(), data])
}

function decrypt(buf) {
  if (buf.subarray(0, 7).toString() !== 'ECOMFY1') throw new Error('Format inconnu')
  const salt = buf.subarray(7, 23)
  const d = createDecipheriv('aes-256-gcm', keyFrom(salt), buf.subarray(23, 35))
  d.setAuthTag(buf.subarray(35, 51))
  return Buffer.concat([d.update(buf.subarray(51)), d.final()]).toString('utf8')
}

// La CLI est installée par npm (supabase.cmd) : passage par le shell. Les arguments sont fixes ou générés ici.
function supabase(args, { json = false } = {}) {
  const cmd = ['supabase', ...args].map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ')
  const r = spawnSync(cmd, { shell: true, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
  if (r.status !== 0) throw new Error(`supabase ${args.slice(0, 3).join(' ')} : ${r.stderr?.slice(-600)}`)
  return json ? JSON.parse(r.stdout.slice(r.stdout.search(/[[{]/))) : r.stdout
}

// Par l'API de gestion (session « supabase login ») : aucun mot de passe de base nécessaire.
function vaultSecrets() {
  return supabase(
    ['db', 'query', '--linked', '--yes', '--project-ref', PROJECT_REF, '--agent', 'no', '-o', 'json', '--file', join(here, 'vault.sql')],
    { json: true },
  )
}

async function managementConfig() {
  if (!SUPABASE_ACCESS_TOKEN) return null
  const out = {}
  for (const path of ['config/auth', 'postgrest', 'config/storage', 'config/database/postgres']) {
    const r = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/${path}`, {
      headers: { Authorization: `Bearer ${SUPABASE_ACCESS_TOKEN}` },
    })
    out[path] = r.ok ? await r.json() : { erreur: r.status }
  }
  return out
}

async function edgeSecrets(declared) {
  const names = declared.map((s) => s.name)
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 3072,
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  })
  const token = randomBytes(32).toString('hex')
  const slug = `tmp-export-secrets-${randomBytes(6).toString('hex')}`
  const work = mkdtempSync(join(tmpdir(), 'ecomfy-fn-'))
  const dir = join(work, 'supabase', 'functions', slug)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(work, 'supabase', 'config.toml'), `project_id = "export-secrets"\n\n[functions.${slug}]\nverify_jwt = false\n`)
  // La fonction ne répond que chiffré avec notre clé publique, à notre jeton, pendant 10 minutes.
  const source = readFileSync(join(here, 'export-secrets-function.ts'), 'utf8')
    .replace('__PUBLIC_KEY__', publicKey.toString('base64'))
    .replace('__TOKEN_SHA256__', createHash('sha256').update(token).digest('hex'))
    .replace('__EXPIRES_AT__', String(Date.now() + 10 * 60 * 1000))
    .replace('__NAMES__', JSON.stringify(names))
  writeFileSync(join(dir, 'index.ts'), source)

  console.log(`Déploiement de la fonction temporaire ${slug}...`)
  try {
    supabase(['functions', 'deploy', slug, '--project-ref', PROJECT_REF, '--no-verify-jwt', '--use-api', '--workdir', work, '--yes'])
    let res
    for (let attempt = 1; attempt <= 10; attempt++) {
      res = await fetch(`https://${PROJECT_REF}.supabase.co/functions/v1/${slug}`, { method: 'POST', headers: { 'x-export-token': token } })
      if (res.ok) break
      await new Promise((r) => setTimeout(r, 3000))
    }
    if (!res.ok) throw new Error(`La fonction temporaire a répondu ${res.status}`)
    const body = await res.json()
    const aesKey = privateDecrypt(
      { key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
      Buffer.from(body.key, 'base64'),
    )
    const data = Buffer.from(body.data, 'base64')
    const d = createDecipheriv('aes-256-gcm', aesKey, Buffer.from(body.iv, 'base64'))
    d.setAuthTag(data.subarray(data.length - 16))
    const values = JSON.parse(Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]).toString('utf8'))
    // « secrets list » donne l'empreinte SHA-256 de chaque valeur : contrôle que rien n'est faux ou manquant.
    const mismatches = declared.filter((s) => {
      const v = values[s.name]
      return v === undefined || (s.value && createHash('sha256').update(v).digest('hex') !== s.value)
    }).map((s) => s.name)
    return { values, mismatches }
  } finally {
    try {
      supabase(['functions', 'delete', slug, '--project-ref', PROJECT_REF, '--yes'])
    } catch (e) {
      console.error(e.message)
    }
    rmSync(work, { recursive: true, force: true })
    const still = supabase(['functions', 'list', '--project-ref', PROJECT_REF, '-o', 'json'], { json: true })
      .some((f) => (f.slug ?? f.name) === slug)
    if (still) console.error(`!!! LA FONCTION ${slug} EXISTE ENCORE : la supprimer dans le tableau de bord.`)
    else console.log('Fonction temporaire supprimée (vérifié).')
  }
}

if (!file || !['export', 'check', 'decrypt'].includes(mode)) throw new Error('Usage : secrets.mjs export|check|decrypt <fichier>')
if (!BACKUP_PASSPHRASE || BACKUP_PASSPHRASE.length < 12) throw new Error('BACKUP_PASSPHRASE : 12 caractères au minimum')

if (mode === 'decrypt') {
  process.stdout.write(decrypt(readFileSync(file)) + '\n')
} else if (mode === 'check') {
  let r
  try {
    r = JSON.parse(decrypt(readFileSync(file)))
  } catch {
    console.error('Impossible d\'ouvrir : phrase de passe incorrecte ou fichier abîmé.')
    process.exit(1)
  }
  const got = r.edge_secrets ?? {}
  const missing = r.edge_secret_names.filter((n) => !got[n])
  console.log(`Projet ${r.project_ref}, sauvegarde du ${r.created_at}`)
  console.log(`Clés API : ${r.api_keys.length}`)
  console.log(`Vault : ${r.vault.length} secrets -> ${r.vault.map((v) => `${v.name}${v.secret ? '' : ' (VIDE)'}`).join(', ')}`)
  console.log(`Edge Functions : ${r.edge_secret_names.length} secrets déclarés, ${r.edge_secret_names.length - missing.length} valeurs présentes`)
  console.log(`  noms : ${r.edge_secret_names.join(', ')}`)
  if (missing.length) console.log(`  SANS VALEUR : ${missing.join(', ')}`)
  console.log(`Réglages Auth et API : ${r.config ? Object.entries(r.config).map(([k, v]) => `${k} ${v?.erreur ? `ECHEC ${v.erreur}` : 'ok'}`).join(', ') : 'non récupérés (pas de jeton)'}`)
} else {
  if (!PROJECT_REF) throw new Error('PROJECT_REF requis')
  const declared = supabase(['secrets', 'list', '--project-ref', PROJECT_REF, '-o', 'json'], { json: true })
  const result = {
    project_ref: PROJECT_REF,
    created_at: new Date().toISOString(),
    api_keys: supabase(['projects', 'api-keys', '--project-ref', PROJECT_REF, '--reveal', '-o', 'json'], { json: true }),
    vault: vaultSecrets(),
    config: await managementConfig(),
    edge_secret_names: declared.map((s) => s.name),
    edge_secrets: null,
  }
  // Première écriture avant la fonction temporaire : si elle échoue, le reste est déjà sauvé.
  writeFileSync(file, encrypt(JSON.stringify(result, null, 2)))
  let mismatches = []
  if (WITH_EDGE_SECRETS === '1') {
    const edge = await edgeSecrets(declared)
    result.edge_secrets = edge.values
    mismatches = edge.mismatches
    writeFileSync(file, encrypt(JSON.stringify(result, null, 2)))
  }
  JSON.parse(decrypt(readFileSync(file))) // relecture de contrôle
  console.log(`Vault : ${result.vault.length} secrets`)
  console.log(`Edge Functions : ${declared.length} secrets déclarés, ${result.edge_secrets ? `${Object.keys(result.edge_secrets).length} valeurs récupérées` : 'valeurs NON récupérées'}`)
  if (mismatches.length) console.log(`A VERIFIER (absent ou empreinte différente) : ${mismatches.join(', ')}`)
  console.log(`Réglages Auth et API : ${result.config ? 'récupérés' : 'NON récupérés (pas de jeton)'}`)
}
