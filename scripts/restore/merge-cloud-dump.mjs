// Fusion d'une sauvegarde complète (scripts/backup-prod.ps1) avec un dump de cluster fourni par Supabase (pg_dumpall .gz).
// Sortie : un dossier au format de la sauvegarde complète, lisible par scripts/restore-backup-to-vps.ps1, où
//   - les DONNÉES (blocs COPY et setval de db/data.sql) viennent du dump Supabase, plus récent ;
//   - tout le reste (structure, Storage, secrets.enc, extras.json hors comptes de lignes) vient de la sauvegarde complète.
// Refuse si une table de data.sql manque dans le dump ou si ses colonnes diffèrent (structure changée entre les deux).
//
// Usage : node scripts/restore/merge-cloud-dump.mjs <dossier sauvegarde> <dump .gz> <dossier de sortie>
// Le dossier de sortie ne doit pas exister. Les fichiers Storage sont copiés (pas de lien).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';

const [backupDir, dumpGz, outDir] = process.argv.slice(2);
if (!backupDir || !dumpGz || !outDir) { console.error('Usage : merge-cloud-dump.mjs <sauvegarde> <dump.gz> <sortie>'); process.exit(2); }
if (fs.existsSync(outDir)) { console.error(`Sortie déjà présente : ${outDir}`); process.exit(2); }

const norm = (s) => s.replace(/"/g, '');
const copyRe = /^COPY (\S+) \((.*)\) FROM stdin;$/;
const setvalRe = /^SELECT pg_catalog\.setval\('([^']+)', (\d+), (true|false)\);$/;

// ---------- 1. Index du dump Supabase : un fichier par table (dans un dossier temporaire de la sortie) ----------
const tmp = path.join(outDir, '.cloud-tables');
fs.mkdirSync(tmp, { recursive: true });
const cloud = new Map();      // table -> { cols, file, rows }
const cloudSetval = new Map(); // séquence -> ligne setval
let db = null;
const finished = [];
{
  const rl = readline.createInterface({ input: fs.createReadStream(dumpGz).pipe(zlib.createGunzip()), crlfDelay: Infinity });
  let cur = null, ws = null;
  for await (const line of rl) {
    if (line.startsWith('\\connect ')) { db = line.slice(9).trim(); continue; }
    if (db !== 'postgres') continue;
    if (cur) {
      if (line === '\\.') { ws.end(); cur = null; continue; }
      ws.write(line + '\n'); cloud.get(cur).rows++;
      continue;
    }
    const m = copyRe.exec(line);
    if (m) {
      cur = norm(m[1]);
      if (cloud.has(cur)) throw new Error(`Table en double dans le dump : ${cur}`);
      const file = path.join(tmp, cloud.size + '.copy');
      cloud.set(cur, { cols: norm(m[2]), file, rows: 0 });
      ws = fs.createWriteStream(file);
      finished.push(new Promise((r, j) => { ws.on('finish', r); ws.on('error', j); }));
      continue;
    }
    const s = setvalRe.exec(line);
    if (s) cloudSetval.set(norm(s[1]), line);
  }
  if (ws && cur) throw new Error(`Dump tronqué dans ${cur}`);
}
await Promise.all(finished);
console.log(`Dump Supabase : ${cloud.size} tables, ${cloudSetval.size} séquences`);

// ---------- 2. Copie de la sauvegarde complète (sauf data.sql et extras.json) ----------
const copyTree = (src, dst) => {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyTree(s, d); else fs.copyFileSync(s, d);
  }
};
for (const e of fs.readdirSync(backupDir, { withFileTypes: true })) {
  if (e.name === 'db') continue;
  const s = path.join(backupDir, e.name), d = path.join(outDir, e.name);
  if (e.isDirectory()) copyTree(s, d); else fs.copyFileSync(s, d);
}
fs.mkdirSync(path.join(outDir, 'db'), { recursive: true });
for (const f of fs.readdirSync(path.join(backupDir, 'db'))) {
  if (f !== 'data.sql' && f !== 'extras.json') fs.copyFileSync(path.join(backupDir, 'db', f), path.join(outDir, 'db', f));
}

