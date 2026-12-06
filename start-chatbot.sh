
#!/usr/bin/env bash

set -Eeuo pipefail

# ==========================================
# Chatbot uOttawa - Démarrage des services
# ==========================================

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

BACKEND_DIR="$ROOT_DIR/backend"
FRONTEND_DIR="$ROOT_DIR/frontend"
LOG_DIR="$ROOT_DIR/logs"
PID_DIR="$ROOT_DIR/.chatbot-pids"

mkdir -p "$LOG_DIR" "$PID_DIR"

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

# Vérifier si un port est utilisé
port_is_open() {
    ss -H -ltn "sport = :$1" | grep -q .
}

# Attendre la disponibilité HTTP d'un service
wait_for_service() {
    local name="$1"
    local url="$2"
    local timeout="$3"

    info "Attente de $name..."

    for ((i=0; i<timeout; i++)); do
        if curl -s --max-time 2 -o /dev/null "$url" &&
   { [[ "$name" != "chromadb" ]] ||
     curl -fsS --max-time 2 -o /dev/null "$url"; }; then
            success "$name est accessible."
            return 0
        fi

        sleep 1
    done

    error "$name ne répond pas."
    return 1
}

# Démarrer un service dans son propre groupe
start_service() {
    local name="$1"
    local directory="$2"
    local port="$3"
    local url="$4"

    shift 4

    if port_is_open "$port"; then
        warning "$name : port $port déjà utilisé."

        wait_for_service "$name" "$url" 10
        return
    fi

    info "Démarrage de $name..."

    (
        cd "$directory"
        exec setsid "$@"
    ) </dev/null > "$LOG_DIR/$name.log" 2>&1 &

    local pid=$!

    echo "$pid" > "$PID_DIR/$name.pid"

    if ! wait_for_service "$name" "$url" 60; then
        error "Consulte le journal :"
        echo "$LOG_DIR/$name.log"
        return 1
    fi
}

echo
echo "=========================================="
echo "       CHATBOT UNIVERSITÉ D'OTTAWA"
echo "=========================================="
echo

# Vérifier les commandes nécessaires
for command in node npm npx curl ss setsid; do
    if ! command -v "$command" >/dev/null 2>&1; then
        error "Commande introuvable : $command"
        exit 1
    fi
done

# Vérifier les dossiers du projet
if [[ ! -d "$BACKEND_DIR" || ! -d "$FRONTEND_DIR" ]]; then
    error "Dossiers backend ou frontend introuvables."
    exit 1
fi

# Empêcher la création accidentelle d'une base vide
if [[ ! -f "$BACKEND_DIR/chroma_data/chroma.sqlite3" ]]; then
    error "Base ChromaDB existante introuvable."
    exit 1
fi

# 1. Ollama
info "Vérification d'Ollama..."

if ! curl -fsS --max-time 5 \
    http://127.0.0.1:11434/api/tags >/dev/null; then

    error "Ollama n'est pas accessible."
    echo "Exécute : sudo systemctl start ollama"
    exit 1
fi

success "Ollama est disponible."

# 2. ChromaDB
start_service \
    "chromadb" \
    "$BACKEND_DIR" \
    8000 \
    "http://127.0.0.1:8000/api/v2/heartbeat" \
    ./node_modules/.bin/chroma run --path ./chroma_data

# 3. Backend
start_service \
    "backend" \
    "$BACKEND_DIR" \
    3000 \
    "http://127.0.0.1:3000" \
    npm run dev

# 4. Frontend
start_service \
    "frontend" \
    "$FRONTEND_DIR" \
    5173 \
    "http://127.0.0.1:5173" \
    npm run dev

echo
echo "=========================================="
success "Les services HTTP sont accessibles !"
echo "=========================================="
echo
echo "Interface : http://localhost:5173"
echo "Backend   : http://localhost:3000"
echo "ChromaDB  : http://localhost:8000"
echo "Ollama    : http://localhost:11434"
echo
echo "Journaux : $LOG_DIR"
echo
