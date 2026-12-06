# Maintenance

Avant toute modification, arrêter le chatbot et conserver une sauvegarde locale cohérente des données nécessaires, avec suffisamment d'espace disque. Ne pas copier une base SQLite/ChromaDB en cours d'écriture. Ne pas distribuer les bases de sessions ni les journaux privés.

Les scripts suivants s'exécutent depuis `backend`, avec ChromaDB accessible et Ollama actif pour les opérations d'embeddings. Le serveur chatbot et les écritures concurrentes doivent être arrêtés lors des opérations de maintenance.

```bash
node src/ingestion/auditIndex.js
node src/ingestion/indexDocuments.js
# Pour un lot limité de réindexation :
MAX_PAGES=20 node src/ingestion/reindexDocuments.js
# Après modification du corpus, reconstruire l'index lexical :
node src/scripts/buildSearchIndex.js
```

Ne pas lancer ces commandes systématiquement à l'installation : une base documentaire distribuée et son index lexical synchronisé suffisent. La réindexation et la reconstruction peuvent prendre du temps et nécessiter un espace disque important. Conserver les états d'indexation si l'on souhaite reprendre une campagne interrompue ; les examiner avant partage. Pour une reconstruction à partir de zéro, une procédure spécifique doit être validée (le script de démarrage refuse une base ChromaDB absente).

En cas de problème, consulter les journaux locaux et vérifier `ollama list`, le heartbeat ChromaDB et l'accessibilité des services HTTP. La disponibilité HTTP ne prouve pas que toutes les fonctions sont opérationnelles.
