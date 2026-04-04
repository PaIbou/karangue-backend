// routes/livekitRoutes.js
//
// ✅ CORRECTIONS APPLIQUÉES :
// 1. identity = userId (unique, jamais le nom → évite les collisions)
// 2. name     = participantName (affiché dans l'UI LiveKit)
// 3. metadata = JSON { userType } → permet la détection de rôle sécurisée
//    côté frontend via participant.metadata (plus de if name.includes('medecin'))

const express = require('express');
const router  = express.Router();
const { AccessToken } = require('livekit-server-sdk');
const { authMiddleware } = require('../middleware/authMiddleware');

const LIVEKIT_API_KEY    = process.env.LIVEKIT_API_KEY    || 'devkey';
const LIVEKIT_API_SECRET = process.env.LIVEKIT_API_SECRET || 'secret';
const LIVEKIT_URL        = process.env.LIVEKIT_URL        || 'ws://localhost:7880';

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/livekit/token
//
// Body accepté :
//   { roomName, participantId, participantName }
//
// participantId   → identity LiveKit (UNIQUE par room, ex: MongoDB ObjectId)
// participantName → name LiveKit (affiché dans l'UI, peut être dupliqué)
//
// Le userType est lu depuis req.user (injecté par authMiddleware)
// et placé dans les metadata du token → sécurisé, non falsifiable côté client
// ─────────────────────────────────────────────────────────────────────────────
router.post('/token', authMiddleware, async (req, res) => {
  try {
    const { roomName, participantName, participantId } = req.body;

    // ── Validation ────────────────────────────────────────────────────────────
    if (!roomName) {
      return res.status(400).json({
        success: false,
        message: 'roomName est requis',
      });
    }

    // ✅ identity = userId MongoDB (unique et stable)
    // Priorité : participantId du body → id du JWT → _id du JWT
    const identity = participantId
      || req.user.id
      || req.user._id?.toString();

    if (!identity) {
      return res.status(400).json({
        success: false,
        message: "Impossible de déterminer l'identité du participant",
      });
    }

    // ✅ Nom affiché dans l'interface LiveKit
    const displayName = participantName
      || `${req.user.firstname || ''} ${req.user.lastname || ''}`.trim()
      || identity;

    // ✅ userType lu depuis le JWT (authMiddleware), non falsifiable par le client
    // Valeurs possibles : 'medecin', 'patient', 'admin'
    const userType = req.user.userType || req.user.role || 'patient';

    // ── Création du token ─────────────────────────────────────────────────────
    const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
      identity,           // ID unique (userId MongoDB)
      name: displayName,  // Nom affiché dans l'UI LiveKit
      ttl: '3h',

      // ✅ METADATA : contient le userType de manière sécurisée
      // Côté frontend : JSON.parse(participant.metadata)?.userType
      // Cela remplace la détection fragile via participant.name.includes('medecin')
      metadata: JSON.stringify({
        userType,
        userId:   identity,
        userName: displayName,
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

    console.log(
      `✅ Token LiveKit — identity="${identity}" name="${displayName}"` +
      ` userType="${userType}" room="${roomName}"`
    );

    res.json({
      success:         true,
      token,
      url:             LIVEKIT_URL,
      roomName,
      participantId:   identity,
      participantName: displayName,
      userType,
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

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/livekit/status
// ─────────────────────────────────────────────────────────────────────────────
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