// ---------- 3. data.sql : en-tête et ordre de la sauvegarde, contenu du dump ----------
const problems = [];
const counts = {};
const used = new Set();
{
  const out = fs.createWriteStream(path.join(outDir, 'db', 'data.sql'));
  const write = (s) => new Promise((r) => (out.write(s) ? r() : out.once('drain', r)));
  const rl = readline.createInterface({ input: fs.createReadStream(path.join(backupDir, 'db', 'data.sql')), crlfDelay: Infinity });
  let skipping = false;
  for await (const line of rl) {
    if (skipping) { if (line === '\\.') { skipping = false; await write('\\.\n'); } continue; }
    const m = copyRe.exec(line);
    if (m) {
      const t = norm(m[1]), c = cloud.get(t);
      if (!c) { problems.push(`absente du dump : ${t}`); }
      else if (c.cols !== norm(m[2])) { problems.push(`colonnes différentes : ${t}`); }
      else {
        await write(line + '\n');
        await new Promise((r, j) => { const rs = fs.createReadStream(c.file); rs.on('end', r); rs.on('error', j); rs.pipe(out, { end: false }); });
        counts[t] = c.rows; used.add(t); skipping = true;
        continue;
      }
      await write(line + '\n'); skipping = false; // garde le bloc d'origine pour le diagnostic ; la sortie sera refusée
      continue;
    }
    const s = setvalRe.exec(line);
    if (s) {
      const seq = norm(s[1]);
      if (!cloudSetval.has(seq)) problems.push(`séquence absente du dump : ${seq}`);
      else { await write(line.replace(/, \d+, (true|false)\);$/, cloudSetval.get(seq).match(/, \d+, (true|false)\);$/)[0]) + '\n'); continue; }
    }
    await write(line + '\n');
  }
  await new Promise((r) => out.end(r));
}

// Tables du dump avec des lignes, ignorées par la sauvegarde complète (pour information)
const ignored = [...cloud].filter(([t, c]) => !used.has(t) && c.rows > 0 && /^(public|auth|storage|supabase_migrations)\./.test(t));

// ---------- 4. extras.json : comptes de lignes du dump ----------
const exPath = path.join(backupDir, 'db', 'extras.json');
const extras = JSON.parse(fs.readFileSync(exPath, 'utf8').replace(/^\uFEFF/, ''));
const snap = extras[0].snapshot;
const changed = [];
for (const [t, n] of Object.entries(counts)) {
  if (snap.row_counts[t] !== undefined && snap.row_counts[t] !== n) changed.push(`${t} : ${snap.row_counts[t]} -> ${n}`);
  snap.row_counts[t] = n;
}
fs.writeFileSync(path.join(outDir, 'db', 'extras.json'), JSON.stringify(extras, null, 2));

fs.rmSync(tmp, { recursive: true, force: true });

const rapport = [
  ...fs.readFileSync(path.join(backupDir, 'RAPPORT.txt'), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/),
  '',
  `FUSION : données (db/data.sql, comptes de extras.json) remplacées par le dump Supabase ${path.basename(dumpGz)}`,
  `         structure, Storage, secrets, cron : sauvegarde ${path.basename(backupDir)}`,
  `         ${used.size} tables reprises, ${changed.length} comptes modifiés`,
];
fs.writeFileSync(path.join(outDir, 'RAPPORT.txt'), rapport.join('\n'));

console.log(`Tables reprises du dump : ${used.size}`);
console.log(`Comptes modifiés (${changed.length}) :`); changed.forEach((c) => console.log('  ' + c));
if (ignored.length) { console.log('Tables du dump non reprises (absentes de la sauvegarde complète) :'); ignored.forEach(([t, c]) => console.log(`  ${t} (${c.rows})`)); }
if (problems.length) {
  console.error('\nREFUS, sortie inutilisable :'); problems.forEach((p) => console.error('  ' + p));
  fs.renameSync(outDir, outDir + '-REFUSE');
  process.exit(1);
}
console.log(`\nOK : ${outDir}`);
