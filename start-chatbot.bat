
@echo off
setlocal
set "CHATBOT_SCRIPT=%~f0"

powershell.exe -NoLogo -NoProfile -Command "$p=$env:CHATBOT_SCRIPT; $s=[IO.File]::ReadAllText($p); & ([scriptblock]::Create($s.Substring($s.LastIndexOf('# POWERSHELL_PAYLOAD')+20)))"

set "RC=%ERRORLEVEL%"
echo.
pause
exit /b %RC%

# POWERSHELL_PAYLOAD

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $env:CHATBOT_SCRIPT
$pidDir = Join-Path $root '.chatbot-pids-windows'
$logs = Join-Path $root 'logs'

# ==========================================
# Chatbot uOttawa - Demarrage des services
# ==========================================

function Info($message) {
    Write-Host "[INFO] $message" -ForegroundColor Cyan
}

function Warn($message) {
    Write-Host "[ATTENTION] $message" -ForegroundColor Yellow
}

function Ok($message) {
    Write-Host "[OK] $message" -ForegroundColor Green
}

# Verifier l'identite du processus

function Test-Identity($record) {
    $p = Get-Process -Id ([int]$record.id) -ErrorAction SilentlyContinue

    if (!$p) {
        return $false
    }

    return (
        $p.StartTime.ToUniversalTime().Ticks.ToString() -eq [string]$record.started -and
        $p.ProcessName -eq 'cmd'
    )
}

# Attendre la disponibilite HTTP d'un service

function Wait-Http($name, $url, $seconds) {

    Info "Attente de $name..."

    $deadline = (Get-Date).AddSeconds($seconds)

    do {
        & curl.exe -s --max-time 2 -o NUL $url

        if ($LASTEXITCODE -eq 0) {

            if ($name -ne 'chromadb') {
                Ok "$name est accessible."
                return
            }

            & curl.exe -fsS --max-time 2 -o NUL $url

            if ($LASTEXITCODE -eq 0) {
                Ok "$name est accessible."
                return
            }
        }

        Start-Sleep -Seconds 1

    } while ((Get-Date) -lt $deadline)

    throw "$name ne repond pas. Consultez logs/$name.log"
}

# Demarrer un service

function Start-ServiceLocal($name, $directory, $port, $url, $command) {

    $file = Join-Path $pidDir "$name.json"

    if (Test-Path $file) {

        $record = Get-Content -Raw $file | ConvertFrom-Json

        if (Test-Identity $record) {
            Wait-Http $name $url 10
            return
        }

        throw "Enregistrement $name obsolete. Verifiez les processus avant de recommencer."
    }

    # Verifier si le port est deja utilise

    if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {

        Warn "$name : port $port deja utilise."
        Warn "Ce processus ne sera pas gere par le script."

        Wait-Http $name $url 10
        return
    }

    Info "Demarrage de $name..."

    $log = Join-Path $logs "$name.log"

    $args = '/d /s /c "' + $command + ' > "' + $log + '" 2>&1"'

    $p = Start-Process `
        -FilePath $env:ComSpec `
        -ArgumentList $args `
        -WorkingDirectory $directory `
        -WindowStyle Minimized `
        -PassThru

    $record = @{
        id = $p.Id
        started = $p.StartTime.ToUniversalTime().Ticks.ToString()
    }

    $record | ConvertTo-Json | Set-Content -Encoding ASCII $file

    Wait-Http $name $url 60
}

Write-Host ""
Write-Host "=========================================="
Write-Host "       CHATBOT UNIVERSITE D'OTTAWA"
Write-Host "=========================================="
Write-Host ""

try {

    # Verifier les commandes necessaires

    foreach ($cmd in @(
        'node.exe',
        'npm.cmd',
        'npx.cmd',
        'curl.exe',
        'Get-NetTCPConnection'
    )) {

        if (!(Get-Command $cmd -ErrorAction SilentlyContinue)) {
            throw "Commande introuvable : $cmd"
        }
    }

    $backend = Join-Path $root 'backend'
    $frontend = Join-Path $root 'frontend'

    # Verifier les dossiers du projet

    if (!(Test-Path $backend -PathType Container) -or
        !(Test-Path $frontend -PathType Container)) {

        throw 'Dossiers backend ou frontend introuvables.'
    }

    # Empecher la creation accidentelle d'une base vide

    if (!(Test-Path (Join-Path $backend 'chroma_data/chroma.sqlite3') -PathType Leaf)) {

        throw 'Base ChromaDB existante introuvable.'
    }

    # Verifier les dependances

    if (!(Test-Path (Join-Path $backend 'chroma-windows.exe') -PathType Leaf)) {

        throw 'chroma-windows.exe introuvable. Placez ChromaDB 1.4.4 pour Windows x64 dans backend.'
    }

    if (!(Test-Path (Join-Path $backend 'node_modules/chromadb') -PathType Container)) {

        throw 'Installez les dependances Windows du backend.'
    }

    if (!(Test-Path (Join-Path $frontend 'node_modules'))) {

        throw 'Installez les dependances Windows du frontend.'
    }

    New-Item -ItemType Directory -Force -Path $logs,$pidDir | Out-Null

    # 1. Ollama

    Info "Verification d'Ollama..."

    & curl.exe -fsS --max-time 5 -o NUL http://127.0.0.1:11434/api/tags

    if ($LASTEXITCODE -ne 0) {

        throw 'Ollama inaccessible. Lancez Ollama depuis Windows puis recommencez.'
    }

    Ok 'Ollama est disponible.'

    # 2. ChromaDB

    Start-ServiceLocal `
        'chromadb' `
        $backend `
        8000 `
        'http://127.0.0.1:8000/api/v2/heartbeat' `
        'chroma-windows.exe run --path ./chroma_data --host 127.0.0.1 --port 8000'

    # 3. Backend

    Start-ServiceLocal `
        'backend' `
        $backend `
        3000 `
        'http://127.0.0.1:3000' `
        'call npm.cmd run dev'

    # 4. Frontend

    Start-ServiceLocal `
        'frontend' `
        $frontend `
        5173 `
        'http://127.0.0.1:5173' `
        'call npm.cmd run dev'

    Write-Host ""
    Write-Host "=========================================="

    Ok 'Les services HTTP sont accessibles !'

    Write-Host "=========================================="
    Write-Host ""
    Write-Host "Interface : http://localhost:5173"
    Write-Host "Backend   : http://localhost:3000"
    Write-Host "ChromaDB  : http://localhost:8000"
    Write-Host "Ollama    : http://localhost:11434"
    Write-Host ""
    Write-Host "Journaux : $logs"

    exit 0

} catch {

    Write-Host "[ERREUR] $_" -ForegroundColor Red
    exit 1


}

