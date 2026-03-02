// middleware/communicationMiddleware.js
const jwt = require('jsonwebtoken');
const CommunicationSession = require('../models/CommunicationSession');
const User = require('../models/User');

/**
 * Middleware d'authentification pour les communications
 * Vérifie le token JWT et enrichit req.user
 */
async function authenticateCommunication(req, res, next) {
  try {
    const token = req.header('Authorization')?.split(' ')[1];
    
    if (!token) {
      return res.status(401).json({ 
        success: false, 
        message: 'Token manquant', 
        code: 'COMM_NO_TOKEN' 
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.user.id).select('-password');
    
    if (!user) {
      return res.status(401).json({ 
        success: false, 
        message: 'Utilisateur non trouvé', 
        code: 'COMM_USER_NOT_FOUND' 
      });
    }

    req.user = {
      id: user._id.toString(),
      userType: user.userType,
      fullname: `${user.firstname} ${user.lastname}`,
      email: user.email,
      speciality: user.speciality || null
    };

    next();
  } catch (error) {
    console.error('❌ Erreur authentification communication:', error);
    
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({ 
        success: false, 
        message: 'Token invalide', 
        code: 'COMM_INVALID_TOKEN' 
      });
    }
    
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({ 
        success: false, 
        message: 'Token expiré', 
        code: 'COMM_TOKEN_EXPIRED' 
      });
    }
    
    res.status(500).json({ 
      success: false, 
      message: 'Erreur serveur', 
      code: 'COMM_SERVER_ERROR' 
    });
  }
}

/**
 * Vérifie si l'utilisateur peut créer une session
 * Règles métier spécifiques aux communications
 */
async function canCreateSession(req, res, next) {
  const { sessionType, maxParticipants, isPublic } = req.body;
  
  // Vérifications communes
  if (!sessionType || !['one-to-one', 'group', 'conference'].includes(sessionType)) {
    return res.status(400).json({ 
      success: false, 
      message: 'Type de session invalide', 
      code: 'COMM_INVALID_SESSION_TYPE' 
    });
  }

  if (maxParticipants && (maxParticipants < 2 || maxParticipants > 100)) {
    return res.status(400).json({ 
      success: false, 
      message: 'Nombre de participants invalide (2-100)', 
      code: 'COMM_INVALID_PARTICIPANTS' 
    });
  }

  // Règles spécifiques par rôle
  switch (req.user.userType) {
    case 'admin':
      // Admins: pas de restrictions
      break;
      
    case 'medecin':
      // Médecins: limitations raisonnables
      if (maxParticipants && maxParticipants > 50) {
        return res.status(403).json({ 
          success: false, 
          message: 'Médecins limités à 50 participants maximum', 
          code: 'COMM_DOCTOR_LIMIT' 
        });
      }
      break;
      
    case 'patient':
      // Patients: limitations plus strictes
      if (sessionType !== 'one-to-one' && maxParticipants && maxParticipants > 10) {
        return res.status(403).json({ 
          success: false, 
          message: 'Patients limités à 10 participants maximum', 
          code: 'COMM_PATIENT_LIMIT' 
        });
      }
      break;
      
    default:
      return res.status(403).json({ 
        success: false, 
        message: 'Rôle utilisateur non reconnu', 
        code: 'COMM_UNKNOWN_ROLE' 
      });
  }

  // Vérifier la fréquence de création (anti-spam)
  const recentSessions = await CommunicationSession.countDocuments({
    creator: req.user.id,
    createdAt: { $gte: new Date(Date.now() - 86400000) } // 24h
  });

  if (recentSessions >= 50) {
    return res.status(429).json({ 
      success: false, 
      message: 'Limite atteinte (50 sessions/24h)', 
      code: 'COMM_RATE_LIMIT' 
    });
  }

  next();
}

/**
 * Vérifie si l'utilisateur peut rejoindre une session
 */
async function canJoinSession(req, res, next) {
  const { sessionId } = req.params;
  
  try {
    const session = await CommunicationSession.findById(sessionId);
    
    if (!session) {
      return res.status(404).json({ 
        success: false, 
        message: 'Session non trouvée', 
        code: 'COMM_SESSION_NOT_FOUND' 
      });
    }

    // Vérifier l'état de la session
    if (session.status === 'ended') {
      return res.status(403).json({ 
        success: false, 
        message: 'Session terminée', 
        code: 'COMM_SESSION_ENDED' 
      });
    }

    if (session.status === 'scheduled' && new Date() < session.scheduledStart) {
      return res.status(403).json({ 
        success: false, 
        message: 'Session pas encore commencée', 
        code: 'COMM_SESSION_NOT_STARTED' 
      });
    }

    // Vérifier les restrictions d'accès
    if (session.accessType === 'private') {
      // Sessions privées: seulement les invités peuvent rejoindre
      const isInvited = session.invitedParticipants.some(
        invite => invite.userId.toString() === req.user.id
      );
      
      if (!isInvited && session.creator.toString() !== req.user.id) {
        return res.status(403).json({ 
          success: false, 
          message: 'Accès non autorisé à cette session privée', 
          code: 'COMM_PRIVATE_SESSION' 
        });
      }
    }

    // Verifier la capacite - participants ACTIFS seulement (pas ceux qui sont partis)
    const activeCount = session.participants.filter(p => !p.leftAt).length;
    if (activeCount >= session.maxParticipants) {
      return res.status(403).json({ 
        success: false, 
        message: 'Session pleine', 
        code: 'COMM_SESSION_FULL' 
      });
    }

    // Vérifier les bannissements
    const isBanned = session.bannedParticipants.some(
      banned => banned.userId.toString() === req.user.id
    );
    
    if (isBanned) {
      return res.status(403).json({ 
        success: false, 
        message: 'Vous avez été exclu de cette session', 
        code: 'COMM_USER_BANNED' 
      });
    }

    // Stocker la session dans la requête pour réutilisation
    req.communicationSession = session;
    next();
  } catch (error) {
    console.error('❌ Erreur vérification session:', error);
    res.status(500).json({ 
      success: false, 
      message: 'Erreur serveur', 
      code: 'COMM_SERVER_ERROR' 
    });
  }
}

