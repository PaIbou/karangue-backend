// routes/livekitRoutes.js — VERSION FINALE CORRIGÉE
//
// ❌ BUG CORRIGÉ : identity = participantName (string nom)
//    → Si deux personnes ont le même nom, LiveKit les kick mutuellement
//    → Un utilisateur qui ouvre 2 onglets se kick lui-même
//
// ✅ FIX : identity = userId (MongoDB ObjectId, unique et stable)
//          name     = participantName (affiché dans l'interface LiveKit)
//
// LiveKit distingue bien les deux :
//   - identity : identifiant UNIQUE, ne peut pas être en double dans une room
//   - name     : nom affiché, peut être dupliqué (deux "Jean Dupont" possibles)

const express = require('express');
const router = express.Router();
const { AccessToken } = require('livekit-server-sdk');
const { authMiddleware } = require('../middleware/authMiddleware');

const LIVEKIT_API_KEY    = process.env.LIVEKIT_API_KEY    || 'devkey';
const LIVEKIT_API_SECRET = process.env.LIVEKIT_API_SECRET || 'secret';
const LIVEKIT_URL        = process.env.LIVEKIT_URL        || 'ws://localhost:7880';

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/livekit/token
//
// Body accepté (deux formats pour compatibilité) :
//   { roomName, participantName }               ← ancien format
//   { roomName, participantId, participantName } ← nouveau format (recommandé)
//
// participantId  → devient l'identity LiveKit (doit être UNIQUE par room)
// participantName → devient le name LiveKit (affiché dans l'UI)
// ─────────────────────────────────────────────────────────────────────────────
router.post('/token', authMiddleware, async (req, res) => {
  try {
    const { roomName, participantName, participantId } = req.body;

    if (!roomName) {
      return res.status(400).json({
        success: false,
        message: 'roomName est requis',
      });
    }

    // ✅ FIX : on utilise participantId si fourni, sinon l'ID du JWT
    // JAMAIS le nom comme identity → risque de collision
    const identity = participantId
      || req.user.id
      || req.user._id?.toString();

    // Le nom affiché dans l'interface LiveKit
    const displayName = participantName || identity;

    if (!identity) {
      return res.status(400).json({
        success: false,
        message: 'Impossible de déterminer l\'identité du participant',
      });
    }

    // ── Créer le token ────────────────────────────────────────────────────────
    const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
      identity,      // ✅ ID unique (userId MongoDB)
      name: displayName, // ✅ Nom affiché dans l'UI LiveKit
      ttl: '3h',
    });

    at.addGrant({
      roomJoin:       true,
      room:           roomName,
      canPublish:     true,
      canSubscribe:   true,
      canPublishData: true,
    });

    const token = await at.toJwt();

    console.log(`✅ Token LiveKit — identity="${identity}" name="${displayName}" room="${roomName}"`);

    res.json({
      success:         true,
      token,
      url:             LIVEKIT_URL,
      roomName,
      participantId:   identity,
      participantName: displayName,
    });

  } catch (error) {
    console.error('❌ Erreur génération token LiveKit:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la génération du token',
      error:   error.message,
    });
  }
});

// GET /api/livekit/status
router.get('/status', (req, res) => {
  res.json({
    success: true,
    message: '✅ LiveKit configuré',
    url:     LIVEKIT_URL,
    apiKey:  LIVEKIT_API_KEY,
    mode:    process.env.NODE_ENV || 'development',
  });
});

module.exports = router;