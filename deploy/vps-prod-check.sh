#!/usr/bin/env bash
# Contrôle en LECTURE SEULE (sur le VPS) : reste-t-il quelque chose de « test » dans la pile Supabase auto-hébergée ?
# Ne modifie rien. Code de sortie 1 s'il reste au moins un point bloquant.
#   bash deploy/vps-prod-check.sh
# Variables : SUPA_DIR (défaut /opt/supabase), DB_CONTAINER (défaut supabase-db)
SUPA="${SUPA_DIR:-/opt/supabase}"; DB="${DB_CONTAINER:-supabase-db}"
bad=0
ko() { echo "  BLOQUANT  $*"; bad=$((bad+1)); }
ok() { echo "  ok        $*"; }
warn() { echo "  à voir    $*"; }
env_val() { grep -E "^$1=" "$SUPA/.env" 2>/dev/null | head -1 | cut -d= -f2-; }
q() { docker exec "$DB" psql -U postgres -tAc "$1" 2>/dev/null; }

echo "== .env de la pile =="
for k in SITE_URL API_EXTERNAL_URL SUPABASE_PUBLIC_URL ADDITIONAL_REDIRECT_URLS SMTP_HOST SMTP_ADMIN_EMAIL SMTP_SENDER_NAME; do
  v="$(env_val $k)"
  if echo "$v" | grep -qiE "test|mailpit|localhost"; then ko "$k=$v"; else ok "$k=$v"; fi
done
[ "$(env_val ENABLE_PHONE_SIGNUP)" = "false" ] && ok "inscription téléphone fermée" || ko "ENABLE_PHONE_SIGNUP n'est pas false"
[ "$(env_val ENABLE_ANONYMOUS_USERS)" = "false" ] && ok "utilisateurs anonymes fermés" || ko "ENABLE_ANONYMOUS_USERS n'est pas false"
[ "$(env_val ENABLE_EMAIL_AUTOCONFIRM)" = "false" ] && ok "confirmation e-mail exigée" || ko "ENABLE_EMAIL_AUTOCONFIRM n'est pas false"
[ "$(env_val FUNCTIONS_VERIFY_JWT)" = "true" ] && ok "contrôle JWT des fonctions actif" || ko "FUNCTIONS_VERIFY_JWT n'est pas true"
[ -z "$(env_val SMTP_USER)" ] && ko "SMTP_USER vide : SMTP sans identifiant (piège du test)" || ok "SMTP avec identifiant"

echo "== Composition Docker =="
grep -qi mailpit "$SUPA/.env" "$SUPA/docker-compose.override.yml" 2>/dev/null && ko "Mailpit encore déclaré (override ou COMPOSE_FILE)" || ok "pas de Mailpit dans la configuration"
docker ps --format '{{.Names}}' | grep -qi mailpit && ko "conteneur Mailpit en cours d'exécution" || ok "aucun conteneur Mailpit"
grep -qiE "GOTRUE_EXTERNAL_GOOGLE" "$SUPA/docker-compose.override.yml" 2>/dev/null && warn "client Google dans l'override : doit être le client de PROD, pas celui de test"

echo "== functions.env =="
F="$SUPA/functions.env"
if [ -f "$F" ]; then
  grep -qE "^EMAIL_MODE=redirect" "$F" && ko "EMAIL_MODE=redirect : aucun e-mail réel ne partirait" || ok "EMAIL_MODE n'est pas redirect"
  grep -E "^APP_URL=" "$F" | grep -qi test && ko "APP_URL pointe vers le test" || ok "APP_URL: $(grep -E '^APP_URL=' "$F")"
  for k in RESEND_API_KEY GENIUSPAY_API_KEY CRON_SECRET; do
    grep -qE "^$k=.+" "$F" && ok "$k renseignée" || warn "$k absente ou vide"
  done
  [ "$(stat -c %a "$F")" = "600" ] || warn "droits de functions.env : $(stat -c %a "$F") (attendu 600)"
else ko "functions.env introuvable"; fi

echo "== Base =="
n="$(q "select count(*) from public.shops where facebook_pixels = '{}' and tiktok_pixels = '{}' and snapchat_pixels = '{}'")"
t="$(q "select count(*) from public.shops")"; echo "  boutiques : $t (sans aucun pixel : $n)"
[ "$(q "select count(*) from public.meta_ads_connections where access_token = 'neutralise-vps-test'")" = "0" ] && ok "jetons Meta non neutralisés" || ko "jetons Meta « neutralise-vps-test » encore présents (reste du miroir de test)"
[ "$(q "select count(*) from public.ecomfy_api_webhook_endpoints where not is_active")" = "0" ] && ok "webhooks API actifs" || warn "des webhooks API sont désactivés (neutralisation du test ou choix marchand ?)"
echo "  utilisateurs : $(q "select count(*) from auth.users")  |  vault : $(q "select count(*) from vault.secrets")  |  cron : $(q "select count(*) from cron.job")"
q "select 'vault: ' || name from vault.secrets where name in ('supabase_project_url','cron_secret')" | sed 's/^/  /'
q "select 'supabase_project_url = ' || decrypted_secret from vault.decrypted_secrets where name='supabase_project_url'" | grep -qE "api-gw|localhost" \
  && warn "supabase_project_url interne (http://api-gw:8000) : normal sur le VPS, vérifier que les cron répondent 200"
echo "  fichiers Storage en base : $(q "select count(*) from storage.objects")"
echo "  URL Storage restantes vers le cloud : voir docs/PREPARATION-PROD-VPS.md §4"

echo
[ "$bad" -eq 0 ] && echo "Aucun point bloquant." || { echo "$bad point(s) bloquant(s)."; exit 1; }
