// Modèle de fonction TEMPORAIRE, déployée puis supprimée par scripts/backup/secrets.mjs.
// Ne pas la placer dans supabase/functions : elle ne doit jamais être déployée avec les autres.
// Les marqueurs __...__ sont remplacés au moment du déploiement.
const PUBLIC_KEY = "__PUBLIC_KEY__";
const TOKEN_SHA256 = "__TOKEN_SHA256__";
const EXPIRES_AT = Number("__EXPIRES_AT__");
const NAMES: string[] = __NAMES__;

const b64 = (b: ArrayBuffer | Uint8Array) => {
  const bytes = new Uint8Array(b);
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
};

Deno.serve(async (req) => {
  const token = req.headers.get("x-export-token") ?? "";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const hex = Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, "0")).join("");
  if (req.method !== "POST" || hex !== TOKEN_SHA256 || Date.now() > EXPIRES_AT) {
    return new Response("Not found", { status: 404 });
  }

  const values: Record<string, string> = {};
  for (const name of NAMES) {
    const v = Deno.env.get(name);
    if (v !== undefined) values[name] = v;
  }

  const rsa = await crypto.subtle.importKey(
    "spki",
    Uint8Array.from(atob(PUBLIC_KEY), (c) => c.charCodeAt(0)),
    { name: "RSA-OAEP", hash: "SHA-256" },
    false,
    ["encrypt"],
  );
  const aes = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, new TextEncoder().encode(JSON.stringify(values)));
  const key = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, rsa, await crypto.subtle.exportKey("raw", aes));

  return Response.json({ key: b64(key), iv: b64(iv), data: b64(data) }, { headers: { "Cache-Control": "no-store" } });
});
