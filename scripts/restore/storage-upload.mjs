// Téléverse vers le Storage d'une instance les fichiers d'une sauvegarde faite par scripts/backup/storage-download.mjs.
// Variables : BACKUP_STORAGE_DIR (dossier « storage » de la sauvegarde), DST_URL, DST_KEY (clé service, jamais sur disque), FAIL_LOG.
// Chaque fichier est vérifié (SHA-256 du manifeste) avant l'envoi. Écriture seulement sur la cible.
import { createClient } from '@supabase/supabase-js'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const { BACKUP_STORAGE_DIR, DST_URL, DST_KEY, FAIL_LOG = 'storage-restore-failures.log' } = process.env
if (!BACKUP_STORAGE_DIR || !DST_URL || !DST_KEY) throw new Error('Variables BACKUP_STORAGE_DIR, DST_URL et DST_KEY requises')
if (/supabase\.(co|com)/.test(DST_URL)) throw new Error('La cible est un projet cloud Supabase : abandon')

const manifest = JSON.parse(readFileSync(join(BACKUP_STORAGE_DIR, 'manifest.json'), 'utf8').replace(/^\uFEFF/, ''))
const dst = createClient(DST_URL, DST_KEY, { auth: { persistSession: false } })
writeFileSync(FAIL_LOG, '')

async function pool(items, n, fn) {
  let i = 0
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]) }))
}

let ok = 0
const failures = []
for (const b of manifest.buckets) {
  const opts = {
    public: b.public,
    fileSizeLimit: b.file_size_limit ?? undefined,
    allowedMimeTypes: b.allowed_mime_types ?? undefined,
  }
  const { error: cErr } = await dst.storage.createBucket(b.id, opts)
  if (cErr && !/already exists|duplicate/i.test(cErr.message)) throw new Error(`createBucket ${b.id}: ${cErr.message}`)
  if (cErr) {
    const { error: uErr } = await dst.storage.updateBucket(b.id, opts)
    if (uErr) throw new Error(`updateBucket ${b.id}: ${uErr.message}`)
  }
  console.log(`[${b.id}] ${b.files.length} fichiers (public=${b.public})`)
  await pool(b.files, 5, async (f) => {
    try {
      if (!f.sha256) throw new Error('absent de la sauvegarde (échec au téléchargement)')
      const bytes = readFileSync(join(BACKUP_STORAGE_DIR, f.local))
      if (createHash('sha256').update(bytes).digest('hex') !== f.sha256) throw new Error('empreinte différente : fichier de sauvegarde altéré')
      const age = /max-age=(\d+)/.exec(f.cache ?? '')
      const { error } = await dst.storage.from(b.id).upload(f.path, bytes, {
        upsert: true,
        contentType: f.mime || undefined,
        cacheControl: age ? age[1] : undefined,
      })
      if (error) throw error
      ok++
    } catch (e) {
      failures.push(`${b.id}/${f.path}\t${e.message ?? e}`)
    }
  })
}
if (failures.length) writeFileSync(FAIL_LOG, failures.join('\n') + '\n')
console.log(`Storage : ${ok} fichiers envoyés, ${failures.length} échecs`)
process.exit(failures.length ? 2 : 0)
