# Architecture

- Frontend Vue/Vite (`frontend/src/`) : interface bilingue, clavier tactile, mascotte Three.js, calibration holographique, transcription Whisper dans le navigateur et page de résumé.
- Backend Node.js/Express (`backend/src/server.js`) : sessions, validation, clarification avant/après recherche, navigation, génération de réponses, résumé, synthèse vocale et signalement.
- Recherche hybride : ChromaDB (`backend/chroma_data`, collection `uottawa_documents`, port 8000), embeddings `nomic-embed-text` et index SQLite FTS5 (`backend/src/database/search-index.db`). Le service RAG fusionne et reclasse les résultats avant analyse documentaire et génération avec `ministral-3:3b` via Ollama (port 11434).
- Navigation intérieure : graphe des bâtiments et accès (`backend/src/data`), calcul déterministe ; navigation extérieure via lien Google Maps. Les trajets sont des propositions de prototype, pas une garantie d'accessibilité.
- SQLite de fonctionnement : `backend/data/chatbot.db`, distinct de l'index documentaire. Sessions, messages, clarifications et partages QR. Les fichiers locaux ne sont pas distribués.
- Piper : service Python persistant avec deux voix locales, appelé par Node.js.

Ports : frontend 5173, backend 3000, ChromaDB 8000, Ollama 11434. Le frontend construit l'adresse du backend à partir du nom d'hôte du navigateur ; garder les ports par défaut.
