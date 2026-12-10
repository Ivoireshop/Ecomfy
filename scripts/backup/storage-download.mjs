// Télécharge tous les buckets et fichiers Storage sur le disque. Lecture seule sur la source.
// Variables : SRC_URL, SRC_KEY (clé service, jamais écrite sur disque), OUT_DIR.
import { createClient } from '@supabase/supabase-js'
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'

const { SRC_URL, SRC_KEY, OUT_DIR } = process.env
if (!SRC_URL || !SRC_KEY || !OUT_DIR) throw new Error('Variables SRC_URL, SRC_KEY et OUT_DIR requises')

const src = createClient(SRC_URL, SRC_KEY, { auth: { persistSession: false } })

async function walk(bucket, prefix = '') {
  const out = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await src.storage.from(bucket).list(prefix, {
      limit: 1000,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    })
    if (error) throw new Error(`list ${bucket}/${prefix}: ${error.message}`)
    for (const it of data) {
      const path = prefix ? `${prefix}/${it.name}` : it.name
      if (it.id === null) out.push(...(await walk(bucket, path)))
      else out.push({ path, size: it.metadata?.size, mime: it.metadata?.mimetype, cache: it.metadata?.cacheControl })
    }
    if (data.length < 1000) break
  }
  return out
}

// Un nom de fichier Storage n'est pas forcément valide sous Windows (caractères interdits, casse, longueur).
// Le fichier est alors rangé sous _renamed/ et le manifeste garde la correspondance.
const used = new Set()
function localName(bucket, path) {
  const parts = path.split('/')
  const unsafe = parts.some((p) => /[<>:"\\|?*\x00-\x1f]|[. ]$|^\.{1,2}$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p) || p === '')
  let local = `${bucket}/${path}`
  if (unsafe || local.length > 180 || used.has(local.toLowerCase())) {
    local = `${bucket}/_renamed/${createHash('sha1').update(path).digest('hex')}${extname(path).replace(/[^.\w]/g, '')}`
  }
  used.add(local.toLowerCase())
  return local
}

async function pool(items, n, fn) {
  let i = 0
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < items.length) await fn(items[i++])
    }),
  )
}

const { data: buckets, error: bErr } = await src.storage.listBuckets()
if (bErr) throw bErr

const manifest = { source: SRC_URL, buckets: [] }
let ok = 0
const failures = []

for (const b of buckets) {
  const files = await walk(b.id)
  console.log(`[${b.id}] ${files.length} fichiers (public=${b.public})`)
  for (const f of files) f.local = localName(b.id, f.path)
  await pool(files, 5, async (f) => {
    try {
      const { data: blob, error } = await src.storage.from(b.id).download(f.path)
      if (error) throw error
      const bytes = Buffer.from(await blob.arrayBuffer())
      if (f.size !== undefined && bytes.length !== f.size) throw new Error(`taille ${bytes.length} au lieu de ${f.size}`)
      const target = join(OUT_DIR, f.local)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, bytes)
      f.sha256 = createHash('sha256').update(bytes).digest('hex')
      ok++
    } catch (e) {
      failures.push(`${b.id}/${f.path}\t${e.message ?? e}`)
    }
  })
  manifest.buckets.push({
    id: b.id,
    public: b.public,
    file_size_limit: b.file_size_limit ?? null,
    allowed_mime_types: b.allowed_mime_types ?? null,
    files,
  })
}

mkdirSync(OUT_DIR, { recursive: true })
writeFileSync(join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2))
if (failures.length) writeFileSync(join(OUT_DIR, 'echecs.log'), failures.join('\n') + '\n')
console.log(`Storage : ${ok} fichiers téléchargés, ${failures.length} échecs`)
process.exit(failures.length ? 2 : 0)