/**
 * Vérifie si l'utilisateur peut gérer une session (host/moderator)
 */
async function canManageSession(req, res, next) {
  const { sessionId } = req.params;
  
  try {
    const session = await CommunicationSession.findById(sessionId);
    
    if (!session) {
      return res.status(404).json({ 
        success: false, 
        message: 'Session non trouvée', 
        code: 'COMM_SESSION_NOT_FOUND' 
      });
    }

    // Le créateur peut toujours gérer
    if (session.creator.toString() === req.user.id) {
      req.isSessionHost = true;
      return next();
    }

    // Vérifier si l'utilisateur est modérateur
    const isModerator = session.moderators.some(
      mod => mod.userId.toString() === req.user.id
    );
    
    if (isModerator) {
      req.isSessionModerator = true;
      return next();
    }

    // Admin peuvent gérer n'importe quelle session
    if (req.user.userType === 'admin') {
      req.isSessionAdmin = true;
      return next();
    }

    return res.status(403).json({ 
      success: false, 
      message: 'Droits insuffisants pour gérer cette session', 
      code: 'COMM_INSUFFICIENT_PERMISSIONS' 
    });
  } catch (error) {
    console.error('❌ Erreur vérification gestion session:', error);
    res.status(500).json({ 
      success: false, 
      message: 'Erreur serveur', 
      code: 'COMM_SERVER_ERROR' 
    });
  }
}

/**
 * Middleware de validation des paramètres de session
 */
function validateSessionParams(req, res, next) {
  const {
    title,
    sessionType,
    mediaType,
    maxParticipants,
    accessType,
    password,
    scheduledStart
  } = req.body;

  // Validation du titre
  if (!title || title.trim().length < 3 || title.trim().length > 100) {
    return res.status(400).json({ 
      success: false, 
      message: 'Titre invalide (3-100 caractères)', 
      code: 'COMM_INVALID_TITLE' 
    });
  }

  // Validation du type de session
  const validSessionTypes = ['one-to-one', 'group', 'conference'];
  if (!validSessionTypes.includes(sessionType)) {
    return res.status(400).json({ 
      success: false, 
      message: `Type de session invalide. Options: ${validSessionTypes.join(', ')}`, 
      code: 'COMM_INVALID_SESSION_TYPE' 
    });
  }

  // Validation du type de média
  const validMediaTypes = ['video', 'audio', 'mixed', 'screen_share'];
  if (mediaType && !validMediaTypes.includes(mediaType)) {
    return res.status(400).json({ 
      success: false, 
      message: `Type de média invalide. Options: ${validMediaTypes.join(', ')}`, 
      code: 'COMM_INVALID_MEDIA_TYPE' 
    });
  }

  // Validation du nombre maximum de participants
  if (maxParticipants && (maxParticipants < 2 || maxParticipants > 1000)) {
    return res.status(400).json({ 
      success: false, 
      message: 'Nombre de participants invalide (2-1000)', 
      code: 'COMM_INVALID_PARTICIPANTS' 
    });
  }

  // Validation du type d'accès
  const validAccessTypes = ['public', 'private', 'password_protected', 'link_only'];
  if (accessType && !validAccessTypes.includes(accessType)) {
    return res.status(400).json({ 
      success: false, 
      message: `Type d'accès invalide. Options: ${validAccessTypes.join(', ')}`, 
      code: 'COMM_INVALID_ACCESS_TYPE' 
    });
  }

  // Validation du mot de passe si nécessaire
  if (accessType === 'password_protected' && (!password || password.length < 4)) {
    return res.status(400).json({ 
      success: false, 
      message: 'Mot de passe requis (min 4 caractères) pour les sessions protégées', 
      code: 'COMM_PASSWORD_REQUIRED' 
    });
  }

  // Validation de la date de début programmée
  if (scheduledStart) {
    const scheduledDate = new Date(scheduledStart);
    if (isNaN(scheduledDate.getTime())) {
      return res.status(400).json({ 
        success: false, 
        message: 'Date de début invalide', 
        code: 'COMM_INVALID_SCHEDULE' 
      });
    }
    
    // Ne pas permettre de programmer dans le passé
    if (scheduledDate < new Date()) {
      return res.status(400).json({ 
        success: false, 
        message: 'La session doit être programmée dans le futur', 
        code: 'COMM_PAST_SCHEDULE' 
      });
    }
  }

  next();
}

/**
 * Middleware de log pour les communications
 */
function logCommunication(req, res, next) {
  const startTime = Date.now();
  
  res.on('finish', () => {
    const duration = Date.now() - startTime;
    
    console.log(`📞 Communication [${req.method}] ${req.originalUrl} - ${res.statusCode} - ${duration}ms`, {
      userId: req.user?.id,
      userType: req.user?.userType,
      timestamp: new Date().toISOString(),
      ip: req.ip,
      userAgent: req.get('User-Agent')
    });
  });
  
  next();
}

module.exports = {
  authenticateCommunication,
  canCreateSession,
  canJoinSession,
  canManageSession,
  validateSessionParams,
  logCommunication
};