// routes/livekitRoutes.js — VERSION FINALE AVEC MÉTADONNÉES
//
// ✅ identity = userId (MongoDB ObjectId, unique et stable)
// ✅ name = participantName (affiché dans l'interface)
// ✅ metadata = { userType, userId, role } pour détection frontend

const express = require('express');
const router = express.Router();
const { AccessToken } = require('livekit-server-sdk');
const { authMiddleware } = require('../middleware/authMiddleware');

const LIVEKIT_API_KEY    = process.env.LIVEKIT_API_KEY    || 'devkey';
const LIVEKIT_API_SECRET = process.env.LIVEKIT_API_SECRET || 'secret';
const LIVEKIT_URL        = process.env.LIVEKIT_URL        || 'ws://localhost:7880';

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/livekit/token
// ─────────────────────────────────────────────────────────────────────────────
router.post('/token', authMiddleware, async (req, res) => {
  try {
    const { roomName, participantName, participantId, userType } = req.body;

    if (!roomName) {
      return res.status(400).json({
        success: false,
        message: 'roomName est requis',
      });
    }

    // ✅ identity = ID unique (jamais le nom)
    const identity = participantId
      || req.user.id
      || req.user._id?.toString();

    const displayName = participantName || identity;

    if (!identity) {
      return res.status(400).json({
        success: false,
        message: 'Impossible de déterminer l\'identité du participant',
      });
    }

    // ✅ Déterminer le userType
    let userTypeValue = userType || req.user?.userType || 'patient';
    if (userTypeValue === 'medecin' || userTypeValue === 'doctor' || userTypeValue === 'host') {
      userTypeValue = 'medecin';
    } else {
      userTypeValue = 'patient';
    }

    const role = userTypeValue === 'medecin' ? 'host' : 'participant';

    // ✅ Créer le token AVEC MÉTADONNÉES
    const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
      identity,
      name: displayName,
      ttl: '3h',
      metadata: JSON.stringify({
        userType: userTypeValue,
        userId: identity,
        role: role,
      }),
    });

    at.addGrant({
      roomJoin:       true,
      room:           roomName,
      canPublish:     true,
      canSubscribe:   true,
      canPublishData: true,
    });

    const token = await at.toJwt();

    console.log(`✅ Token LiveKit — identity="${identity}" name="${displayName}" userType="${userTypeValue}" room="${roomName}"`);

    res.json({
      success:         true,
      token,
      url:             LIVEKIT_URL,
      roomName,
      participantId:   identity,
      participantName: displayName,
      userType:        userTypeValue,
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
    message: '✅ LiveKit configuré avec métadonnées',
    url:     LIVEKIT_URL,
    apiKey:  LIVEKIT_API_KEY,
    mode:    process.env.NODE_ENV || 'development',
  });
});

module.exports = router;