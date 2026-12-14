# Karangue (Backend)

API et serveur temps réel de Karangue, plateforme unifiée de télémédecine
(mémoire de Master 2, UASZ, 2026).

## Technologies
Node.js, Socket.IO, MongoDB Atlas, LiveKit Cloud, Cloudinary.
Hébergement : Render.

## Sécurité
JWT, contrôle d'accès par rôles (RBAC), hachage des mots de passe avec bcrypt.

## Installation
    npm install
    npm start

Les variables d'environnement (base de données, JWT, LiveKit, Cloudinary)
sont à définir dans un fichier `.env` local.

## Frontend
https://github.com/PaIbou/karangue-frontend
