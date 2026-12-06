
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
# Chatbot uOttawa - Arret des services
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

Write-Host ""
Write-Host "=========================================="
Write-Host "       ARRET DU CHATBOT UOTTAWA"
Write-Host "=========================================="
Write-Host ""

$failed = $false

# Arret dans l'ordre inverse du demarrage

foreach ($name in @('frontend','backend','chromadb')) {

    try {

        $file = Join-Path $pidDir "$name.json"

        if (!(Test-Path $file)) {

            Warn "$name : aucun processus enregistre."
            continue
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

Write-Host ""
Write-Host "=========================================="
Write-Host "       ARRET DU CHATBOT UOTTAWA"
Write-Host "=========================================="
Write-Host ""

$failed = $false
$ports = @{ frontend = 5173; backend = 3000; chromadb = 8000 }

# Arret dans l'ordre inverse du demarrage

foreach ($name in @('frontend','backend','chromadb')) {

    try {

        $file = Join-Path $pidDir "$name.json"

        if (!(Test-Path $file)) {

            Warn "$name : aucun processus enregistre."
            if (Get-NetTCPConnection -LocalPort ($ports[$name]) -State Listen -ErrorAction SilentlyContinue) {
                throw 'Port encore utilise par un processus non gere. Verifiez manuellement.'
            }
            continue
        }

        $record = Get-Content -Raw $file | ConvertFrom-Json

        # Verifier l'identite avant l'arret

        if (!(Test-Identity $record)) {

            throw 'Processus absent ou identite differente. Verifiez les processus avant de supprimer manuellement le fichier JSON.'
        }

        Info "Arret de $name (PID $($record.id))"

        # Arreter le processus et ses enfants

        & taskkill.exe /PID $record.id /T

        # Attendre jusqu'a 30 secondes

        $deadline = (Get-Date).AddSeconds(30)

        while ((Test-Identity $record) -and
               (Get-Date) -lt $deadline) {

            Start-Sleep -Seconds 1
        }

        # Ne pas forcer l'arret automatiquement

        if (Test-Identity $record) {

            throw 'Arret non confirme. Ouvrez la fenetre du service et utilisez Ctrl+C. Aucun arret force automatique.'
        }

        Remove-Item -LiteralPath $file

        if (Get-NetTCPConnection -LocalPort ($ports[$name]) -State Listen -ErrorAction SilentlyContinue) {
            throw 'Processus principal arrete, mais port encore utilise. Verifiez manuellement.'
        }

        Ok "$name est arrete (processus principal et port libere)."

    } catch {

        Write-Host "[ERREUR] ${name}: $_" -ForegroundColor Red
        $failed = $true
    }
}

Write-Host ""

if ($failed) {

    Write-Host "[ERREUR] Certains services necessitent une verification." -ForegroundColor Red

} else {

    Ok 'Arret termine.'
}

Info 'Ollama reste en fonctionnement.'
Info 'Les journaux sont conserves dans logs/.'

Write-Host ""

if ($failed) {
    exit 1
}

exit 0


exit 0

