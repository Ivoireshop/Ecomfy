#!/usr/bin/env bash
# Mesure le VPS pendant le test de charge. LECTURE SEULE : rien n'est modifie sur le serveur.
# Usage : bash monitor-vps.sh        (Ctrl+C pour arreter)
set -u

STAMP=$(date +%Y%m%d-%H%M)
SYS="/tmp/loadtest-serveur-$STAMP.csv"
CONTAINERS="/tmp/loadtest-conteneurs-$STAMP.csv"

echo "Processeurs : $(nproc)"
free -h
df -h /

echo "heure,cpu_pct,attente_disque_pct,cpu_vole_pct,charge_1min,ram_utilisee_mo,ram_disponible_mo,swap_mo,disque_pct" | tee "$SYS"
echo "heure,conteneur,cpu_pct,memoire" > "$CONTAINERS"

# Consommation par conteneur, toutes les 15 s environ.
if command -v docker >/dev/null 2>&1; then
  (
    while true; do
      now=$(date +%H:%M:%S)
      docker stats --no-stream --format '{{.Name}},{{.CPUPerc}},{{.MemUsage}}' | sed "s/^/$now,/" >> "$CONTAINERS"
      sleep 13
    done
  ) &
  DOCKER_PID=$!
else
  DOCKER_PID=""
fi

finish() {
  [ -n "$DOCKER_PID" ] && kill "$DOCKER_PID" 2>/dev/null
  echo
  echo "Fichiers : $SYS"
  echo "           $CONTAINERS"
  exit 0
}
trap finish INT TERM

read_cpu() { read -r _ u n s i w q sq st _ < /proc/stat; total=$((u+n+s+i+w+q+sq+st)); idle=$i; wait_io=$w; steal=$st; }
read_cpu
while true; do
  pt=$total; pi=$idle; pw=$wait_io; ps_=$steal
  sleep 5
  read_cpu
  dt=$((total-pt)); [ "$dt" -eq 0 ] && dt=1
  cpu=$((100*(dt-(idle-pi)-(wait_io-pw))/dt))
  io=$((100*(wait_io-pw)/dt))
  stolen=$((100*(steal-ps_)/dt))
  load=$(cut -d' ' -f1 /proc/loadavg)
  mem=$(free -m | awk '/^Mem:/ {print $3","$7}')
  swap=$(free -m | awk '/^Swap:/ {print $3}')
  disk=$(df -P / | awk 'NR==2 {gsub("%",""); print $5}')
  echo "$(date +%H:%M:%S),$cpu,$io,$stolen,$load,$mem,$swap,$disk" | tee -a "$SYS"
done
