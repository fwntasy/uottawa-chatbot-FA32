# Sécurité et confidentialité

Prototype pour environnement local de confiance ; ne pas exposer publiquement les ports. HTTP sans TLS, CORS permissif et accès au résumé par jeton : une mise en production nécessiterait des contrôles supplémentaires. Les services sont susceptibles d'être accessibles sur le LAN. Ne pas saisir de données personnelles ou confidentielles.

Les conversations expirent après cinq minutes selon le mécanisme de session ; le nettoyage périodique s'effectue toutes les 30 secondes lorsque le serveur tourne. Le résumé QR a une validité de 15 minutes ; sa consommation entraîne la suppression de la conversation associée. Le jeton est aléatoire et son empreinte est conservée. Cela ne garantit pas l'effacement des copies déjà affichées, des journaux ou des sauvegardes.

Les signalements sont enregistrés dans `backend/data/feedback.jsonl`. Les journaux peuvent contenir des questions et des chemins locaux. Ne pas les publier sans examen et anonymisation. Ne jamais publier `.env`, les bases de sessions, ni les données de signalement.

Le contrôle de débit, la validation des entrées et la sélection documentaire ne garantissent pas l'exactitude ni la résistance à toutes les attaques. Les droits sur les données documentaires et les ressources multimédias doivent être vérifiés avant diffusion.
