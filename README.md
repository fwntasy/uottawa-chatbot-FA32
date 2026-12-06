# Chatbot uOttawa — FA32

Prototype universitaire réalisé dans le cadre du cours GNG1503, automne 2026. Assistant de campus bilingue, en modes écrit et vocal, avec recherche documentaire hybride, navigation et résumé temporaire par QR.

Ce prototype étudiant n'est pas un service officiel de l'Université d'Ottawa. Les réponses, itinéraires et horaires doivent être vérifiés auprès des sources officielles. Ne pas utiliser pour des décisions critiques.

## Prérequis

Environnement de référence : Linux Mint, Node.js 24.21.0, npm 11.19.0, Python 3.12, Ollama 0.40.14, ChromaDB CLI 1.4.4. Une installation Windows a également été essayée, sans validation complète de toutes les fonctions. Prévoir suffisamment d'espace pour les bases, dépendances, modèles et leur extraction.

- Node.js et npm ; Python avec prise en charge de venv ; Ollama.
- Linux : Bash, curl, ss (iproute2), setsid (util-linux).
- Windows x64 : PowerShell, curl.exe et binaire ChromaDB compatible.
- Navigateur récent, microphone et haut-parleurs pour le mode vocal. Une connexion Internet peut être nécessaire au premier chargement des ressources de reconnaissance vocale et pour les liens externes.

## Ressources à restaurer

Le dépôt Git ne contient pas les bases documentaires, modèles vocaux ou fichiers 3D lourds. Leur distribution est à préparer dans les Releases, sous réserve des droits de redistribution. Ne pas démarrer avec une base ChromaDB vide.

| Ressource | Emplacement attendu |
|---|---|
| Base vectorielle complète | `backend/chroma_data/` (dont `chroma.sqlite3` et segments associés) |
| Index lexical | `backend/src/database/search-index.db` |
| Mascotte animée | `frontend/public/mascot/mascot.glb` |
| Voix française | `voices/fr_FR-siwis-medium.onnx` et `.onnx.json` correspondant |
| Voix anglaise | `voices/en_US-lessac-medium.onnx` et `.onnx.json` correspondant |
| ChromaDB CLI Windows x64 1.4.4 | `backend/chroma-windows.exe` |
| Sources 3D pour modification | `mascot-assets/` (facultatif pour exécution) |

Conserver les chemins exacts. Les fichiers de sessions, les signalements et les journaux ne font pas partie de la distribution.

## Installation Linux

Exécuter les commandes depuis la racine du projet après restauration des ressources autorisées :

```bash
mkdir -p backend/data
cp -n backend/.env.example backend/.env
(cd backend && npm ci)
(cd frontend && npm ci)
python3 -m venv piper-env
./piper-env/bin/python -m pip install -r requirements.txt
ollama pull ministral-3:3b
ollama pull nomic-embed-text
ollama list
chmod +x start-chatbot.sh stop-chatbot.sh
sudo systemctl start ollama
./start-chatbot.sh
```

Si Ollama est géré autrement que par systemd, le démarrer avec la méthode adaptée à l'installation. Ouvrir `http://localhost:5173`. Pour arrêter les services démarrés par le script : `./stop-chatbot.sh` (Ollama reste actif).

## Installation Windows

Dans PowerShell, depuis la racine, après restauration des ressources :

```powershell
New-Item -ItemType Directory -Force backend/data | Out-Null
if (!(Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
Push-Location backend
npm.cmd ci
Pop-Location
Push-Location frontend
npm.cmd ci
Pop-Location
py -3.12 -m venv piper-env
.\piper-env\Scripts\python.exe -m pip install -r requirements.txt
ollama pull ministral-3:3b
ollama pull nomic-embed-text
ollama list
```

Démarrer Ollama sous Windows et vérifier la présence de `backend/chroma-windows.exe`. Exécuter `./start-chatbot.bat` depuis PowerShell ou double-cliquer sur le fichier dans l'explorateur. Ouvrir `http://localhost:5173`. Pour arrêter : `./stop-chatbot.bat`. Les services préexistants non gérés par les scripts peuvent rester actifs. Le script de démarrage Windows corrigé doit être validé sur Windows avant diffusion finale. Les procédures d'installation neuve ci-dessus restent à valider sur une machine vierge.

## Utilisation

Choisir le mode Vocal ou Écrit et la langue. Poser une question de campus ; apporter les précisions demandées. Les liens de sources permettent de consulter la documentation. Repartir crée une nouvelle session. Le bouton de fin génère un QR de résumé à usage unique valable 15 minutes ; le téléphone doit pouvoir joindre l'ordinateur sur le réseau local. Ne pas exposer le prototype à Internet.

## Tests et limites

```bash
cd backend
TEST_MODE=unit TEST_OLLAMA=0 node src/tests/chatbot.test.js
```

Pour la suite d'animation : depuis la racine, `node --test frontend/tests/characterAnimationController.test.js`. Les tests avec Ollama requièrent les modèles installés. Les tests d'intégration requièrent les services et ressources adaptés ; ne pas les lancer sur une installation utilisée par le public.

Campagne finale : 260 scénarios automatisés réussis sur 261 distincts, dont neuf tests d'intégration ciblés. L'échec concerne une clarification de bourse selon le cycle d'études. Les quatre requêtes HTTP documentaires/de clarification mesurées ont pris en moyenne 47,39 s ; les deux requêtes de navigation, 0,185 s. Ces résultats ne constituent pas une mesure de l'exactitude globale ni du temps de réponse vocal complet. L'objectif documentaire de 10 s n'est pas atteint. Certaines réponses peuvent être incomplètes ou contenir des suppositions.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Sécurité](docs/SECURITY.md)
- [Maintenance](docs/MAINTENANCE.md)
- [Ressources et droits](THIRD_PARTY_NOTICES.md)

Le manuel de produit, les archives de ressources et la page MakerRepo seront référencés ici après leur publication effective. Les droits de redistribution du code et des ressources doivent être confirmés avant la mise en public.
