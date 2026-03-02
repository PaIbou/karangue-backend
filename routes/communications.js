// routes/communications.js
const express = require('express');
const CommunicationSession = require('../models/CommunicationSession');
const User = require('../models/User');

// ✅ FACTORY FUNCTION — reçoit l'instance io injectée par server.js
// Cela évite la dépendance circulaire (server → route → server)
module.exports = function createCommunicationRouter(io) {
const router = express.Router();

// Namespace dédié aux communications
const commNs = io ? io.of('/communications') : null;

// Diffusion vers tous les clients (hors salle) + dans la room spécifique (participants dans la salle)
function broadcastSessionEvent(eventName, data) {
  if (!commNs) {
    console.warn('⚠️ broadcastSessionEvent : namespace non disponible');
    return;
  }
  const payload = { ...data, timestamp: new Date().toISOString() };

  // 1. Broadcast global → reçu par useCommunicationSync (clients hors salle)
  commNs.emit(eventName, payload);

  // 2. Émission dans la room spécifique → reçu par les sockets IN-ROOM
  // Les sockets rejoignent la room via socket.join(sessionId) lors du join-session
  const sessionId = data.sessionId || (data.session && data.session.sessionId);
  if (sessionId) {
    commNs.to(sessionId).emit(eventName, payload);
  }

  console.log(`📢 [broadcast] ${eventName}${sessionId ? ` → room ${sessionId}` : ''}`);
}

// Middleware spécifique aux communications
const {
  authenticateCommunication,
  canCreateSession,
  canJoinSession,
  canManageSession,
  validateSessionParams,
  logCommunication
} = require('../middleware/communicationMiddleware');

// Appliquer le middleware d'authentification et logging à toutes les routes
router.use(authenticateCommunication);
router.use(logCommunication);

/**
 * @route   POST /api/communications/sessions
 * @desc    Créer une nouvelle session de communication
 * @access  Private (tous utilisateurs authentifiés)
 */
router.post('/sessions', validateSessionParams, canCreateSession, async (req, res) => {
  try {
    const {
      title,
      description,
      sessionType,
      mediaType,
      maxParticipants,
      accessType,
      password,
      scheduledStart,
      scheduledEnd,
      tags,
      category,
      language,
      timezone,
      invitedEmails = []
    } = req.body;

    // Créer la session
    const session = new CommunicationSession({
      title,
      description,
      sessionType,
      mediaType,
      maxParticipants: maxParticipants || (sessionType === 'one-to-one' ? 2 : 10),
      accessType,
      password: accessType === 'password_protected' ? password : undefined,
      joinCode: accessType === 'link_only' ? String(Math.floor(100000 + Math.random() * 900000)) : undefined,
      scheduledStart: scheduledStart ? new Date(scheduledStart) : new Date(),
      scheduledEnd: scheduledEnd ? new Date(scheduledEnd) : undefined,
      tags,
      category,
      language,
      timezone,
      creator: req.user.id,
      creatorType: req.user.userType,
      status: scheduledStart && new Date(scheduledStart) > new Date() ? 'scheduled' : 'active',
      participants: [{
        userId: req.user.id,
        role: 'host',
        joinedAt: new Date()
      }]
    });

    // Gérer les invitations par email
    if (invitedEmails && invitedEmails.length > 0) {
      const invitedUsers = await User.find({ email: { $in: invitedEmails } })
        .select('_id email');
      
      session.invitedParticipants = invitedUsers.map(user => ({
        userId: user._id,
        email: user.email,
        status: 'pending'
      }));

      // Ajouter aussi les emails qui ne correspondent pas à des utilisateurs existants
      const existingEmails = invitedUsers.map(u => u.email);
      const newEmails = invitedEmails.filter(email => !existingEmails.includes(email));
      
      newEmails.forEach(email => {
        session.invitedParticipants.push({
          email,
          status: 'pending'
        });
      });
    }

    await session.save();

    // Populer les informations du créateur
    await session.populate('creator', 'firstname lastname email');

    // 🔥 DIFFUSER L'ÉVÉNEMENT - SESSION CRÉÉE
    if (broadcastSessionEvent && session.accessType !== 'private') {
      broadcastSessionEvent('session:created', {
        session: {
          id: session._id,
          sessionId: session.sessionId,
          title: session.title,
          description: session.description,
          sessionType: session.sessionType,
          mediaType: session.mediaType,
          accessType: session.accessType,
          category: session.category,
          status: session.status,
          creator: session.creator,
          maxParticipants: session.maxParticipants,
          currentParticipants: session.currentParticipants,
          scheduledStart: session.scheduledStart,
          scheduledEnd: session.scheduledEnd,
          isLocked: session.isLocked,
          tags: session.tags,
          language: session.language,
          createdAt: session.createdAt
        }
      });
      console.log('✅ Événement session:created diffusé');
    }

    res.status(201).json({
      success: true,
      message: 'Session créée avec succès',
      data: {
        session: {
          id: session._id,
          sessionId: session.sessionId,
          title: session.title,
          description: session.description,
          sessionType: session.sessionType,
          accessType: session.accessType,
          status: session.status,
          creator: {
            id: session.creator._id,
            name: `${session.creator.firstname} ${session.creator.lastname}`,
            email: session.creator.email
          },
          maxParticipants: session.maxParticipants,
          currentParticipants: session.currentParticipants,
          scheduledStart: session.scheduledStart,
          scheduledEnd: session.scheduledEnd,
          joinUrl: session.generateInviteLink(),
          joinCode: session.joinCode || null,
          networkConfig: session.networkConfig
        }
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('❌ Erreur création session:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur lors de la création de la session',
      code: 'SESSION_CREATION_ERROR',
      error: error.message
    });
  }
});

/**
 * @route   GET /api/communications/sessions/available
 * @desc    Récupérer les sessions disponibles
 * @access  Private
 */
router.get('/sessions/available', async (req, res) => {
  try {
    const { 
      type, 
      category, 
      search, 
      limit = 20, 
      page = 1,
      showOnlyPublic = true 
    } = req.query;
    
    const skip = (page - 1) * limit;
    
    // Construire la requête de filtrage
    const filter = {
      status: { $in: ['scheduled', 'active'] },
      deletedAt: { $exists: false }
    };
    
    // Filtrer par type de session
    if (type) {
      filter.sessionType = type;
    }
    
    // Filtrer par catégorie
    if (category) {
      filter.category = category;
    }
    
    // Recherche textuelle
    if (search) {
      filter.$or = [
        { title: { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } },
        { tags: { $regex: search, $options: 'i' } }
      ];
    }
    
    // Si l'utilisateur n'est pas admin, limiter aux sessions publiques
    // et aux sessions privées où il est invité
    if (req.user.userType !== 'admin' && showOnlyPublic !== 'false') {
      const userId = req.user.id;
      
      filter.$or = [
        { accessType: 'public' },
        { accessType: 'link_only' },
        { accessType: 'password_protected' },
        {
          accessType: 'private',
          $or: [
            { creator: userId },
            { 'invitedParticipants.userId': userId },
            { 'invitedParticipants.email': req.user.email }
          ]
        }
      ];
    }
    
    // Récupérer les sessions
    const [sessions, total] = await Promise.all([
      CommunicationSession.find(filter)
        .populate('creator', 'firstname lastname speciality')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit))
        .lean(),
      CommunicationSession.countDocuments(filter)
    ]);
    
    // Enrichir avec les informations utiles
    const enrichedSessions = sessions.map(session => ({
      id: session._id,
      sessionId: session.sessionId,
      title: session.title,
      description: session.description,
      sessionType: session.sessionType,
      mediaType: session.mediaType,
      accessType: session.accessType,
      category: session.category,
      status: session.status,
      creator: session.creator,
      maxParticipants: session.maxParticipants,
      currentParticipants: session.participants?.filter(p => !p.leftAt).length || 0,
      scheduledStart: session.scheduledStart,
      scheduledEnd: session.scheduledEnd,
      isLocked: session.isLocked,
      tags: session.tags,
      language: session.language,
      canJoin: true,
      joinUrl: `${process.env.FRONTEND_URL || 'http://localhost:3000'}/communication/join/${session.sessionId}`,
      joinCode: (session.accessType === 'link_only' && session.creator?._id?.toString() === req.user.id) ? session.joinCode : undefined
    }));
    
    res.json({
      success: true,
      data: {
        sessions: enrichedSessions,
        pagination: {
          total,
          page: parseInt(page),
          limit: parseInt(limit),
          pages: Math.ceil(total / limit)
        },
        filters: {
          type: type || 'all',
          category: category || 'all',
          search: search || '',
          showOnlyPublic: showOnlyPublic !== 'false'
        }
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('❌ Erreur récupération sessions:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur lors de la récupération des sessions',
      code: 'SESSIONS_FETCH_ERROR',
      error: error.message
    });
  }
});

/**
 * @route   GET /api/communications/sessions/my-sessions
 * @desc    Récupérer les sessions de l'utilisateur (créées ou auxquelles il participe)
 * @access  Private
 */
router.get('/sessions/my-sessions', async (req, res) => {
  try {
    const userId = req.user.id;
    const { type = 'all', limit = 50, page = 1 } = req.query;
    const skip = (page - 1) * limit;
    
    let filter = {};
    
    switch (type) {
      case 'created':
        filter = { creator: userId };
        break;
      case 'participating':
        filter = { 
          'participants.userId': userId,
          'participants.leftAt': { $exists: false }
        };
        break;
      case 'invited':
        filter = {
          $or: [
            { 'invitedParticipants.userId': userId },
            { 'invitedParticipants.email': req.user.email }
          ],
          status: { $in: ['scheduled', 'active'] }
        };
        break;
      case 'past':
        filter = {
          $or: [
            { creator: userId },
            { 'participants.userId': userId }
          ],
          status: 'ended'
        };
        break;
      default: // 'all'
        filter = {
          $or: [
            { creator: userId },
            { 'participants.userId': userId },
            { 'invitedParticipants.userId': userId },
            { 'invitedParticipants.email': req.user.email }
          ]
        };
    }
    
    filter.deletedAt = { $exists: false };
    
    const [sessions, total] = await Promise.all([
      CommunicationSession.find(filter)
        .populate('creator', 'firstname lastname')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit))
        .lean(),
      CommunicationSession.countDocuments(filter)
    ]);
    
    // Enrichir les sessions avec des informations spécifiques à l'utilisateur
    const enrichedSessions = sessions.map(session => {
      const userParticipant = session.participants?.find(
        p => p.userId.toString() === userId && !p.leftAt
      );
      
      const isInvited = session.invitedParticipants?.some(
        inv => (inv.userId && inv.userId.toString() === userId) || 
               (inv.email && inv.email.toLowerCase() === req.user.email.toLowerCase())
      );
      
      return {
        id: session._id,
        sessionId: session.sessionId,
        title: session.title,
        description: session.description,
        sessionType: session.sessionType,
        status: session.status,
        creator: session.creator,
        isCreator: session.creator._id.toString() === userId,
        userRole: userParticipant?.role || (isInvited ? 'invited' : 'none'),
        currentParticipants: session.participants?.filter(p => !p.leftAt).length || 0,
        maxParticipants: session.maxParticipants,
        scheduledStart: session.scheduledStart,
        actualStart: session.actualStart,
        scheduledEnd: session.scheduledEnd,
        actualEnd: session.actualEnd,
        duration: session.duration,
        joinUrl: session.generateInviteLink?.() || '',
        canManage: session.creator._id.toString() === userId || req.user.userType === 'admin'
      };
    });
    
    res.json({
      success: true,
      data: {
        sessions: enrichedSessions,
        stats: {
          created: await CommunicationSession.countDocuments({ creator: userId }),
          participating: await CommunicationSession.countDocuments({ 
            'participants.userId': userId,
            'participants.leftAt': { $exists: false },
            status: { $in: ['scheduled', 'active'] }
          }),
          invited: await CommunicationSession.countDocuments({
            $or: [
              { 'invitedParticipants.userId': userId },
              { 'invitedParticipants.email': req.user.email }
            ],
            status: { $in: ['scheduled', 'active'] }
          }),
          past: await CommunicationSession.countDocuments({
            $or: [
              { creator: userId },
              { 'participants.userId': userId }
            ],
            status: 'ended'
          })
        },
        pagination: {
          total,
          page: parseInt(page),
          limit: parseInt(limit),
          pages: Math.ceil(total / limit)
        }
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('❌ Erreur récupération sessions utilisateur:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur lors de la récupération de vos sessions',
      code: 'MY_SESSIONS_ERROR',
      error: error.message
    });
  }
});

/**
 * @route   GET /api/communications/sessions/:sessionId
 * @desc    Récupérer les détails d'une session spécifique
 * @access  Private (avec vérification d'accès)
 */
router.get('/sessions/:sessionId', canJoinSession, async (req, res) => {
  try {
    const session = req.communicationSession;
    
    await session.populate('creator', 'firstname lastname email speciality');
    await session.populate('participants.userId', 'firstname lastname email userType');
    await session.populate('invitedParticipants.userId', 'firstname lastname email');
    await session.populate('bannedParticipants.userId', 'firstname lastname email');
    await session.populate('moderators.userId', 'firstname lastname email');
    
    const isParticipant = session.isActiveParticipant(req.user.id);
    const isInvited = session.invitedParticipants.some(
      inv => (inv.userId && inv.userId.toString() === req.user.id) || 
             (inv.email && inv.email.toLowerCase() === req.user.email.toLowerCase())
    );
    
    res.json({
      success: true,
      data: {
        session: {
          id: session._id,
          sessionId: session.sessionId,
          title: session.title,
          description: session.description,
          sessionType: session.sessionType,
          mediaType: session.mediaType,
          accessType: session.accessType,
          category: session.category,
          status: session.status,
          creator: session.creator,
          maxParticipants: session.maxParticipants,
          currentParticipants: session.currentParticipants,
          activeParticipants: session.getActiveParticipants(),
          scheduledStart: session.scheduledStart,
          actualStart: session.actualStart,
          scheduledEnd: session.scheduledEnd,
          actualEnd: session.actualEnd,
          isLocked: session.isLocked,
          isRecording: session.isRecording,
          tags: session.tags,
          language: session.language,
          timezone: session.timezone,
          networkConfig: session.networkConfig,
          stats: session.stats,
          invitedParticipants: session.invitedParticipants,
          bannedParticipants: session.bannedParticipants,
          moderators: session.moderators,
          userPermissions: {
            canJoin: !isParticipant,
            canLeave: isParticipant,
            canManage: session.creator.toString() === req.user.id || req.user.userType === 'admin',
            isInvited: isInvited,
            isBanned: session.bannedParticipants.some(b => b.userId.toString() === req.user.id),
            isModerator: session.moderators.some(m => m.userId.toString() === req.user.id)
          },
          joinUrl: session.generateInviteLink(),
          createdAt: session.createdAt,
          updatedAt: session.updatedAt
        }
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('❌ Erreur récupération session:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur lors de la récupération de la session',
      code: 'SESSION_FETCH_ERROR',
      error: error.message
    });
  }
});

/**
 * @route   POST /api/communications/sessions/:sessionId/join
 * @desc    Rejoindre une session de communication
 * @access  Private (avec vérification d'accès)
 */
router.post('/sessions/:sessionId/join', canJoinSession, async (req, res) => {
  try {
    const session = req.communicationSession;
    const { peerId, password } = req.body;
    
    // Vérifier le mot de passe si nécessaire
    if (session.accessType === 'password_protected' && session.password) {
      if (!password || password !== session.password) {
        return res.status(403).json({
          success: false,
          message: 'Mot de passe incorrect',
          code: 'INVALID_PASSWORD'
        });
      }
    }

    // link_only : le code a deja ete verifie via /verify-join-code avant ce call
    // On laisse passer - pas de double verification ici
    
    // Vérifier si l'utilisateur est déjà dans la session
    if (session.isActiveParticipant(req.user.id)) {
      return res.status(200).json({
        success: true,
        message: 'Déjà connecté à la session',
        code: 'ALREADY_JOINED',
        data: {
          sessionId: session.sessionId,
          role: 'participant'
        }
      });
    }
    
    // Ajouter l'utilisateur comme participant
    const participant = session.addParticipant(req.user.id, peerId);
    
    // Mettre à jour le statut si c'est le premier participant et que la session est programmée
    if (session.status === 'scheduled' && session.currentParticipants > 0) {
      session.status = 'active';
      session.actualStart = session.actualStart || new Date();
    }
    
    // Mettre à jour les invitations
    const inviteIndex = session.invitedParticipants.findIndex(
      inv => (inv.userId && inv.userId.toString() === req.user.id) || 
             (inv.email && inv.email.toLowerCase() === req.user.email.toLowerCase())
    );
    
    if (inviteIndex !== -1) {
      session.invitedParticipants[inviteIndex].status = 'accepted';
    }
    
    await session.save();
    
    // 🔥 DIFFUSER L'ÉVÉNEMENT - PARTICIPANT REJOINT
    if (broadcastSessionEvent) {
      broadcastSessionEvent('session:participant-count-updated', {
        sessionId: session.sessionId,
        currentParticipants: session.currentParticipants,
        maxParticipants: session.maxParticipants
      });
      console.log('✅ Événement participant joined diffusé');
    }
    
    // Populer les informations de l'utilisateur
    await session.populate('participants.userId', 'firstname lastname email userType');
    
    res.json({
      success: true,
      message: 'Session rejointe avec succès',
      data: {
        session: {
          id: session._id,
          sessionId: session.sessionId,
          title: session.title,
          status: session.status,
          currentParticipants: session.currentParticipants,
          maxParticipants: session.maxParticipants,
          participant: {
            userId: req.user.id,
            role: participant.role,
            joinedAt: participant.joinedAt,
            peerId: participant.peerId
          },
          activeParticipants: session.getActiveParticipants().map(p => ({
            userId: p.userId._id,
            name: `${p.userId.firstname} ${p.userId.lastname}`,
            role: p.role,
            mediaState: p.mediaState
          })),
          networkConfig: session.networkConfig
        }
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('❌ Erreur rejoindre session:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur lors de la connexion à la session',
      code: 'JOIN_SESSION_ERROR',
      error: error.message
    });
  }
});

/**
 * @route   POST /api/communications/sessions/:sessionId/leave
 * @desc    Quitter une session de communication
 * @access  Private (doit être participant)
 */
router.post('/sessions/:sessionId/leave', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const session = await CommunicationSession.findById(sessionId);
    
    if (!session) {
      return res.status(404).json({
        success: false,
        message: 'Session non trouvée',
        code: 'SESSION_NOT_FOUND'
      });
    }
    
    // Vérifier si l'utilisateur est dans la session
    if (!session.isActiveParticipant(req.user.id)) {
      return res.status(400).json({
        success: false,
        message: 'Vous n\'êtes pas dans cette session',
        code: 'NOT_IN_SESSION'
      });
    }
    
    // Retirer l'utilisateur
    session.removeParticipant(req.user.id);
    
    // Si c'est le créateur qui quitte, désigner un nouveau host ou terminer la session
    if (session.creator.toString() === req.user.id && session.currentParticipants > 0) {
      // Trouver un autre participant pour devenir host
      const nextHost = session.getActiveParticipants().find(p => p.userId.toString() !== req.user.id);
      
      if (nextHost) {
        nextHost.role = 'host';
        session.creator = nextHost.userId;
      } else {
        // Plus de participants, terminer la session
        session.status = 'ended';
        session.actualEnd = new Date();
      }
    }
    
    // Si plus de participants, terminer la session
    if (session.currentParticipants === 0) {
      session.status = 'ended';
      session.actualEnd = new Date();
    }
    
    await session.save();
    
    // 🔥 DIFFUSER L'ÉVÉNEMENT - PARTICIPANT QUITTÉ
    if (broadcastSessionEvent) {
      broadcastSessionEvent('session:participant-count-updated', {
        sessionId: session.sessionId,
        currentParticipants: session.currentParticipants,
        maxParticipants: session.maxParticipants
      });
    }
    
    res.json({
      success: true,
      message: 'Session quittée avec succès',
      data: {
        sessionId: session.sessionId,
        currentParticipants: session.currentParticipants,
        status: session.status
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('❌ Erreur quitter session:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur lors de la déconnexion de la session',
      code: 'LEAVE_SESSION_ERROR',
      error: error.message
    });
  }
});

/**
 * @route   PUT /api/communications/sessions/:sessionId
 * @desc    Mettre à jour une session de communication
 * @access  Private (host/moderator/admin seulement)
 */
router.put('/sessions/:sessionId', canManageSession, validateSessionParams, async (req, res) => {
  try {
    const { sessionId } = req.params;
    const updates = req.body;
    
    const session = await CommunicationSession.findById(sessionId);
    
    if (!session) {
      return res.status(404).json({
        success: false,
        message: 'Session non trouvée',
        code: 'SESSION_NOT_FOUND'
      });
    }
    
    // Vérifier quelles mises à jour sont autorisées
    const allowedUpdates = [
      'title',
      'description',
      'maxParticipants',
      'accessType',
      'password',
      'scheduledEnd',
      'tags',
      'category',
      'language',
      'timezone',
      'isLocked',
      'isRecording',
      'networkConfig'
    ];
    
    // Admins peuvent tout modifier
    if (req.user.userType !== 'admin') {
      // Hosts peuvent modifier les paramètres de base
      if (req.isSessionHost) {
        // Hosts peuvent tout sauf networkConfig avancé
        const hostAllowed = allowedUpdates.filter(u => u !== 'networkConfig');
        Object.keys(updates).forEach(key => {
          if (!hostAllowed.includes(key)) {
            delete updates[key];
          }
        });
      } else if (req.isSessionModerator) {
        // Modérateurs peuvent seulement verrouiller/déverrouiller
        const moderatorAllowed = ['isLocked'];
        Object.keys(updates).forEach(key => {
          if (!moderatorAllowed.includes(key)) {
            delete updates[key];
          }
        });
      }
    }
    
    // Appliquer les mises à jour
    Object.keys(updates).forEach(key => {
      session[key] = updates[key];
    });
    
    await session.save();
    await session.populate('creator', 'firstname lastname email');
    
    // 🔥 DIFFUSER L'ÉVÉNEMENT - SESSION MISE À JOUR
    if (broadcastSessionEvent) {
      broadcastSessionEvent('session:updated', {
        session: {
          id: session._id,
          sessionId: session.sessionId,
          title: session.title,
          description: session.description,
          sessionType: session.sessionType,
          category: session.category,
          status: session.status,
          maxParticipants: session.maxParticipants,
          currentParticipants: session.currentParticipants,
          isLocked: session.isLocked,
          updatedAt: session.updatedAt
        }
      });
      console.log('✅ Événement session:updated diffusé');
    }
    
    res.json({
      success: true,
      message: 'Session mise à jour avec succès',
      data: {
        session: {
          id: session._id,
          sessionId: session.sessionId,
          title: session.title,
          description: session.description,
          maxParticipants: session.maxParticipants,
          accessType: session.accessType,
          isLocked: session.isLocked,
          isRecording: session.isRecording,
          updatedAt: session.updatedAt
        }
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('❌ Erreur mise à jour session:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur lors de la mise à jour de la session',
      code: 'SESSION_UPDATE_ERROR',
      error: error.message
    });
  }
});

/**
 * @route   DELETE /api/communications/sessions/:sessionId
 * @desc    Supprimer (terminer) une session de communication
 * @access  Private (host/admin seulement)
 */
router.delete('/sessions/:sessionId', canManageSession, async (req, res) => {
  try {
    const { sessionId } = req.params;
    const session = await CommunicationSession.findById(sessionId);
    
    if (!session) {
      return res.status(404).json({
        success: false,
        message: 'Session non trouvée',
        code: 'SESSION_NOT_FOUND'
      });
    }
    
    // Marquer comme terminée plutôt que supprimer physiquement
    session.status = 'ended';
    session.actualEnd = new Date();
    session.deletedAt = new Date();
    
    await session.save();
    
    // 🔥 DIFFUSER L'ÉVÉNEMENT - SESSION SUPPRIMÉE
    if (broadcastSessionEvent) {
      broadcastSessionEvent('session:deleted', {
        sessionId: session.sessionId
      });
      console.log('✅ Événement session:deleted diffusé');
    }
    
    res.json({
      success: true,
      message: 'Session terminée avec succès',
      data: {
        sessionId: session.sessionId,
        endedAt: session.actualEnd,
        duration: session.duration
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('❌ Erreur suppression session:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur lors de la terminaison de la session',
      code: 'SESSION_DELETE_ERROR',
      error: error.message
    });
  }
});

/**
 * @route   POST /api/communications/sessions/:sessionId/invite
 * @desc    Inviter des utilisateurs à une session
 * @access  Private (host/moderator/admin seulement)
 */
router.post('/sessions/:sessionId/invite', canManageSession, async (req, res) => {
  try {
    const { sessionId } = req.params;
    const { emails = [], userIds = [] } = req.body;
    
    const session = await CommunicationSession.findById(sessionId);
    
    if (!session) {
      return res.status(404).json({
        success: false,
        message: 'Session non trouvée',
        code: 'SESSION_NOT_FOUND'
      });
    }
    
    // Trouver les utilisateurs existants par userId
    const existingUsers = await User.find({ 
      _id: { $in: userIds } 
    }).select('_id email');
    
    // Ajouter les invitations
    const newInvitations = [];
    
    // Invitations par userId
    existingUsers.forEach(user => {
      const alreadyInvited = session.invitedParticipants.some(
        inv => inv.userId && inv.userId.toString() === user._id.toString()
      );
      
      if (!alreadyInvited && !session.isActiveParticipant(user._id)) {
        newInvitations.push({
          userId: user._id,
          email: user.email,
          status: 'pending'
        });
      }
    });
    
    // Invitations par email
    emails.forEach(email => {
      const alreadyInvited = session.invitedParticipants.some(
        inv => inv.email && inv.email.toLowerCase() === email.toLowerCase()
      );
      
      if (!alreadyInvited) {
        newInvitations.push({
          email: email.toLowerCase(),
          status: 'pending'
        });
      }
    });
    
    // Ajouter les nouvelles invitations
    session.invitedParticipants.push(...newInvitations);
    await session.save();
    
    res.json({
      success: true,
      message: `${newInvitations.length} invitations envoyées`,
      data: {
        sessionId: session.sessionId,
        invitations: newInvitations,
        totalInvited: session.invitedParticipants.length
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('❌ Erreur envoi invitations:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur lors de l\'envoi des invitations',
      code: 'INVITE_ERROR',
      error: error.message
    });
  }
});

/**
 * @route   POST /api/communications/sessions/:sessionId/participants/:userId/mute
 * @desc    Rendre muet un participant
 * @access  Private (host/moderator/admin seulement)
 */
router.post('/sessions/:sessionId/participants/:userId/mute', canManageSession, async (req, res) => {
  try {
    const { sessionId, userId } = req.params;
    const { audio = true, video = false } = req.body;
    
    const session = await CommunicationSession.findById(sessionId);
    
    if (!session) {
      return res.status(404).json({
        success: false,
        message: 'Session non trouvée',
        code: 'SESSION_NOT_FOUND'
      });
    }
    
    // Trouver le participant
    const participant = session.participants.find(
      p => p.userId.toString() === userId && !p.leftAt
    );
    
    if (!participant) {
      return res.status(404).json({
        success: false,
        message: 'Participant non trouvé dans la session',
        code: 'PARTICIPANT_NOT_FOUND'
      });
    }
    
    // Ne pas permettre de muter le host sauf par admin
    if (participant.role === 'host' && req.user.userType !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Impossible de rendre muet le host de la session',
        code: 'CANNOT_MUTE_HOST'
      });
    }
    
    // Mettre à jour l'état média
    if (audio) participant.mediaState.audio = false;
    if (video) participant.mediaState.video = false;
    
    await session.save();
    
    res.json({
      success: true,
      message: `Participant ${audio ? 'audio' : ''}${audio && video ? ' et ' : ''}${video ? 'vidéo' : ''} rendu muet`,
      data: {
        participantId: userId,
        mediaState: participant.mediaState,
        mutedBy: req.user.id,
        mutedAt: new Date()
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('❌ Erreur mute participant:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur lors de la mise en sourdine du participant',
      code: 'MUTE_ERROR',
      error: error.message
    });
  }
});

/**
 * @route   POST /api/communications/sessions/:sessionId/participants/:userId/remove
 * @desc    Retirer un participant de la session
 * @access  Private (host/moderator/admin seulement)
 */
router.post('/sessions/:sessionId/participants/:userId/remove', canManageSession, async (req, res) => {
  try {
    const { sessionId, userId } = req.params;
    const { reason } = req.body;
    
    const session = await CommunicationSession.findById(sessionId);
    
    if (!session) {
      return res.status(404).json({
        success: false,
        message: 'Session non trouvée',
        code: 'SESSION_NOT_FOUND'
      });
    }
    
    // Ne pas permettre de retirer le host sauf par admin
    const participant = session.participants.find(
      p => p.userId.toString() === userId && !p.leftAt
    );
    
    if (!participant) {
      return res.status(404).json({
        success: false,
        message: 'Participant non trouvé dans la session',
        code: 'PARTICIPANT_NOT_FOUND'
      });
    }
    
    if (participant.role === 'host' && req.user.userType !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Impossible de retirer le host de la session',
        code: 'CANNOT_REMOVE_HOST'
      });
    }
    
    // Retirer le participant
    session.removeParticipant(userId);
    
    // Ajouter à la liste des bannis si nécessaire
    if (req.body.ban) {
      session.bannedParticipants.push({
        userId,
        bannedBy: req.user.id,
        reason: reason || 'Retiré par le modérateur',
        duration: req.body.banDuration || 60 // 1 heure par défaut
      });
    }
    
    await session.save();
    
    res.json({
      success: true,
      message: 'Participant retiré avec succès',
      data: {
        participantId: userId,
        removedBy: req.user.id,
        removedAt: new Date(),
        banned: !!req.body.ban,
        reason
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('❌ Erreur retrait participant:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur lors du retrait du participant',
      code: 'REMOVE_ERROR',
      error: error.message
    });
  }
});

/**
 * @route   GET /api/communications/stats
 * @desc    Récupérer les statistiques des communications
 * @access  Private (admin seulement)
 */
router.get('/stats', async (req, res) => {
  try {
    // Vérifier les droits admin
    if (req.user.userType !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Accès réservé aux administrateurs',
        code: 'ADMIN_ONLY'
      });
    }
    
    const [
      totalSessions,
      activeSessions,
      scheduledSessions,
      endedSessions,
      totalParticipants,
      averageParticipants,
      peakConcurrent,
      sessionsByType,
      sessionsByCategory,
      recentSessions,
      topCreators
    ] = await Promise.all([
      // Statistiques de base
      CommunicationSession.countDocuments({ deletedAt: { $exists: false } }),
      CommunicationSession.countDocuments({ 
        status: 'active',
        deletedAt: { $exists: false }
      }),
      CommunicationSession.countDocuments({ 
        status: 'scheduled',
        deletedAt: { $exists: false }
      }),
      CommunicationSession.countDocuments({ 
        status: 'ended',
        deletedAt: { $exists: false }
      }),
      
      // Statistiques participants
      CommunicationSession.aggregate([
        { $match: { deletedAt: { $exists: false } } },
        { $unwind: '$participants' },
        { $match: { 'participants.leftAt': { $exists: false } } },
        { $count: 'total' }
      ]),
      
      CommunicationSession.aggregate([
        { $match: { deletedAt: { $exists: false }, status: 'ended' } },
        { 
          $project: {
            participantCount: { 
              $size: { 
                $filter: {
                  input: '$participants',
                  as: 'p',
                  cond: { $not: { $ifNull: ['$$p.leftAt', false] } }
                }
              }
            }
          }
        },
        { $group: { _id: null, avg: { $avg: '$participantCount' } } }
      ]),
      
      CommunicationSession.aggregate([
        { $match: { deletedAt: { $exists: false } } },
        { 
          $project: {
            peak: '$stats.peakParticipants'
          }
        },
        { $group: { _id: null, max: { $max: '$peak' } } }
      ]),
      
      // Distribution par type
      CommunicationSession.aggregate([
        { $match: { deletedAt: { $exists: false } } },
        { $group: { _id: '$sessionType', count: { $sum: 1 } } },
        { $sort: { count: -1 } }
      ]),
      
      // Distribution par catégorie
      CommunicationSession.aggregate([
        { $match: { deletedAt: { $exists: false } } },
        { $group: { _id: '$category', count: { $sum: 1 } } },
        { $sort: { count: -1 } }
      ]),
      
      // Sessions récentes
      CommunicationSession.find({ deletedAt: { $exists: false } })
        .populate('creator', 'firstname lastname userType')
        .sort({ createdAt: -1 })
        .limit(10)
        .lean(),
      
      // Top créateurs
      CommunicationSession.aggregate([
        { $match: { deletedAt: { $exists: false } } },
        { $group: { 
          _id: '$creator', 
          count: { $sum: 1 },
          totalParticipants: { $sum: { $size: '$participants' } }
        }},
        { $sort: { count: -1 } },
        { $limit: 5 },
        { $lookup: {
          from: 'users',
          localField: '_id',
          foreignField: '_id',
          as: 'creatorInfo'
        }},
        { $unwind: '$creatorInfo' },
        { $project: {
          creatorId: '$_id',
          creatorName: { 
            $concat: ['$creatorInfo.firstname', ' ', '$creatorInfo.lastname']
          },
          creatorType: '$creatorInfo.userType',
          sessionCount: '$count',
          totalParticipants: '$totalParticipants'
        }}
      ])
    ]);
    
    res.json({
      success: true,
      data: {
        overview: {
          totalSessions,
          activeSessions,
          scheduledSessions,
          endedSessions,
          totalParticipants: totalParticipants[0]?.total || 0,
          averageParticipants: Math.round(averageParticipants[0]?.avg || 0),
          peakConcurrent: peakConcurrent[0]?.max || 0,
          utilizationRate: totalSessions > 0 
            ? Math.round((activeSessions / totalSessions) * 100) 
            : 0
        },
        distribution: {
          byType: sessionsByType.reduce((acc, curr) => {
            acc[curr._id] = curr.count;
            return acc;
          }, {}),
          byCategory: sessionsByCategory.reduce((acc, curr) => {
            acc[curr._id] = curr.count;
            return acc;
          }, {})
        },
        recentSessions: recentSessions.map(session => ({
          id: session._id,
          sessionId: session.sessionId,
          title: session.title,
          sessionType: session.sessionType,
          status: session.status,
          creator: session.creator,
          currentParticipants: session.participants?.filter(p => !p.leftAt).length || 0,
          maxParticipants: session.maxParticipants,
          createdAt: session.createdAt
        })),
        topCreators,
        timestamp: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('❌ Erreur statistiques communications:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur lors de la récupération des statistiques',
      code: 'STATS_ERROR',
      error: error.message
    });
  }
});


/**
 * @route   GET /api/communications/sessions/join-by-link/:sessionId
 * @access  Private
 */
router.get('/sessions/join-by-link/:sessionId', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const session = await CommunicationSession.findOne({
      $or: [{ sessionId }, { _id: sessionId.match(/^[a-f\d]{24}$/i) ? sessionId : null }],
      deletedAt: { $exists: false }
    }).populate('creator', 'firstname lastname speciality');
    if (!session) return res.status(404).json({ success: false, message: 'Session introuvable', code: 'SESSION_NOT_FOUND' });
    if (['ended', 'canceled'].includes(session.status)) return res.status(410).json({ success: false, message: 'Session terminee', code: 'SESSION_ENDED' });
    const isCreator = session.creator._id.toString() === req.user.id;
    res.json({ success: true, data: { session: {
      id: session._id, sessionId: session.sessionId, title: session.title,
      description: session.description, sessionType: session.sessionType,
      mediaType: session.mediaType, accessType: session.accessType, status: session.status,
      creator: { id: session.creator._id, name: `${session.creator.firstname} ${session.creator.lastname}`, speciality: session.creator.speciality },
      currentParticipants: session.participants.filter(p => !p.leftAt).length,
      maxParticipants: session.maxParticipants, scheduledStart: session.scheduledStart,
      isLocked: session.isLocked, isCreator,
      requiresCode: session.accessType === 'link_only' && !isCreator,
      requiresPassword: session.accessType === 'password_protected'
    }}, timestamp: new Date().toISOString() });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur', code: 'SERVER_ERROR' });
  }
});

/**
 * @route   POST /api/communications/sessions/verify-join-code/:sessionId
 * @access  Private
 */
router.post('/sessions/verify-join-code/:sessionId', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const { code } = req.body;
    if (!code || !/^\d{6}$/.test(String(code).trim()))
      return res.status(400).json({ success: false, message: 'Code invalide (6 chiffres)', code: 'INVALID_CODE_FORMAT' });
    const session = await CommunicationSession.findOne({
      $or: [{ sessionId }, { _id: sessionId.match(/^[a-f\d]{24}$/i) ? sessionId : null }],
      deletedAt: { $exists: false }
    });
    if (!session) return res.status(404).json({ success: false, message: 'Session introuvable', code: 'SESSION_NOT_FOUND' });
    if (['ended', 'canceled'].includes(session.status)) return res.status(410).json({ success: false, message: 'Session terminee', code: 'SESSION_ENDED' });
    if (session.accessType !== 'link_only') return res.status(400).json({ success: false, message: 'Pas de code requis', code: 'NO_CODE_REQUIRED' });
    if (session.isLocked) return res.status(403).json({ success: false, message: 'Salle verrouillee', code: 'SESSION_LOCKED' });
    if (session.creator.toString() === req.user.id) return res.json({ success: true, verified: true });
    if (!session.joinCode || session.joinCode !== String(code).trim())
      return res.status(403).json({ success: false, message: 'Code incorrect', code: 'WRONG_CODE' });
    res.json({ success: true, verified: true });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur serveur', code: 'SERVER_ERROR' });
  }
});

/**
 * @route   POST /api/communications/sessions/:sessionId/generate-invite
 * @desc    Générer/partager un lien d'invitation et optionnellement inviter des emails
 * @access  Private (host/admin)
 */
router.post('/sessions/:sessionId/generate-invite', canManageSession, async (req, res) => {
  try {
    const { sessionId } = req.params;
    const { emails = [] } = req.body;
    const session = await CommunicationSession.findById(sessionId);

    if (!session) {
      return res.status(404).json({ success: false, message: 'Session non trouvée' });
    }

    // Ajouter les emails invités (sans doublon)
    if (emails.length > 0) {
      const existingEmails = session.invitedParticipants.map(i => i.email);
      const users = await User.find({ email: { $in: emails } }).select('_id email');

      emails.forEach(email => {
        const normalized = email.toLowerCase().trim();
        if (!existingEmails.includes(normalized)) {
          const matchedUser = users.find(u => u.email === normalized);
          session.invitedParticipants.push({
            userId: matchedUser ? matchedUser._id : undefined,
            email:  normalized,
            status: 'pending'
          });
        }
      });
      await session.save();
    }

    const inviteLink = session.generateInviteLink();

    res.json({
      success: true,
      message: "Lien d'invitation prêt",
      data: {
        inviteLink,
        sessionId:    session.sessionId,
        accessType:   session.accessType,
        invitedCount: session.invitedParticipants.length,
        expiresAt:    session.scheduledEnd || null,
        qrData:       inviteLink
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('\u274c Erreur generate-invite:', error);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

  return router;
}; // fin createCommunicationRouter