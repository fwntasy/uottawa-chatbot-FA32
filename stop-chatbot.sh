
#!/usr/bin/env bash

set -Eeuo pipefail

# ==========================================
# Chatbot uOttawa - Arrêt des services
# ==========================================

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PID_DIR="$ROOT_DIR/.chatbot-pids"

GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

success() {
    printf "${GREEN}[OK]${NC} %s\n" "$1"
}

warning() {
    printf "${YELLOW}[ATTENTION]${NC} %s\n" "$1"
}

error() {
    printf "${RED}[ERREUR]${NC} %s\n" "$1"
}

info() {
    printf "${BLUE}[INFO]${NC} %s\n" "$1"
}

group_is_running() {
    ps -eo pgid=,stat= | awk -v group="$1" '
        $1 == group && $2 !~ /^Z/ {
            found = 1
        }
        END {
            exit !found
        }
    '
}

stop_service() {
    local name="$1"
    local directory="$2"
    local expected_command="$3"
    local pid_file="$PID_DIR/$name.pid"

    if [[ ! -f "$pid_file" ]]; then
        warning "$name : aucun processus enregistré."
        return 0
    fi

    local pid
    pid="$(cat "$pid_file")"

    if [[ ! "$pid" =~ ^[1-9][0-9]*$ ]] || (( pid <= 1 )); then
        error "$name : PID invalide."
        return 1
    fi

    if ! group_is_running "$pid"; then
        warning "$name est déjà arrêté."
        rm -f "$pid_file"
        return 0
    fi

    # Vérifier l'identité du processus principal
    local pgid sid command cwd

    pgid="$(ps -o pgid= -p "$pid" | tr -d '[:space:]')"
    sid="$(ps -o sid= -p "$pid" | tr -d '[:space:]')"
    command="$(ps -o args= -p "$pid")"
    cwd="$(readlink -f "/proc/$pid/cwd" 2>/dev/null || true)"

    if [[ "$pgid" != "$pid" || "$sid" != "$pid" ]]; then
        error "$name : groupe de processus inattendu."
        return 1
    fi

    if [[ "$cwd" != "$directory" ]]; then
        error "$name : dossier du processus inattendu."
        return 1
    fi

    if [[ "$command" != *"$expected_command"* ]]; then
        error "$name : commande du processus inattendue."
        return 1
    fi

    info "Arrêt de $name (groupe $pid)..."

    # Envoyer SIGTERM à tout le groupe
    local signal="TERM"
local target="-$pid"

if [[ "$name" == "chromadb" ]]; then
    signal="INT"
    target="$pid"
fi

if ! kill -s "$signal" -- "$target" 2>/dev/null; then
        if group_is_running "$pid"; then
            error "Impossible d'arrêter $name."
            return 1
        fi
    fi

    # Attendre jusqu'à 30 secondes
    for ((i=0; i<30; i++)); do
        if ! group_is_running "$pid"; then
            rm -f "$pid_file"
            success "$name est arrêté."
            return 0
        fi

        sleep 1
    done

    # Ne pas forcer l'arrêt automatiquement
    error "$name ne s'est pas arrêté après 30 secondes."
    warning "Le fichier PID est conservé."
    return 1
}

echo
echo "=========================================="
echo "       ARRÊT DU CHATBOT UOTTAWA"
echo "=========================================="
echo

failed=0

# Arrêt dans l'ordre inverse du démarrage
stop_service \
    "frontend" \
    "$ROOT_DIR/frontend" \
    "npm run dev" || failed=1

stop_service \
    "backend" \
    "$ROOT_DIR/backend" \
    "npm run dev" || failed=1

stop_service \
    "chromadb" \
    "$ROOT_DIR/backend" \
    "chroma run --path ./chroma_data" || failed=1

echo

if (( failed == 0 )); then
    success "Arrêt terminé."
else
    error "Certains services nécessitent une vérification."
fi

info "Ollama reste en fonctionnement."
info "Les journaux sont conservés dans logs/."

echo

exit "$failed"
