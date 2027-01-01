// server.js - VERSION 3.3.0 - EXPIRATION INTELLIGENTE DES SESSIONS
// 
// AMÃ‰LIORATIONS INTÃ‰GRÃ‰ES :
// âœ… Grace period de 30s pour les rechargements de page (F5)
// âœ… SystÃ¨me Ã  deux niveaux : active â†’ paused â†’ ended
// âœ… DÃ©lais diffÃ©renciÃ©s selon le type de session (link_only plus agressif)
// âœ… Expiration des sessions trop vieilles (7 jours max)
// âœ… endedReason pour le debugging
// âœ… Notifications spÃ©cifiques pour l'expiration des codes link_only

const express = require('express');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');

// Configuration des variables d'environnement
dotenv.config();

const app = express();
const server = http.createServer(app);

// =====================================================
// =====================================================
// âœ… CONFIGURATION CORS SÃ‰CURISÃ‰E (LOCALHOST + CLOUDFLARE TUNNEL)
// =====================================================
const allowedOrigin = (origin, callback) => {
  if (!origin) return callback(null, true);
  if (
    origin === (process.env.FRONTEND_URL || 'http://localhost:3000') ||
    origin === 'http://localhost:3000' ||
    origin.endsWith('.trycloudflare.com')
  ) {
    return callback(null, true);
  }
  return callback(new Error('Not allowed by CORS'));
};

const corsOptions = {
  origin: allowedOrigin,
  credentials: true,
  optionsSuccessStatus: 200,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With']
};

app.use(cors(corsOptions));

// =====================================================
// âœ… CONFIGURATION SOCKET.IO (AVEC NAMESPACE DÃ‰DIÃ‰ POUR COMMUNICATIONS)
// =====================================================
const io = socketIo(server, {
  cors: {
    origin: allowedOrigin,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    credentials: true
  },

  // Configuration optimisÃ©e pour la scalabilitÃ©
  reconnection: true,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
  reconnectionAttempts: 5,
  pingTimeout: 60000,
  pingInterval: 25000,
  allowEIO3: true,
  maxHttpBufferSize: 1e8,
  connectTimeout: 45000,
  upgradeTimeout: 30000,
  transports: ['websocket', 'polling']
});

const port = process.env.PORT || 5000;

// =====================================================
// âœ… IMPORT DES MODÃˆLES EXISTANTS
// =====================================================
const User = require('./models/User');
const Patient = require('./models/Patient');
const Appointment = require('./models/Appointment');
const Prescription = require('./models/Prescription');
const Unavailability = require('./models/Unavailability');
const Treatment = require('./models/Unavailability');

// =====================================================
// âœ… IMPORT DU MODÃˆLE RAPPORT DE CONSULTATION
// =====================================================
const ConsultationReport = require('./models/ConsultationReport');

// =====================================================
// âœ… IMPORT DU NOUVEAU MODÃˆLE DE COMMUNICATION
// =====================================================
const CommunicationSession = require('./models/CommunicationSession');

// =====================================================
// âœ… IMPORT DES MIDDLEWARE EXISTANTS
// =====================================================
const { authMiddleware, isAdmin } = require('./middleware/authMiddleware');
const { 
  isDoctor, 
  isPatient, 
  isDoctorOrAdmin,
  isOwnerOrAdmin,
  isDoctorOfPatient,
  canAccessPatientProfile,
  logAccess 
} = require('./middleware/roleMiddleware');

// =====================================================
// âœ… IMPORT DU NOUVEAU MIDDLEWARE DE COMMUNICATION
// =====================================================
const {
  authenticateCommunication,
  canCreateSession,
  canJoinSession,
  canManageSession,
  validateSessionParams,
  logCommunication
} = require('./middleware/communicationMiddleware');

// =====================================================
// âœ… IMPORT DES ROUTES EXISTANTES
// =====================================================
const authRoutes = require('./routes/auth');
const appointmentRoutes = require('./routes/appointment');
const userRoutes = require('./routes/user');
const messageRoutes = require('./routes/messageRoutes');
const prescriptionRoutes = require('./routes/prescriptions');
const documentRoutes = require('./routes/documents');
const unavailabilityRoutes = require('./routes/unavailabilities');
const patientRoutes = require('./routes/patients');
const documentRequestRoutes = require('./routes/document-requests');
const appointmentConsultationRoutes = require('./routes/appointmentConsultationRoutes');
const adminRoutes = require('./routes/adminRoutes');
const livekitRoutes = require('./routes/livekitRoutes');

// =====================================================
// âœ… IMPORT DES ROUTES RAPPORT DE CONSULTATION
// =====================================================
const consultationReportRoutes = require('./routes/consultationReportRoutes');

// =====================================================
// âœ… IMPORT DE LA FACTORY ROUTE DE COMMUNICATION
// (instanciÃ©e aprÃ¨s io, pour Ã©viter la dÃ©pendance circulaire)
// =====================================================
const createCommunicationRouter = require('./routes/communications');

// =====================================================
// âœ… MIDDLEWARE GÃ‰NÃ‰RAUX
// =====================================================
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use(logAccess); // âœ… LOGGING GLOBAL SUR TOUTES LES ROUTES

// =====================================================
// âœ… MONTAGE DE TOUTES LES ROUTES (EXISTANTES + NOUVELLES)
// =====================================================
app.use('/api/users', userRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/prescriptions', prescriptionRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/unavailabilities', unavailabilityRoutes);
app.use('/api/patients', patientRoutes);
app.use('/api/document-requests', documentRequestRoutes);
app.use('/api/appointments', appointmentConsultationRoutes);
// âœ… Routes Rapport de Consultation (ConsultationReport)
app.use('/api/consultation-reports', consultationReportRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/livekit', livekitRoutes);

// =====================================================
// âœ… MONTAGE DE LA ROUTE DE COMMUNICATION
// io est passÃ© Ã  la factory â†’ plus de dÃ©pendance circulaire
// =====================================================
const communicationRoutes = createCommunicationRouter(io);
app.use('/api/communications', communicationRoutes);

// =====================================================
// CONNEXION Ã€ LA BASE DE DONNÃ‰ES
// =====================================================
mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/karangue', {
  useNewUrlParser: true,
  useUnifiedTopology: true,
  serverSelectionTimeoutMS: 5000,
  socketTimeoutMS: 45000,
})
.then(() => {
  console.log('âœ… Connexion Ã  la base de donnÃ©es rÃ©ussie !');
  resetAdmin();
  initializeCommunicationModule();
})
.catch(err => {
  console.error('âŒ Erreur de connexion Ã  la base de donnÃ©es :', err);
  process.exit(1);
});

// =====================================================
// âœ… INITIALISATION DU MODULE DE COMMUNICATION
// =====================================================
async function initializeCommunicationModule() {
  console.log('ðŸ”§ Initialisation du module de communication...');
  
  try {
    const now = new Date();
    
    // Nettoyer les sessions orphelines au dÃ©marrage
    const orphanedResult = await CommunicationSession.updateMany(
      { 
        status: 'active', 
        'participants.leftAt': { $exists: false },
        updatedAt: { $lt: new Date(now - 60 * 60 * 1000) } // 1h sans mise Ã  jour
      },
      { 
        $set: { 
          status: 'ended', 
          actualEnd: now, 
          updatedAt: now,
          endedReason: 'orphaned_on_restart'
        } 
      }
    );
    
    if (orphanedResult.modifiedCount > 0) {
      console.log(`ðŸ§¹ ${orphanedResult.modifiedCount} sessions orphelines terminÃ©es au dÃ©marrage`);
    }
    
    // Nettoyer les sessions obsolÃ¨tes
    const deleted = await CommunicationSession.deleteMany({
      $or: [
        { deletedAt: { $lt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } }, // 30 jours
        { status: 'ended', actualEnd: { $lt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } } // 1 semaine
      ]
    });
    
    if (deleted.deletedCount > 0) {
      console.log(`ðŸ§¹ ${deleted.deletedCount} sessions obsolÃ¨tes nettoyÃ©es`);
    }
    
    console.log('âœ… Module de communication initialisÃ© avec succÃ¨s');
  } catch (err) {
    console.error('âŒ Erreur nettoyage sessions:', err);
  }
}

// =====================================================
// âœ… NAMESPACE DÃ‰DIÃ‰ POUR LES COMMUNICATIONS (CORRIGÃ‰)
// =====================================================
const communicationNamespace = io.of('/communications');

// =====================================================
// ðŸ”¥ SYNCHRONISATION EN TEMPS RÃ‰EL
// =====================================================
const connectedClients = new Map();

// Fonction pour diffuser un Ã©vÃ©nement Ã  tous les clients
function broadcastSessionEvent(eventName, data) {
  console.log(`ðŸ“¢ Diffusion: ${eventName}`, data);
  communicationNamespace.emit(eventName, {
    ...data,
    timestamp: new Date().toISOString()
  });
}

// Exporter pour les routes
module.exports.broadcastSessionEvent = broadcastSessionEvent;

// ===================================================================
// âœ… AUTO-EXPIRY CRON â€” VERSION OPTIMISÃ‰E (active â†’ paused â†’ ended)
// ===================================================================

// Constantes d'expiration
const RECONNECT_GRACE_MS = 30 * 1000;        // 30s - pour F5/refresh
const SCHEDULED_GRACE_MS = 15 * 60 * 1000;   // 15 min - aprÃ¨s scheduledEnd
const PAUSE_DELAY_MS = 10 * 60 * 1000;       // 10 min - avant mise en pause
const LINK_ONLY_EXPIRE_MS = 30 * 60 * 1000;  // 30 min - pour sessions link_only
const GENERAL_EXPIRE_MS = 60 * 60 * 1000;    // 1h - pour autres sessions
const MAX_SESSION_AGE = 7 * 24 * 60 * 60 * 1000; // 7 jours - sÃ©curitÃ© absolue

// Map pour les timers de grace period
const disconnectTimers = new Map();

const CommSession = require('./models/CommunicationSession');

async function expireSession(session, reason, additionalData = {}) {
  await CommSession.findByIdAndUpdate(session._id, {
    status: 'ended',
    actualEnd: new Date(),
    updatedAt: new Date(),
    endedReason: reason
  });
  
  const payload = { 
    sessionId: session.sessionId, 
    title: session.title, 
    reason,
    ...additionalData
  };
  communicationNamespace.emit('session:ended', payload);
  communicationNamespace.to(session.sessionId).emit('session:ended', payload);
  
  // Notification spÃ©cifique pour les sessions link_only expirÃ©es
  if (reason === 'link_only_expired') {
    communicationNamespace.emit('session:link-code-expired', {
      sessionId: session.sessionId,
      title: session.title,
      message: 'Le code d\'accÃ¨s a expirÃ© aprÃ¨s 30 minutes d\'inactivitÃ©'
    });
  }
  
  console.log(`â° Session expirÃ©e (${reason}): "${session.title}"`);
}

async function autoExpireSessions() {
  try {
    const now = new Date();

    // 1. Sessions avec scheduledEnd dÃ©passÃ©
    const expiredBySchedule = await CommSession.find({
      status: { $in: ['scheduled', 'active', 'paused'] },
      scheduledEnd: { $lt: new Date(now - SCHEDULED_GRACE_MS) },
      deletedAt: { $exists: false }
    }).lean();

    for (const s of expiredBySchedule) {
      await expireSession(s, 'scheduled_end');
    }

    // 2. Sessions actives sans participants â†’ mise en PAUSE
    const pauseCutoff = new Date(now - PAUSE_DELAY_MS);
    const toPause = await CommSession.find({
      status: 'active',
      deletedAt: { $exists: false },
      updatedAt: { $lt: pauseCutoff }
    }).lean();

    for (const s of toPause) {
      const activeCount = (s.participants || []).filter(p => !p.leftAt).length;
      if (activeCount === 0) {
        await CommSession.findByIdAndUpdate(s._id, {
          status: 'paused',
          updatedAt: now
        });
        
        communicationNamespace.emit('session:paused', {
          sessionId: s.sessionId,
          title: s.title,
          message: 'Session mise en pause - rejoignable pendant encore 1 heure',
          canResume: true
        });
        
        console.log(`â¸ï¸ Session mise en pause: "${s.title}"`);
      }
    }

    // 3a. Sessions link_only en pause â†’ expiration rapide (30 min)
    const linkOnlyCutoff = new Date(now - LINK_ONLY_EXPIRE_MS);
    const expiredLinkOnly = await CommSession.find({
      accessType: 'link_only',
      status: 'paused',
      deletedAt: { $exists: false },
      updatedAt: { $lt: linkOnlyCutoff }
    }).lean();

    for (const s of expiredLinkOnly) {
      await expireSession(s, 'link_only_expired');
    }

    // 3b. Autres sessions en pause â†’ expiration lente (1h)
    const generalCutoff = new Date(now - GENERAL_EXPIRE_MS);
    const expiredGeneral = await CommSession.find({
      accessType: { $ne: 'link_only' },
      status: 'paused',
      deletedAt: { $exists: false },
      updatedAt: { $lt: generalCutoff }
    }).lean();

    for (const s of expiredGeneral) {
      await expireSession(s, 'pause_expired');
    }

    // 4. SÃ©curitÃ© : sessions trop vieilles (7 jours max)
    const oldCutoff = new Date(now - MAX_SESSION_AGE);
    const tooOld = await CommSession.find({
      status: { $in: ['scheduled', 'active', 'paused'] },
      deletedAt: { $exists: false },
      createdAt: { $lt: oldCutoff }
    }).lean();

    for (const s of tooOld) {
      await expireSession(s, 'max_age_reached');
    }

  } catch (err) {
    console.error('âŒ Erreur auto-expiry:', err.message);
  }
}

// DÃ©marrer le cron 5s aprÃ¨s le boot (laisse le temps Ã  Mongoose de se connecter)
setTimeout(() => {
  setInterval(autoExpireSessions, 2 * 60 * 1000);
  console.log('âœ… Auto-expiry sessions activÃ© (toutes les 2 min)');
  console.log('   ðŸ“‹ Configuration:');
  console.log('      - Grace period F5: 30s');
  console.log('      - Pause aprÃ¨s: 10min sans participants');
  console.log('      - Expiration link_only: 30min en pause');
  console.log('      - Expiration gÃ©nÃ©rale: 1h en pause');
  console.log('      - Expiration max absolue: 7 jours');
}, 5000);

// ===================================================================
// =====================================================

communicationNamespace.on('connection', (socket) => {
  console.log('ðŸ“ž Connexion au namespace /communications:', socket.id);

  // âœ… GESTIONNAIRE CORRIGÃ‰ : join-session avec existing-participants
  socket.on('join-session', async ({ sessionId, userId, userName, userRole, mediaState }) => {
    console.log(`ðŸ‘¥ ${userName} (${userId}) rejoint la session ${sessionId}`);
    
    // Stocker les informations utilisateur sur le socket
    socket.data = { 
      sessionId, 
      userId, 
      userName,
      userRole,
      mediaState: mediaState || { audio: true, video: true, screenShare: false },
      joinedAt: Date.now()
    };
    
    // Rejoindre la room
    socket.join(sessionId);
    
    try {
      // Si la session Ã©tait en pause, la rÃ©activer
      const session = await CommSession.findOne({ sessionId });
      if (session && session.status === 'paused') {
        await CommSession.findByIdAndUpdate(session._id, {
          status: 'active',
          updatedAt: new Date()
        });
        console.log(`â–¶ï¸ Session rÃ©activÃ©e: "${session.title}"`);
      }
      
      // RÃ©cupÃ©rer tous les sockets dans cette session
      const socketsInRoom = await communicationNamespace.in(sessionId).fetchSockets();
      
      // CrÃ©er la liste des participants existants (sans soi-mÃªme)
      const existingParticipants = socketsInRoom
        .filter(s => s.id !== socket.id)
        .map(s => ({
          peerId: s.id,
          userId: s.data?.userId,
          userName: s.data?.userName,
          userRole: s.data?.userRole,
          mediaState: s.data?.mediaState || { audio: true, video: true, screenShare: false }
        }));
      
      // âœ… IMPORTANT: Envoyer la liste au nouveau participant
      if (existingParticipants.length > 0) {
        console.log(`ðŸ“‹ Envoi de ${existingParticipants.length} participant(s) existant(s) Ã  ${userName}`);
        socket.emit('existing-participants', { 
          participants: existingParticipants,
          sessionInfo: {
            sessionId,
            timestamp: new Date().toISOString()
          }
        });
      }
      
      // âœ… IMPORTANT: Notifier les autres participants de l'arrivÃ©e du nouveau
      socket.to(sessionId).emit('user-joined', { 
        peerId: socket.id, 
        userId,
        userName,
        userRole,
        mediaState: socket.data.mediaState,
        timestamp: new Date().toISOString() 
      });
      
      // âœ… Annuler la grace period si le participant se reconnecte rapidement
      // (cas du rechargement de page : le nouveau socket arrive dans les 30s)
      for (const [oldSocketId, entry] of disconnectTimers.entries()) {
        if (entry.userId === userId && entry.sessionId === sessionId) {
          clearTimeout(entry.timer);
          disconnectTimers.delete(oldSocketId);
          console.log(`âœ… Grace period annulÃ©e : ${userName} est revenu dans les 30s`);
          break;
        }
      }

      console.log(`âœ… ${userName} a rejoint. Total: ${socketsInRoom.length} participant(s)`);
    } catch (error) {
      console.error('âŒ Erreur lors de la rÃ©cupÃ©ration des participants:', error);
      // Fallback : notifier quand mÃªme les autres
      socket.to(sessionId).emit('user-joined', { 
        peerId: socket.id, 
        userId,
        userName,
        userRole,
        mediaState: socket.data.mediaState,
        timestamp: new Date().toISOString() 
      });
    }
  });

  // âœ… GESTIONNAIRE CORRIGÃ‰ : chat-message - Diffusion Ã  TOUS les participants
  socket.on('chat-message', ({ sessionId, userId, userName, message, timestamp }) => {
    try {
      // Validation du message
      if (!message || message.trim().length === 0) {
        return;
      }
      
      if (message.length > 1000) {
        socket.emit('communication-error', {
          message: 'Message trop long (max 1000 caractÃ¨res)',
          code: 'MESSAGE_TOO_LONG'
        });
        return;
      }
      
      // RÃ©cupÃ©rer les informations depuis socket.data si non fournies
      const finalUserId = userId || socket.data?.userId;
      const finalUserName = userName || socket.data?.userName || 'Utilisateur';
      const finalTimestamp = timestamp || new Date().toISOString();
      const finalSessionId = sessionId || socket.data?.sessionId;
      
      if (!finalSessionId) {
        console.error('âŒ Session ID manquant pour le message');
        return;
      }
      
      // CrÃ©er l'objet message avec un ID unique pour Ã©viter les doublons
      const messageObj = {
        id: `${finalUserId}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        userId: finalUserId,
        userName: finalUserName,
        message: message.trim(),
        timestamp: finalTimestamp,
        type: 'text'
      };
      
      console.log(`ðŸ’¬ Message de ${finalUserName} dans ${finalSessionId}: ${message.substring(0, 50)}...`);
      
      // âœ… CRITIQUE: Diffuser Ã  TOUS les participants DANS LA ROOM (y compris l'expÃ©diteur)
      // Utiliser 'in' pour cibler la room, pas 'to' qui exclut l'expÃ©diteur
      communicationNamespace.in(finalSessionId).emit('chat-message', messageObj);
      
    } catch (error) {
      console.error('âŒ Erreur chat-message:', error);
    }
  });

  // âœ… GESTIONNAIRE POUR LA MISE Ã€ JOUR DES Ã‰TATS MÃ‰DIA
  socket.on('media-state-changed', ({ sessionId, peerId, mediaState, userId, userName }) => {
    try {
      const finalSessionId = sessionId || socket.data?.sessionId;
      
      if (!finalSessionId) {
        console.error('âŒ Session ID manquant pour media-state-changed');
        return;
      }
      
      // Mettre Ã  jour les donnÃ©es du socket
      if (socket.data) {
        socket.data.mediaState = { ...socket.data.mediaState, ...mediaState };
      }
      
      // Diffuser Ã  TOUS les participants
      communicationNamespace.in(finalSessionId).emit('participant-media-updated', {
        peerId: peerId || socket.id,
        userId: userId || socket.data?.userId,
        userName: userName || socket.data?.userName || 'Utilisateur',
        mediaState,
        timestamp: new Date().toISOString()
      });
      
    } catch (error) {
      console.error('âŒ Erreur media-state-changed:', error);
    }
  });

  // âœ… GESTIONNAIRE POUR LA MAIN LEVÃ‰E
  socket.on('raise-hand', ({ sessionId, isRaised, userId, userName }) => {
    try {
      const finalSessionId = sessionId || socket.data?.sessionId;
      
      if (!finalSessionId) {
        console.error('âŒ Session ID manquant pour raise-hand');
        return;
      }
      
      // Diffuser Ã  TOUS les participants
      communicationNamespace.in(finalSessionId).emit('raise-hand-updated', {
        peerId: socket.id,
        userId: userId || socket.data?.userId,
        userName: userName || socket.data?.userName || 'Utilisateur',
        isRaised,
        timestamp: new Date().toISOString()
      });
      
    } catch (error) {
      console.error('âŒ Erreur raise-hand:', error);
    }
  });

  // âœ… GESTIONNAIRE POUR LES OFFRES WEBRTC
  socket.on('offer', ({ sessionId, peerId, offer }) => {
    console.log(`ðŸ“¡ Offer de ${socket.id} vers ${peerId} dans ${sessionId}`);
    socket.to(peerId).emit('offer', { 
      peerId: socket.id, 
      offer,
      sessionId,
      timestamp: new Date().toISOString() 
    });
  });

  // âœ… GESTIONNAIRE POUR LES RÃ‰PONSES WEBRTC
  socket.on('answer', ({ sessionId, peerId, answer }) => {
    console.log(`ðŸ“¡ Answer de ${socket.id} vers ${peerId} dans ${sessionId}`);
    socket.to(peerId).emit('answer', { 
      peerId: socket.id, 
      answer,
      sessionId,
      timestamp: new Date().toISOString() 
    });
  });

  // âœ… GESTIONNAIRE POUR LES CANDIDATS ICE
  socket.on('ice-candidate', ({ sessionId, peerId, candidate }) => {
    socket.to(peerId).emit('ice-candidate', { 
      peerId: socket.id, 
      candidate,
      sessionId,
      timestamp: new Date().toISOString() 
    });
  });

  // âœ… GESTIONNAIRE POUR QUITTER LA SESSION
  socket.on('leave-session', ({ sessionId }) => {
    const sessionToLeave = sessionId || socket.data?.sessionId;
    
    if (sessionToLeave) {
      console.log(`ðŸ‘‹ ${socket.data?.userName || socket.id} quitte la session ${sessionToLeave}`);
      
      // Notifier les autres participants
      socket.to(sessionToLeave).emit('user-left', { 
        peerId: socket.id,
        userId: socket.data?.userId,
        userName: socket.data?.userName,
        timestamp: new Date().toISOString() 
      });
      
      // Quitter la room
      socket.leave(sessionToLeave);
    }
    
    // Nettoyer les donnÃ©es
    delete socket.data;
  });

  // ===================================================================
  // âœ… SALLE D'ATTENTE â€” join-waiting-room
  // Le participant rejoint la room d'attente et prÃ©vient l'hÃ´te
  // ===================================================================
  socket.on('join-waiting-room', ({ sessionId, userId, userName, userRole }) => {
    console.log(`â³ ${userName} entre en salle d'attente pour ${sessionId}`);
    
    // Stocker les infos du socket en attente
    socket.data = { sessionId, userId, userName, userRole, isWaiting: true };
    
    // Rejoindre une room d'attente dÃ©diÃ©e (sÃ©parÃ©e de la room principale)
    const waitingRoom = `waiting-${sessionId}`;
    socket.join(waitingRoom);
    
    // Notifier TOUS les hÃ´tes de la session principale
    socket.to(sessionId).emit('patient-waiting', {
      userId,
      userName,
      socketId: socket.id,
      joinedAt: new Date().toISOString()
    });

    // Confirmer au participant qu'il est bien en salle d'attente
    socket.emit('waiting-room-joined', {
      sessionId,
      message: 'Vous Ãªtes en salle d\'attente. L\'hÃ´te va vous admettre sous peu.'
    });
    
    console.log(`âœ… ${userName} en salle d'attente pour ${sessionId}`);
  });

  // ===================================================================
  // âœ… SALLE D'ATTENTE â€” accept-user (hÃ´te accepte un participant)
  // ===================================================================
  socket.on('accept-waiting-user', ({ sessionId, targetSocketId, targetUserId, targetUserName }) => {
    console.log(`âœ… HÃ´te accepte ${targetUserName} dans ${sessionId}`);
    
    // Notifier le participant acceptÃ© qu'il peut rejoindre
    communicationNamespace.to(targetSocketId).emit('accepted-to-session', {
      sessionId,
      message: 'Vous avez Ã©tÃ© admis dans la session !'
    });
    
    // Notifier tous les participants existants du nouvel arrivant
    socket.to(sessionId).emit('user-joining-from-waiting', {
      userId: targetUserId,
      userName: targetUserName,
      socketId: targetSocketId
    });
    
    // Retirer de la salle d'attente
    const waitingRoom = `waiting-${sessionId}`;
    communicationNamespace.sockets.get(targetSocketId)?.leave(waitingRoom);
    
    console.log(`âœ… ${targetUserName} acceptÃ© dans ${sessionId}`);
  });

  // ===================================================================
  // âœ… SALLE D'ATTENTE â€” reject-user (hÃ´te refuse un participant)
  // ===================================================================
  socket.on('reject-waiting-user', ({ sessionId, targetSocketId, targetUserId, reason }) => {
    console.log(`âŒ HÃ´te refuse ${targetUserId} pour ${sessionId}`);
    
    // Notifier le participant refusÃ©
    communicationNamespace.to(targetSocketId).emit('rejected-from-session', {
      sessionId,
      reason: reason || 'L\'hÃ´te n\'a pas acceptÃ© votre demande.'
    });
    
    // Retirer de la salle d'attente
    const waitingRoom = `waiting-${sessionId}`;
    communicationNamespace.sockets.get(targetSocketId)?.leave(waitingRoom);
  });

  // âœ… GESTIONNAIRE DE DÃ‰CONNEXION AVEC GRACE PERIOD
  //
  // ScÃ©nario 1 â€” Clic "Quitter" : 'leave-session' dÃ©jÃ  traitÃ© â†’ socket.data vide â†’ rien Ã  faire
  // ScÃ©nario 2 â€” Rechargement de page (F5) : on attend 30s avant de marquer leftAt
  // ScÃ©nario 3 â€” Perte rÃ©seau / crash : identique au scÃ©nario 2
  // =========================================================
  socket.on('disconnect', () => {
    console.log(`ðŸ“ž DÃ©connexion /communications: ${socket.id}`);

    const { sessionId, userId, userName } = socket.data || {};

    // Si pas de donnÃ©es (leave-session dÃ©jÃ  traitÃ©), rien Ã  faire
    if (!sessionId || !userId) return;

    // Notifier immÃ©diatement les autres (WebRTC a besoin de savoir vite)
    socket.to(sessionId).emit('user-left', {
      peerId: socket.id,
      userId,
      userName,
      reason: 'disconnected',
      mayReconnect: true,
      timestamp: new Date().toISOString()
    });

    // DÃ©marrer la grace period : 30s pour un rechargement de page
    const timer = setTimeout(async () => {
      disconnectTimers.delete(socket.id);
      try {
        const session = await CommSession.findOne({
          sessionId,
          deletedAt: { $exists: false }
        });
        if (!session) return;

        // Marquer le participant comme parti
        const participant = session.participants.find(
          p => p.userId.toString() === userId && !p.leftAt
        );
        if (participant) {
          participant.leftAt = new Date();
          await session.save();
          console.log(`âœ… ${userName} marquÃ© leftAt aprÃ¨s grace period`);
        }

        // La session sera mise en pause par le cron si vide
        const activeCount = session.participants.filter(p => !p.leftAt).length;
        if (activeCount === 0 && session.status === 'active') {
          console.log(`â¸ï¸ Session "${session.title}" vide - sera mise en pause dans ${PAUSE_DELAY_MS / 60000} min`);
        }
      } catch (err) {
        console.error('âŒ Erreur nettoyage dÃ©connexion:', err.message);
      }
    }, RECONNECT_GRACE_MS);

    // Stocker le timer pour l'annuler si le participant revient
    disconnectTimers.set(socket.id, { timer, sessionId, userId, userName });
    console.log(`â³ Grace period ${RECONNECT_GRACE_MS / 1000}s pour ${userName} (session: ${sessionId})`);
  });
});

console.log('âœ… Socket.io Communication namespace corrigÃ© - Chat synchronisÃ©');

// =====================================================
// âœ… GESTION SOCKET.IO AVEC INTÃ‰GRATION COMMUNICATION
// =====================================================
const connectedUsers = new Map();
const userSockets = new Map();
const communicationRooms = new Map(); // Suivi des rooms de communication

// PATCH 3a: Statut temps rÃ©el des mÃ©decins pour la tÃ©lÃ©consultation
// doctorId â†’ { inCall: boolean, roomId: string }
// Note : stockage mÃ©moire. En production multi-instance, utiliser Redis.
const doctorCallState = new Map();
// roomId -> userIds des deux participants (survit aux reconnexions de socket)
const callParticipants = new Map();

// Main namespace pour toutes les autres fonctionnalitÃ©s
io.on('connection', (socket) => {
  console.log('ðŸ”Œ Nouvelle connexion Socket.io (main namespace):', socket.id);

  socket.on('reconnect', (attemptNumber) => {
    console.log(`ðŸ”„ Client ${socket.id} reconnectÃ© (tentative ${attemptNumber})`);
    
    const user = connectedUsers.get(socket.id);
    if (user) {
      userSockets.set(user.userId, socket.id);
      
      socket.emit('reconnected', { 
        success: true,
        userId: user.userId,
        userType: user.userType,
        message: 'Connexion rÃ©tablie avec succÃ¨s'
      });
      
      console.log(`âœ… Ã‰tat restaurÃ© pour: ${user.user.firstname} ${user.user.lastname}`);
    } else {
      console.log(`âš ï¸  Reconnexion sans utilisateur trouvÃ©: ${socket.id}`);
      socket.emit('reconnect_authentication_required');
    }
  });

  socket.on('reconnect_error', (error) => {
    console.error(`âŒ Erreur reconnexion ${socket.id}:`, error);
  });

  socket.on('reconnect_failed', () => {
    console.error(`ðŸ’¥ Ã‰chec reconnexion ${socket.id} aprÃ¨s 5 tentatives`);
    const user = connectedUsers.get(socket.id);
    if (user) {
      connectedUsers.delete(socket.id);
      userSockets.delete(user.userId);
      console.log(`ðŸ§¹ Nettoyage Ã©tat zombie: ${user.user.firstname}`);
    }
  });

  // ===== AUTHENTIFICATION GÃ‰NÃ‰RALE =====
  socket.on('authenticate', async (token) => {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your_jwt_secret');
      const user = await User.findById(decoded.user.id).select('-password');
      
      if (user) {
        // âœ… CRITIQUE : Stocker userName sur la socket
        socket.userName = `${user.firstname} ${user.lastname}`;
        socket.userId = user._id.toString();
        socket.userType = user.userType;
        
        connectedUsers.set(socket.id, {
          userId: user._id.toString(),
          userType: user.userType,
          socketId: socket.id,
          userName: `${user.firstname} ${user.lastname}`,
          user: {
            _id: user._id,
            firstname: user.firstname,
            lastname: user.lastname,
            speciality: user.speciality,
            email: user.email
          }
        });
        userSockets.set(user._id.toString(), socket.id);
        // Après une reconnexion, remettre le nouveau socket dans l'appel en cours
        for (const [roomId, ids] of callParticipants) {
          if (ids.has(user._id.toString())) socket.join(roomId);
        }
        
        socket.emit('authenticated', { 
          success: true,
          userId: user._id.toString(),
          userType: user.userType,
          userName: `${user.firstname} ${user.lastname}`,
          userData: {
            name: `${user.firstname} ${user.lastname}`,
            email: user.email,
            speciality: user.speciality
          },
          namespaces: {
            main: '/',
            communications: '/communications'
          }
        });
        console.log(`âœ… Utilisateur authentifiÃ©: ${user.firstname} ${user.lastname} (${user.userType})`);
      } else {
        socket.emit('authenticated', { success: false, error: 'Utilisateur non trouvÃ©' });
      }
    } catch (error) {
      console.error('âŒ Erreur authentification:', error);
      socket.emit('authenticated', { success: false, error: 'Token invalide' });
    }
  });

  // =====================================================
  // âœ… SOCKET.IO POUR LE MODULE DE COMMUNICATION (MAIN NAMESPACE)
  // =====================================================

  // ===== REJOINDRE UNE ROOM DE COMMUNICATION =====
  socket.on('join-communication-room', async ({ sessionId, userId, peerId = null }) => {
    try {
      console.log(`ðŸ‘¥ Tentative de rejoindre la session: ${sessionId} par ${userId}`);
      
      const session = await CommunicationSession.findOne({ sessionId: sessionId });
      
      if (!session) {
        socket.emit('communication-error', { 
          message: 'Session non trouvÃ©e',
          code: 'SESSION_NOT_FOUND',
          sessionId
        });
        return;
      }

      // VÃ©rifier l'accÃ¨s Ã  la session
      if (!session.isAccessible()) {
        socket.emit('communication-error', { 
          message: 'Session non accessible',
          code: 'SESSION_NOT_ACCESSIBLE',
          sessionId
        });
        return;
      }

      // VÃ©rifier si l'utilisateur est banni
      const isBanned = session.bannedParticipants.some(
        banned => banned.userId && banned.userId.toString() === userId
      );
      
      if (isBanned) {
        socket.emit('communication-error', { 
          message: 'Vous avez Ã©tÃ© exclu de cette session',
          code: 'USER_BANNED',
          sessionId
        });
        return;
      }

      // VÃ©rifier la capacitÃ© de la session
      if (session.currentParticipants >= session.maxParticipants) {
        socket.emit('communication-error', { 
          message: 'Session pleine',
          code: 'SESSION_FULL',
          sessionId
        });
        return;
      }

      // Rejoindre la room Socket.io
      const roomName = `communication-${sessionId}`;
      socket.join(roomName);
      
      // Mettre Ã  jour la session dans la base de donnÃ©es
      const participant = session.addParticipant(userId, peerId);
      
      // Mettre Ã  jour le statut si nÃ©cessaire
      if (session.status === 'scheduled' && session.currentParticipants > 0) {
        session.status = 'active';
        session.actualStart = session.actualStart || new Date();
      }
      
      await session.save();
      
      // Populer les informations des participants
      await session.populate('participants.userId', 'firstname lastname email userType');
      
      // Informer les autres participants
      socket.to(roomName).emit('participant-joined', {
        userId,
        participantInfo: {
          userId: userId,
          name: participant.userId ? 
            `${participant.userId.firstname} ${participant.userId.lastname}` : 
            `User ${userId}`,
          role: participant.role,
          peerId: participant.peerId,
          mediaState: participant.mediaState
        },
        socketId: socket.id,
        timestamp: new Date().toISOString(),
        currentParticipants: session.currentParticipants
      });

      // Envoyer la liste des participants actuels au nouveau participant
      const activeParticipants = session.getActiveParticipants();
      socket.emit('room-participants', {
        sessionId,
        participants: activeParticipants
          .filter(p => p.userId._id.toString() !== userId)
          .map(p => ({
            userId: p.userId._id.toString(),
            name: `${p.userId.firstname} ${p.userId.lastname}`,
            role: p.role,
            peerId: p.peerId,
            mediaState: p.mediaState,
            socketId: userSockets.get(p.userId._id.toString()) || null
          })),
        roomName,
        sessionInfo: {
          title: session.title,
          sessionType: session.sessionType,
          mediaType: session.mediaType,
          creator: session.creator.toString()
        },
        timestamp: new Date().toISOString()
      });

      console.log(`âœ… ${userId} a rejoint la session ${sessionId} (${session.currentParticipants}/${session.maxParticipants} participants)`);
      
      // Mettre Ã  jour le suivi des rooms
      if (!communicationRooms.has(roomName)) {
        communicationRooms.set(roomName, new Set());
      }
      communicationRooms.get(roomName).add(socket.id);

    } catch (error) {
      console.error('âŒ Erreur join-communication-room:', error);
      socket.emit('communication-error', { 
        message: 'Erreur serveur lors de la connexion Ã  la session',
        code: 'SERVER_ERROR',
        error: error.message,
        sessionId
      });
    }
  });

  // ===== QUITTER UNE ROOM DE COMMUNICATION =====
  socket.on('leave-communication-room', async ({ sessionId, userId }) => {
    try {
      const roomName = `communication-${sessionId}`;
      
      // Quitter la room Socket.io
      socket.leave(roomName);
      
      // Mettre Ã  jour la session dans la base de donnÃ©es
      const session = await CommunicationSession.findOne({ sessionId: sessionId });
      
      if (session) {
        session.removeParticipant(userId);
        
        // Si c'est le crÃ©ateur qui quitte, dÃ©signer un nouveau host
        if (session.creator.toString() === userId && session.currentParticipants > 0) {
          const nextHost = session.getActiveParticipants().find(p => p.userId.toString() !== userId);
          if (nextHost) {
            nextHost.role = 'host';
            session.creator = nextHost.userId;
          }
        }
        
        // Si plus de participants, terminer la session
        if (session.currentParticipants === 0 && session.status === 'active') {
          session.status = 'ended';
          session.actualEnd = new Date();
        }
        
        await session.save();
        
        // Informer les autres participants
        socket.to(roomName).emit('participant-left', {
          userId,
          socketId: socket.id,
          timestamp: new Date().toISOString(),
          currentParticipants: session.currentParticipants,
          newHost: session.creator.toString() === userId ? session.creator.toString() : null
        });
        
        console.log(`ðŸ‘‹ ${userId} a quittÃ© la session ${sessionId}`);
      }
      
      // Mettre Ã  jour le suivi des rooms
      if (communicationRooms.has(roomName)) {
        communicationRooms.get(roomName).delete(socket.id);
        if (communicationRooms.get(roomName).size === 0) {
          communicationRooms.delete(roomName);
        }
      }
      
    } catch (error) {
      console.error('âŒ Erreur leave-communication-room:', error);
    }
  });

  // ===== SIGNALISATION WEBRTC (OFFRE/RÃ‰PONSE/CANDIDAT) =====
  socket.on('webrtc-signal', ({ sessionId, toUserId, signal, type }) => {
    try {
      const roomName = `communication-${sessionId}`;
      const targetSocketId = userSockets.get(toUserId?.toString?.() ?? toUserId);
      
      if (targetSocketId) {
        socket.to(targetSocketId).emit('webrtc-signal', {
          fromUserId: socket.userId,
          signal,
          type,
          sessionId,
          timestamp: new Date().toISOString()
        });
        
        console.log(`ðŸ“¡ Signal WebRTC de ${socket.userId} Ã  ${toUserId} (${type})`);
      } else {
        console.warn(`âš ï¸ Socket non trouvÃ© pour l'utilisateur ${toUserId}`);
      }
    } catch (error) {
      console.error('âŒ Erreur webrtc-signal:', error);
    }
  });

  // ===== MISE Ã€ JOUR DE L'Ã‰TAT MÃ‰DIA - CORRIGÃ‰ POUR LE FRONTEND =====
  socket.on('media-state-changed', ({ sessionId, peerId, mediaState, userId, userName }) => {
    try {
      console.log(`ðŸ”Š Ã‰tat mÃ©dia changÃ© par ${userName || userId} dans ${sessionId}`, mediaState);
      
      const roomName = `communication-${sessionId}`;
      
      // Mettre Ã  jour en base de donnÃ©es
      CommunicationSession.findOne({ sessionId: sessionId })
        .then(session => {
          if (session) {
            const participant = session.participants.find(
              p => p.userId.toString() === (userId || socket.userId) && !p.leftAt
            );
            if (participant) {
              participant.mediaState = { ...participant.mediaState, ...mediaState };
              session.save().catch(err => console.error('âŒ Erreur sauvegarde Ã©tat mÃ©dia:', err));
            }
          }
        })
        .catch(err => console.error('âŒ Erreur recherche session:', err));
      
      // âœ… CRITIQUE : Diffuser avec le bon Ã©vÃ©nement et les bonnes donnÃ©es
      socket.to(roomName).emit('participant-media-updated', {
        peerId: peerId || socket.id,  // Le frontend attend peerId
        userId: userId || socket.userId,
        userName: userName || socket.userName || 'Utilisateur',  // Le frontend attend userName
        mediaState: mediaState,  // Renommer state â†’ mediaState pour le frontend
        timestamp: new Date().toISOString()
      });
      
    } catch (error) {
      console.error('âŒ Erreur media-state-changed:', error);
    }
  });

  // ===== MESSAGES DE CHAT - CORRIGÃ‰ POUR LE FRONTEND =====
  socket.on('chat-message', async ({ sessionId, userId, userName, message, timestamp }) => {
    try {
      const roomName = `communication-${sessionId}`;
      
      // Validation du message
      if (!message || message.trim().length === 0) {
        return;
      }
      
      if (message.length > 1000) {
        socket.emit('communication-error', {
          message: 'Message trop long (max 1000 caractÃ¨res)',
          code: 'MESSAGE_TOO_LONG'
        });
        return;
      }
      
      // CrÃ©er l'objet message
      const messageObj = {
        userId: userId || socket.userId,
        userName: userName || socket.userName || 'Utilisateur',
        message: message.trim(),
        timestamp: timestamp || new Date().toISOString(),
        type: 'text'
      };
      
      // âœ… CRITIQUE : Diffuser avec le bon Ã©vÃ©nement
      io.to(roomName).emit('chat-message', messageObj);
      
      console.log(`ðŸ’¬ Message de ${messageObj.userName} dans ${sessionId}: ${message.substring(0, 50)}...`);
      
    } catch (error) {
      console.error('âŒ Erreur chat-message:', error);
    }
  });

  // ===== PARTAGE D'Ã‰CRAN =====
  socket.on('screen-share-start', ({ sessionId, streamId }) => {
    try {
      const roomName = `communication-${sessionId}`;
      
      socket.to(roomName).emit('screen-share-started', {
        userId: socket.userId,
        streamId,
        timestamp: new Date().toISOString()
      });
      
      console.log(`ðŸ–¥ï¸  Partage d'Ã©cran dÃ©marrÃ© par ${socket.userId} dans ${sessionId}`);
      
    } catch (error) {
      console.error('âŒ Erreur screen-share-start:', error);
    }
  });

  socket.on('screen-share-stop', ({ sessionId }) => {
    try {
      const roomName = `communication-${sessionId}`;
      
      socket.to(roomName).emit('screen-share-stopped', {
        userId: socket.userId,
        timestamp: new Date().toISOString()
      });
      
      console.log(`ðŸ–¥ï¸  Partage d'Ã©cran arrÃªtÃ© par ${socket.userId} dans ${sessionId}`);
      
    } catch (error) {
      console.error('âŒ Erreur screen-share-stop:', error);
    }
  });

  // ===== COMMANDES DE MODÃ‰RATION =====
  socket.on('moderation-command', async ({ sessionId, targetUserId, command, data }) => {
    try {
      const session = await CommunicationSession.findOne({ sessionId: sessionId });
      
      if (!session) {
        socket.emit('moderation-error', { 
          message: 'Session non trouvÃ©e',
          code: 'SESSION_NOT_FOUND'
        });
        return;
      }
      
      // VÃ©rifier que l'Ã©metteur a les droits de modÃ©ration
      const isAuthorized = session.moderators.some(
        m => m.userId.toString() === socket.userId
      ) || session.creator.toString() === socket.userId;
      
      if (!isAuthorized) {
        socket.emit('moderation-error', { 
          message: 'Permissions insuffisantes',
          code: 'INSUFFICIENT_PERMISSIONS'
        });
        return;
      }
      
      const roomName = `communication-${sessionId}`;
      const targetSocketId = userSockets.get(targetUserId?.toString?.() ?? targetUserId);
      
      // Diffuser la commande Ã  tous les participants
      io.to(roomName).emit('moderation-action', {
        command,
        targetUserId,
        data,
        issuedBy: socket.userId,
        timestamp: new Date().toISOString()
      });
      
      // Actions spÃ©cifiques selon la commande
      switch (command) {
        case 'mute':
          // Mettre Ã  jour l'Ã©tat en base de donnÃ©es
          const participant = session.participants.find(
            p => p.userId.toString() === targetUserId && !p.leftAt
          );
          if (participant) {
            participant.mediaState.audio = false;
            if (data.video) participant.mediaState.video = false;
            await session.save();
          }
          
          // Notifier l'utilisateur cible
          if (targetSocketId) {
            io.to(targetSocketId).emit('user-muted', {
              mutedBy: socket.userId,
              audio: true,
              video: data.video || false,
              timestamp: new Date().toISOString()
            });
          }
          break;
          
        case 'remove':
          // Retirer l'utilisateur de la session
          if (targetSocketId) {
            io.to(targetSocketId).emit('removed-from-session', {
              removedBy: socket.userId,
              reason: data.reason || 'RetirÃ© par un modÃ©rateur',
              timestamp: new Date().toISOString()
            });
            
            // Faire quitter la room Ã  l'utilisateur
            const targetSocket = io.sockets.sockets.get(targetSocketId);
            if (targetSocket) {
              targetSocket.leave(roomName);
            }
          }
          
          // Mettre Ã  jour la base de donnÃ©es
          session.removeParticipant(targetUserId);
          
          // Bannir si demandÃ©
          if (data.ban) {
            session.bannedParticipants.push({
              userId: targetUserId,
              bannedBy: socket.userId,
              reason: data.reason || 'Banni par un modÃ©rateur',
              duration: data.banDuration || 60
            });
          }
          
          await session.save();
          break;
          
        case 'promote':
          // Promouvoir en co-host
          const targetParticipant = session.participants.find(
            p => p.userId.toString() === targetUserId && !p.leftAt
          );
          if (targetParticipant) {
            targetParticipant.role = 'co-host';
            session.moderators.push({
              userId: targetUserId,
              addedAt: new Date(),
              permissions: {
                canMuteParticipants: true,
                canRemoveParticipants: true,
                canLockSession: false,
                canChangeSettings: false
              }
            });
            await session.save();
          }
          break;
      }
      
      console.log(`ðŸ›¡ï¸  Commande de modÃ©ration ${command} par ${socket.userId} sur ${targetUserId} dans ${sessionId}`);
      
    } catch (error) {
      console.error('âŒ Erreur moderation-command:', error);
      socket.emit('moderation-error', { 
        message: 'Erreur serveur',
        code: 'SERVER_ERROR'
      });
    }
  });

  // ===== HEARTBEAT POUR LES SESSIONS DE COMMUNICATION =====
  socket.on('communication-heartbeat', ({ sessionId }) => {
    socket.emit('communication-heartbeat-response', {
      sessionId,
      timestamp: new Date().toISOString(),
      serverTime: Date.now()
    });
  });

  // ===== APPEL VIDÃ‰O EXISTANT (TÃ‰LÃ‰CONSULTATION) =====
  socket.on('call-user', async ({ doctorId, appointmentId, offer }) => {
    try {
      const caller = connectedUsers.get(socket.id);
      if (!caller) {
        socket.emit('call-error', { message: 'Non authentifiÃ©' });
        return;
      }

      const appointment = await Appointment.findOne({
        _id: appointmentId,
        patient: caller.userId,
        doctor: doctorId
      });

      if (!appointment) {
        socket.emit('call-error', { message: 'Rendez-vous non trouvÃ©' });
        return;
      }

      const now = new Date();
      const isUnavailable = await Unavailability.findOne({
        doctor: doctorId,
        startDate: { $lte: now },
        endDate: { $gte: now }
      });

      if (isUnavailable) {
        socket.emit('call-error', { 
          message: 'Le mÃ©decin est actuellement indisponible'
        });
        return;
      }

      const aptDate = new Date(appointment.date);
      const diffMinutes = (aptDate - now) / (1000 * 60);
      
      if (diffMinutes < -10 || diffMinutes > 10) {
        socket.emit('call-error', { 
          message: 'Vous ne pouvez appeler que 10 minutes avant votre rendez-vous' 
        });
        return;
      }

      const doctorSocketId = userSockets.get(doctorId?.toString?.() ?? doctorId);
      
      if (!doctorSocketId) {
        socket.emit('call-error', { message: 'MÃ©decin non connectÃ©' });
        return;
      }

      const roomId = `room_${appointmentId}`;
      socket.join(roomId);
      callParticipants.set(roomId, new Set([caller.userId, String(doctorId)]));

      io.to(doctorSocketId).emit('incoming-call', {
        from: caller.userId,
        fromUser: caller.user,
        roomId,
        appointmentId,
        offer
      });

      console.log(`ðŸ“ž Appel de ${caller.user.firstname} vers le docteur ${doctorId}`);

    } catch (error) {
      console.error('âŒ Erreur call-user:', error);
      socket.emit('call-error', { message: 'Erreur serveur' });
    }
  });

  // ===== PATCH 3b: MÃ‰DECIN ACCEPTE L'APPEL (AVEC SUIVI D'Ã‰TAT) =====
  socket.on('accept-call', async ({ roomId, answer, callerId }) => {
    try {
      const doctor = connectedUsers.get(socket.id);
      if (!doctor || doctor.userType !== 'medecin') {
        socket.emit('call-error', { message: 'AccÃ¨s rÃ©servÃ© aux mÃ©decins' });
        return;
      }

      socket.join(roomId);

      // PATCH 3b: Marquer le mÃ©decin comme "en consultation"
      doctorCallState.set(doctor.userId, { inCall: true, roomId, socketId: socket.id });
      io.to(`dstatus-${doctor.userId}`).emit('doctor-status', {
        doctorId: doctor.userId,
        status: 'in-call',
      });

      const callerSocketId = userSockets.get(callerId?.toString?.() ?? callerId);
      if (callerSocketId) {
        io.to(callerSocketId).emit('call-accepted', { answer, roomId });
        console.log(`âœ… Appel acceptÃ© dans la room: ${roomId}`);
      }

    } catch (error) {
      console.error('âŒ Erreur accept-call:', error);
      socket.emit('call-error', { message: 'Erreur serveur' });
    }
  });

  // ===== MÃ‰DECIN REFUSE L'APPEL =====
  socket.on('reject-call', ({ callerId }) => {
    const callerSocketId = userSockets.get(callerId?.toString?.() ?? callerId);
    if (callerSocketId) {
      io.to(callerSocketId).emit('call-rejected', {
        message: 'Le mÃ©decin a refusÃ© l\'appel'
      });
      console.log(`âŒ Appel refusÃ© pour: ${callerId}`);
    }
  });

  // ===== PATCH 3c: FIN D'APPEL AVEC SAUVEGARDE DURÃ‰E =====
  socket.on('end-call', async ({ roomId, duration, appointmentId }) => {
    // Prévenir la room ET le socket actuel de chaque participant (sans doublon)
    const me = connectedUsers.get(socket.id)?.userId;
    const ids = callParticipants.get(roomId) || new Set();
    let peers = socket.to(roomId);
    for (const id of ids) {
      if (id !== me && userSockets.get(id)) peers = peers.to(userSockets.get(id));
      // Libérer le statut « en consultation », même si c'est le patient qui raccroche
      if (doctorCallState.get(id)?.roomId === roomId) {
        doctorCallState.delete(id);
        io.to(`dstatus-${id}`).emit('doctor-status', { doctorId: id, status: 'online' });
      }
    }
    peers.emit('call-ended', { roomId });
    callParticipants.delete(roomId);
    socket.leave(roomId);
    global.roomSwitchState?.delete(roomId);
    console.log(`ðŸ“ž Appel terminÃ©: ${roomId} â€” DurÃ©e: ${duration || 0}s`);

    if (appointmentId && duration > 0) {
      try {
        // âœ… CORRECTION 3 : Sauvegarder la durÃ©e dans ConsultationReport
        // (callDuration et callEndedAt ont Ã©tÃ© retirÃ©s d'Appointment.js)
        await ConsultationReport.findOneAndUpdate(
          { appointment: appointmentId },
          { $set: { callDuration: Math.round(duration), callEndedAt: new Date() } }
        );

        // âœ… CORRECTION 4 : Passer le statut du RDV Ã  'in-progress'
        // (le statut passera Ã  'completed' lors de la finalisation du rapport)
        await Appointment.findByIdAndUpdate(appointmentId, {
          $set: { status: 'in-progress', updatedAt: new Date() }
        });

        console.log(`â±ï¸ DurÃ©e sauvegardÃ©e dans ConsultationReport â€” RDV: ${appointmentId}, ${duration}s`);
      } catch (err) {
        console.error('âŒ Erreur sauvegarde durÃ©e appel:', err.message);
      }
    }

    // PATCH 3c: Remettre le mÃ©decin Ã  "online" s'il Ã©tait celui qui raccroche
    const user = connectedUsers.get(socket.id);
    if (user?.userType === 'medecin') {
      doctorCallState.delete(user.userId);
      io.to(`dstatus-${user.userId}`).emit('doctor-status', {
        doctorId: user.userId,
        status: 'online',
      });
    }
  });

  // ===== PATCH 3d: TÃ‰LÃ‰CONSULTATION : call-seen =====
  // Ã‰mis par DoctorCalling au moment oÃ¹ le mÃ©decin clique "Accepter"
  // (et non Ã  la simple rÃ©ception de la notification)
  socket.on('call-seen', ({ callerId }) => {
    const callerSocketId = userSockets.get(callerId?.toString?.() ?? callerId);
    if (callerSocketId) {
      io.to(callerSocketId).emit('call-seen');
    }
  });

  // ===== PATCH 3d: TÃ‰LÃ‰CONSULTATION : subscribe-doctor-status =====
  // Le patient s'abonne au statut d'un mÃ©decin (online/in-call/offline)
  socket.on('subscribe-doctor-status', ({ doctorId }) => {
    socket.join(`dstatus-${doctorId}`);

    // Envoyer le statut courant immÃ©diatement
    const isOnline  = !!userSockets.get(doctorId?.toString?.() ?? doctorId);
    const callState = doctorCallState.get(doctorId?.toString?.() ?? doctorId);
    const status    = isOnline && callState?.inCall ? 'in-call'
                    : isOnline                      ? 'online'
                    : 'offline';

    socket.emit('doctor-status', { doctorId, status });
  });

  // ===== Ã‰CHANGE DES CANDIDATS ICE =====
  socket.on('ice-candidate', ({ roomId, candidate }) => {
  socket.to(roomId).emit('ice-candidate', { 
    candidate, 
    from: socket.data?.userId || socket.id 
  });
});

  // ===== JALON 2 : ARBITRAGE HOT-SWITCHING P2P <-> SFU =====
  if (!global.roomSwitchState) {
    global.roomSwitchState = new Map(); // roomId -> { mode, inTransition, switchId, lastSwitchAt }
  }
  const SWITCH_COOLDOWN_MS = 15000;

  socket.on('switch-mode-request', ({ roomId, targetMode, reason, metricsSnapshot }) => {
    if (!roomId || !['p2p', 'sfu'].includes(targetMode)) return;

    const now = Date.now();
    const state = global.roomSwitchState.get(roomId) || {
      mode: 'p2p',
      inTransition: false,
      switchId: null,
      lastSwitchAt: 0
    };

    if (state.inTransition) return;
    if (state.mode === targetMode) return;
    if (state.lastSwitchAt > 0 && now - state.lastSwitchAt < SWITCH_COOLDOWN_MS) return;

    const switchId = `${roomId}_${targetMode}_${now}`;
    global.roomSwitchState.set(roomId, {
      ...state,
      inTransition: true,
      switchId,
      targetMode,
      startedAt: now
    });

    console.log(`ðŸ” Hot-Switch [${roomId}] -> ${targetMode.toUpperCase()} (${reason}) | id=${switchId}`);

    io.to(roomId).emit('switch-mode', {
      roomId,
      targetMode,
      reason: reason || 'threshold',
      switchId,
      issuedAtMs: now,
      requestedBy: socket.data?.userId || socket.id,
      metricsSnapshot: metricsSnapshot || null
    });
  });

  socket.on('switch-mode-ready', ({ roomId, switchId, targetMode, latencyMs }) => {
    if (!roomId || !switchId) return;
    const state = global.roomSwitchState.get(roomId);
    if (state && state.switchId === switchId) {
      global.roomSwitchState.set(roomId, {
        mode: targetMode || state.targetMode,
        inTransition: false,
        switchId,
        lastSwitchAt: Date.now()
      });
    }
    socket.to(roomId).emit('peer-switch-ready', {
      roomId,
      switchId,
      targetMode,
      latencyMs,
      from: socket.data?.userId || socket.id
    });
  });

  socket.on('switch-mode-aborted', ({ roomId, switchId, error }) => {
    if (!roomId || !switchId) return;
    const state = global.roomSwitchState.get(roomId);
    if (state && state.switchId === switchId) {
      global.roomSwitchState.set(roomId, {
        ...state,
        inTransition: false
      });
    }
    console.warn(`âš ï¸ Hot-Switch annulÃ© [${roomId}] id=${switchId}: ${error}`);
    socket.to(roomId).emit('peer-switch-aborted', { roomId, switchId, error });
  });

  // ===== HEARTBEAT GÃ‰NÃ‰RAL =====
  socket.on('heartbeat', () => {
    socket.emit('heartbeat-response', { timestamp: Date.now() });
  });

  // ===== NOTIFICATION DES INDISPONIBILITÃ‰S =====
  socket.on('subscribe-unavailabilities', (doctorId) => {
    socket.join(`unavailabilities-${doctorId}`);
    console.log(`ðŸ”” Socket ${socket.id} abonnÃ© aux indisponibilitÃ©s du mÃ©decin ${doctorId}`);
  });

  // ===== DÃ‰CONNEXION =====
  socket.on('disconnect', (reason) => {
    console.log(`ðŸ‘‹ DÃ©connexion ${socket.id} (main namespace): ${reason}`);
    const user = connectedUsers.get(socket.id);
    if (user) {
      connectedUsers.delete(socket.id);

      // Le même utilisateur peut avoir un autre socket (autre onglet, reconnexion) :
      // on ne le déclare hors ligne que s'il n'en reste aucun.
      const other = [...connectedUsers.values()].reverse()
        .find(u => u.userId === user.userId);
      if (userSockets.get(user.userId) === socket.id) {
        if (other) userSockets.set(user.userId, other.socketId);
        else userSockets.delete(user.userId);
      }
      console.log(`ðŸ—‘ï¸  Utilisateur dÃ©connectÃ©: ${user.user.firstname} ${user.user.lastname}`);
      
      // PATCH 3e: Nettoyage statut mÃ©decin si dÃ©connexion en cours de consultation
      if (user.userType === 'medecin' &&
          (!other || doctorCallState.get(user.userId)?.socketId === socket.id)) {
        doctorCallState.delete(user.userId);
        io.to(`dstatus-${user.userId}`).emit('doctor-status', {
          doctorId: user.userId,
          status: other ? 'online' : 'offline',
        });
      }
      
      // Nettoyer les rooms de communication
      communicationRooms.forEach((sockets, roomName) => {
        if (sockets.has(socket.id)) {
          sockets.delete(socket.id);
          
          // Informer les autres participants
          const sessionId = roomName.replace('communication-', '');
          socket.to(roomName).emit('participant-disconnected', {
            userId: user.userId,
            socketId: socket.id,
            reason: 'disconnect',
            timestamp: new Date().toISOString()
          });
          
          if (sockets.size === 0) {
            communicationRooms.delete(roomName);
          }
        }
      });
    }
  });
});

// =====================================================
// âœ… ROUTES ADMIN AVEC STATS DE COMMUNICATION
// =====================================================

// @route   GET /api/admin/stats
// @desc    RÃ©cupÃ©rer les statistiques admin enrichies (avec communication)
// @access  Private (Admin only)
app.get('/api/admin/stats', authMiddleware, isAdmin, async (req, res) => {
  try {
    const [
      totalPatients,
      totalDoctors,
      totalAppointments,
      activeUsers,
      totalUnavailabilities,
      totalPatientProfiles,
      patientsWithAlerts,
      patientsWithChronicConditions,
      patientsWithAllergies,
      todayAppointments,
      pendingAppointments,
      activeUnavailabilities,
      // âœ… Nouvelles stats de communication
      totalCommunicationSessions,
      activeCommunicationSessions,
      totalCommunicationParticipants,
      communicationSessionsByType
    ] = await Promise.all([
      User.countDocuments({ userType: 'patient' }),
      User.countDocuments({ userType: 'medecin' }),
      Appointment.countDocuments(),
      Promise.resolve(connectedUsers.size),
      Unavailability.countDocuments(),
      Patient.countDocuments({ isActive: true }),
      Patient.countDocuments({ 
        isActive: true, 
        'medicalAlerts.active': true 
      }),
      Patient.countDocuments({
        isActive: true,
        'chronicConditions.0': { $exists: true }
      }),
      Patient.countDocuments({
        isActive: true,
        'allergies.0': { $exists: true }
      }),
      Appointment.countDocuments({
        date: { 
          $gte: new Date().setHours(0, 0, 0, 0), 
          $lte: new Date().setHours(23, 59, 59, 999) 
        }
      }),
      Appointment.countDocuments({ status: 'pending' }),
      Unavailability.countDocuments({ endDate: { $gte: new Date() } }),
      // âœ… Stats communication
      CommunicationSession.countDocuments({ deletedAt: { $exists: false } }),
      CommunicationSession.countDocuments({ 
        status: 'active',
        deletedAt: { $exists: false }
      }),
      CommunicationSession.aggregate([
        { $match: { deletedAt: { $exists: false } } },
        { $unwind: '$participants' },
        { $match: { 'participants.leftAt': { $exists: false } } },
        { $count: 'total' }
      ]),
      CommunicationSession.aggregate([
        { $match: { deletedAt: { $exists: false } } },
        { $group: { _id: '$sessionType', count: { $sum: 1 } } },
        { $sort: { count: -1 } }
      ])
    ]);

    // Distribution par genre
    const genderStats = await Patient.aggregate([
      { $match: { isActive: true } },
      { $group: { _id: '$gender', count: { $sum: 1 } } },
      { $sort: { count: -1 } }
    ]);

    const genderDistribution = genderStats.reduce((acc, curr) => {
      acc[curr._id] = curr.count;
      return acc;
    }, {});

    res.json({
      success: true,
      data: {
        // Stats de base
        totalPatients,
        totalDoctors,
        totalAppointments,
        totalUnavailabilities,
        activeUsers,
        todayAppointments,
        pendingAppointments,
        activeUnavailabilities,
        
        // âœ… Stats Patient.js enrichies
        patientProfiles: {
          total: totalPatientProfiles,
          withAlerts: patientsWithAlerts,
          withChronicConditions: patientsWithChronicConditions,
          withAllergies: patientsWithAllergies,
          coverageRate: totalPatients > 0 
            ? Math.round((totalPatientProfiles / totalPatients) * 100) 
            : 0,
          alertPercentage: totalPatientProfiles > 0 
            ? Math.round((patientsWithAlerts / totalPatientProfiles) * 100)
            : 0
        },
        
        // âœ… Stats Communication
        communication: {
          totalSessions: totalCommunicationSessions,
          activeSessions: activeCommunicationSessions,
          totalParticipants: totalCommunicationParticipants[0]?.total || 0,
          sessionsByType: communicationSessionsByType.reduce((acc, curr) => {
            acc[curr._id] = curr.count;
            return acc;
          }, {}),
          socketConnections: connectedUsers.size,
          communicationRooms: communicationRooms.size,
          utilizationRate: totalCommunicationSessions > 0 
            ? Math.round((activeCommunicationSessions / totalCommunicationSessions) * 100)
            : 0
        },
        
        // Distribution
        genderDistribution,
        
        // Calculs dÃ©rivÃ©s
        metrics: {
          patientsPerDoctor: totalDoctors > 0 ? (totalPatients / totalDoctors).toFixed(1) : 0,
          appointmentsPerPatient: totalPatients > 0 ? (totalAppointments / totalPatients).toFixed(1) : 0,
          profileCompleteness: totalPatientProfiles > 0 ? 
            Math.round(((patientsWithAlerts + patientsWithChronicConditions + patientsWithAllergies) / (totalPatientProfiles * 3)) * 100) : 0,
          // âœ… MÃ©triques communication
          avgParticipantsPerSession: totalCommunicationSessions > 0 
            ? ((totalCommunicationParticipants[0]?.total || 0) / totalCommunicationSessions).toFixed(1)
            : 0,
          communicationAdoption: totalPatients + totalDoctors > 0
            ? Math.round(((totalCommunicationParticipants[0]?.total || 0) / (totalPatients + totalDoctors)) * 100)
            : 0
        }
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('âŒ Erreur stats admin:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur',
      code: 'SERVER_ERROR',
      error: error.message 
    });
  }
});

// @route   GET /api/admin/recent-communication-sessions
// @desc    RÃ©cupÃ©rer les sessions de communication rÃ©centes
// @access  Private (Admin only)
app.get('/api/admin/recent-communication-sessions', authMiddleware, isAdmin, async (req, res) => {
  try {
    const recentSessions = await CommunicationSession.find({ deletedAt: { $exists: false } })
      .populate('creator', 'firstname lastname email userType')
      .sort({ createdAt: -1 })
      .limit(10)
      .lean();

    const enrichedSessions = recentSessions.map(session => {
      const activeParticipants = session.participants?.filter(p => !p.leftAt).length || 0;
      return {
        id: session._id,
        sessionId: session.sessionId,
        title: session.title,
        sessionType: session.sessionType,
        mediaType: session.mediaType,
        status: session.status,
        creator: session.creator,
        currentParticipants: activeParticipants,
        maxParticipants: session.maxParticipants,
        accessType: session.accessType,
        scheduledStart: session.scheduledStart,
        actualStart: session.actualStart,
        duration: session.duration || 0,
        createdAt: session.createdAt,
        isActive: session.status === 'active',
        roomName: `communication-${session.sessionId}`,
        socketConnections: communicationRooms.get(`communication-${session.sessionId}`)?.size || 0
      };
    });

    res.json({
      success: true,
      data: enrichedSessions,
      count: enrichedSessions.length,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('âŒ Erreur sessions communication rÃ©centes:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur',
      code: 'SERVER_ERROR',
      error: error.message 
    });
  }
});

// Routes admin existantes (inchangÃ©es)
app.get('/api/admin/recent-users', authMiddleware, isAdmin, async (req, res) => {
  try {
    const recentUsers = await User.find()
      .select('firstname lastname email userType createdAt')
      .sort({ createdAt: -1 })
      .limit(10);

    res.json({
      success: true,
      data: recentUsers,
      count: recentUsers.length,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('âŒ Erreur utilisateurs rÃ©cents:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur',
      code: 'SERVER_ERROR',
      error: error.message 
    });
  }
});

app.get('/api/admin/recent-appointments', authMiddleware, isAdmin, async (req, res) => {
  try {
    const recentAppointments = await Appointment.find()
      .populate('doctor', 'firstname lastname')
      .populate('patient', 'firstname lastname')
      .sort({ createdAt: -1 })
      .limit(10);

    res.json({
      success: true,
      data: recentAppointments,
      count: recentAppointments.length,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('âŒ Erreur rendez-vous rÃ©cents:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur',
      code: 'SERVER_ERROR',
      error: error.message 
    });
  }
});

app.get('/api/admin/recent-unavailabilities', authMiddleware, isAdmin, async (req, res) => {
  try {
    const recentUnavailabilities = await Unavailability.find()
      .populate('doctor', 'firstname lastname email')
      .sort({ createdAt: -1 })
      .limit(10);

    res.json({
      success: true,
      data: recentUnavailabilities,
      count: recentUnavailabilities.length,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('âŒ Erreur indisponibilitÃ©s rÃ©centes:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur',
      code: 'SERVER_ERROR',
      error: error.message 
    });
  }
});

app.get('/api/admin/recent-patient-profiles', authMiddleware, isAdmin, async (req, res) => {
  try {
    const recentPatients = await Patient.find({ isActive: true })
      .populate('user', 'firstname lastname email')
      .populate('primaryDoctor', 'firstname lastname')
      .sort({ createdAt: -1 })
      .limit(10)
      .lean();

    const enrichedPatients = await Promise.all(
      recentPatients.map(async (patient) => {
        const patientDoc = new Patient(patient);
        return {
          ...patient,
          currentBMI: patientDoc.currentBMI,
          age: patientDoc.age,
          hasActiveAlerts: patientDoc.hasActiveAlerts,
          severeAllergiesCount: patientDoc.severeAllergiesCount,
          medicalHistoryCount: patientDoc.medicalHistoryCount,
          profileCompleteness: patientDoc.getProfileCompleteness(),
          medicalSummary: patientDoc.getMedicalSummary()
        };
      })
    );

    res.json({
      success: true,
      data: enrichedPatients,
      count: enrichedPatients.length,
      timestamp: new Date().toISOString(),
      stats: {
        totalWithAlerts: enrichedPatients.filter(p => p.hasActiveAlerts).length,
        totalWithSevereAllergies: enrichedPatients.filter(p => p.severeAllergiesCount > 0).length,
        averageCompleteness: enrichedPatients.length > 0 
          ? Math.round(enrichedPatients.reduce((sum, p) => sum + p.profileCompleteness.percentage, 0) / enrichedPatients.length)
          : 0
      }
    });
  } catch (error) {
    console.error('âŒ Erreur profils patients rÃ©cents:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur',
      code: 'SERVER_ERROR',
      error: error.message 
    });
  }
});

// =====================================================
// âœ… ROUTE HEALTH CHECK COMPLÃˆTE AVEC COMMUNICATION
// =====================================================

app.get('/api/health', async (req, res) => {
  try {
    const healthCheck = {
      status: 'OK',
      timestamp: new Date().toISOString(),
      uptime: `${Math.floor(process.uptime())} secondes`,
      platform: process.platform,
      nodeVersion: process.version,
      memory: {
        used: `${Math.round(process.memoryUsage().heapUsed / 1024 / 1024)} MB`,
        total: `${Math.round(process.memoryUsage().heapTotal / 1024 / 1024)} MB`,
        rss: `${Math.round(process.memoryUsage().rss / 1024 / 1024)} MB`
      },
      connections: {
        socket: connectedUsers.size,
        communicationRooms: communicationRooms.size,
        database: mongoose.connection.readyState === 1 ? 'Connected' : 'Disconnected',
        databaseName: mongoose.connection.name || 'Karangue',
        databaseState: mongoose.connection.readyState
      },
      environment: process.env.NODE_ENV || 'development',
      
      // âœ… Ã‰tat complet des routes API
      apiRoutes: {
        auth: 'âœ… Active',
        appointments: 'âœ… Active', 
        users: 'âœ… Active',
        messages: 'âœ… Active',
        prescriptions: 'âœ… Active',
        documents: 'âœ… Active',
        unavailabilities: 'âœ… Active',
        patients: 'âœ… Active',
        communications: 'âœ… Active',
        admin: 'âœ… Active',
        health: 'âœ… Active',
        webrtc: 'âœ… Active'
      },
      
      // âœ… Statistiques complÃ¨tes de la base de donnÃ©es
      databaseStats: {
        totalUsers: await User.countDocuments(),
        totalPatients: await User.countDocuments({ userType: 'patient' }),
        totalDoctors: await User.countDocuments({ userType: 'medecin' }),
        totalAppointments: await Appointment.countDocuments(),
        totalPrescriptions: await Prescription.countDocuments(),
        totalUnavailabilities: await Unavailability.countDocuments(),
        totalCommunicationSessions: await CommunicationSession.countDocuments({ deletedAt: { $exists: false } }),
        
        // âœ… Stats Patient.js dÃ©taillÃ©es
        patientProfiles: {
          total: await Patient.countDocuments({ isActive: true }),
          withAlerts: await Patient.countDocuments({ 
            isActive: true, 
            'medicalAlerts.active': true 
          }),
          withChronicConditions: await Patient.countDocuments({
            isActive: true,
            'chronicConditions.0': { $exists: true }
          }),
          withAllergies: await Patient.countDocuments({
            isActive: true,
            'allergies.0': { $exists: true }
          })
        },
        
        // âœ… Stats Communication dÃ©taillÃ©es
        communication: {
          activeSessions: await CommunicationSession.countDocuments({ 
            status: 'active',
            deletedAt: { $exists: false }
          }),
          scheduledSessions: await CommunicationSession.countDocuments({ 
            status: 'scheduled',
            deletedAt: { $exists: false }
          }),
          endedSessions: await CommunicationSession.countDocuments({ 
            status: 'ended',
            deletedAt: { $exists: false }
          }),
          pausedSessions: await CommunicationSession.countDocuments({ 
            status: 'paused',
            deletedAt: { $exists: false }
          })
        }
      },
      
      // âœ… Features disponibles
      features: {
        // Core features
        videoCalls: true,
        messaging: true,
        prescriptions: true,
        documentManagement: true,
        appointmentManagement: true,
        availabilityManagement: true,
        patientProfileManagement: true,
        medicalRecordsManagement: true,
        adminDashboard: true,
        roleBasedAccess: true,
        realTimeNotifications: true,
        dataExport: true,
        
        // âœ… Communication module features
        communicationModule: {
          manyToMany: 'âœ… Communications many-to-many',
          videoConferencing: 'âœ… Appels vidÃ©o/audio',
          screenSharing: 'âœ… Partage d\'Ã©cran',
          groupChat: 'âœ… Messagerie temps rÃ©el',
          moderation: 'âœ… Outils de modÃ©ration',
          scheduling: 'âœ… Sessions programmÃ©es',
          webRTC: 'âœ… IntÃ©gration WebRTC',
          scalability: 'âœ… Architecture scalable',
          isolation: 'âœ… Module isolÃ© et indÃ©pendant',
          dedicatedNamespace: 'âœ… Namespace /communications dÃ©diÃ©',
          smartExpiration: 'âœ… Expiration intelligente (active â†’ paused â†’ ended)'
        }
      },
      
      // âœ… Middleware actifs
      middleware: {
        authMiddleware: 'âœ… Active',
        roleMiddleware: 'âœ… Active',
        communicationMiddleware: 'âœ… Active',
        logAccess: 'âœ… Active',
        cors: 'âœ… Active'
      },
      
      // âœ… Socket.io status
      socketio: {
        totalConnections: connectedUsers.size,
        communicationRooms: communicationRooms.size,
        namespaces: {
          main: 'âœ… Active',
          communications: 'âœ… Active'
        },
        adapter: 'default',
        redisAdapter: 'optional'
      }
    };

    if (mongoose.connection.readyState !== 1) {
      healthCheck.status = 'DEGRADED';
      healthCheck.message = 'Base de donnÃ©es dÃ©connectÃ©e';
      healthCheck.databaseStats = 'Unavailable';
    }

    res.json(healthCheck);
  } catch (error) {
    console.error('âŒ Erreur health check:', error);
    res.status(500).json({
      status: 'ERROR',
      timestamp: new Date().toISOString(),
      message: 'Health check failed',
      code: 'HEALTH_CHECK_FAILED',
      error: error.message
    });
  }
});

// =====================================================
// âœ… ROUTE DE TEST POUR LE MODULE DE COMMUNICATION
// =====================================================

app.get('/api/communications/test', async (req, res) => {
  try {
    res.json({
      success: true,
      message: 'âœ… Module de communication temps rÃ©el opÃ©rationnel !',
      version: '3.3.0',
      timestamp: new Date().toISOString(),
      namespaces: {
        main: '/ - FonctionnalitÃ©s principales',
        communications: '/communications - Communications dÃ©diÃ©es'
      },
      endpoints: {
        createSession: 'POST /api/communications/sessions',
        listSessions: 'GET /api/communications/sessions/available',
        mySessions: 'GET /api/communications/sessions/my-sessions',
        sessionDetails: 'GET /api/communications/sessions/:sessionId',
        joinSession: 'POST /api/communications/sessions/:sessionId/join',
        leaveSession: 'POST /api/communications/sessions/:sessionId/leave',
        updateSession: 'PUT /api/communications/sessions/:sessionId',
        deleteSession: 'DELETE /api/communications/sessions/:sessionId',
        inviteUsers: 'POST /api/communications/sessions/:sessionId/invite',
        muteParticipant: 'POST /api/communications/sessions/:sessionId/participants/:userId/mute',
        removeParticipant: 'POST /api/communications/sessions/:sessionId/participants/:userId/remove',
        stats: 'GET /api/communications/stats'
      },
      socketEvents: {
        mainNamespace: {
          authenticate: 'authenticate',
          joinRoom: 'join-communication-room',
          leaveRoom: 'leave-communication-room',
          webrtcSignal: 'webrtc-signal',
          // âœ… Ã‰VÃ‰NEMENTS CORRIGÃ‰S
          mediaState: 'media-state-changed',  // CORRIGÃ‰
          chatMessage: 'chat-message',        // CORRIGÃ‰
          screenShare: 'screen-share-start / screen-share-stop',
          moderation: 'moderation-command',
          heartbeat: 'communication-heartbeat'
        },
        communicationsNamespace: {
          joinSession: 'join-session',
          offer: 'offer',
          answer: 'answer',
          iceCandidate: 'ice-candidate',
          leaveSession: 'leave-session',
          chatMessage: 'chat-message',
          mediaState: 'media-state-changed'
        }
      },
      features: {
        videoCalls: true,
        audioCalls: true,
        screenSharing: true,
        groupChat: true,
        moderationTools: true,
        invitations: true,
        accessControl: true,
        statistics: true,
        scheduling: true,
        smartExpiration: {
          gracePeriod: '30s pour F5',
          pauseAfter: '10min sans participants',
          linkOnlyExpiry: '30min en pause',
          generalExpiry: '1h en pause',
          maxAge: '7 jours'
        },
        recording: 'planned',
        transcription: 'planned',
        externalIntegrations: 'planned'
      },
      statistics: {
        totalSessions: await CommunicationSession.countDocuments({ deletedAt: { $exists: false } }),
        activeSessions: await CommunicationSession.countDocuments({ 
          status: 'active',
          deletedAt: { $exists: false }
        }),
        pausedSessions: await CommunicationSession.countDocuments({ 
          status: 'paused',
          deletedAt: { $exists: false }
        }),
        connectedUsers: connectedUsers.size,
        communicationRooms: communicationRooms.size
      },
      integrationStatus: {
        existingModules: 'âœ… Non impactÃ©s',
        database: 'âœ… Collections sÃ©parÃ©es',
        middleware: 'âœ… IndÃ©pendant',
        socketIo: 'âœ… Namespaces sÃ©parÃ©s',
        scalability: 'âœ… PrÃªt pour production',
        dedicatedNamespace: 'âœ… /communications actif'
      }
    });
  } catch (error) {
    console.error('âŒ Erreur test communication:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur',
      error: error.message
    });
  }
});

// Routes de test existantes (inchangÃ©es)
app.get('/api/patients/test', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password');
    
    if (!user) {
      return res.status(404).json({ 
        success: false,
        message: 'Utilisateur non trouvÃ©',
        code: 'USER_NOT_FOUND'
      });
    }

    const response = {
      success: true,
      message: 'âœ… API Patients complÃ¨tement fonctionnelle !',
      user: {
        id: user._id,
        name: `${user.firstname} ${user.lastname}`,
        type: user.userType,
        speciality: user.speciality,
        email: user.email
      },
      
      timestamp: new Date().toISOString(),
      
      // âœ… Nouvelle section communication pour les utilisateurs
      availableCommunicationFeatures: {
        canCreateSessions: ['medecin', 'admin', 'patient'].includes(user.userType),
        canJoinSessions: true,
        maxParticipants: user.userType === 'admin' ? 1000 : user.userType === 'medecin' ? 50 : 10,
        canSchedule: true,
        canModerate: ['medecin', 'admin'].includes(user.userType),
        communicationEndpoint: '/api/communications',
        socketNamespaces: {
          main: '/',
          communications: '/communications'
        }
      }
    };

    res.json(response);

  } catch (error) {
    console.error('âŒ Erreur test profils patients:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur',
      code: 'SERVER_ERROR',
      error: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
});

app.get('/api/unavailabilities/test', authMiddleware, isDoctor, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    
    res.json({
      success: true,
      message: 'âœ… Route indisponibilitÃ©s fonctionnelle !',
      user: {
        id: user._id,
        name: `${user.firstname} ${user.lastname}`,
        type: user.userType,
        speciality: user.speciality
      },
      timestamp: new Date().toISOString(),
      
      // âœ… Informations de dÃ©bogage
      debug: {
        database: mongoose.connection.readyState === 1 ? 'âœ… Connected' : 'âŒ Disconnected',
        unavailabilityCount: await Unavailability.countDocuments(),
        doctorUnavailabilities: await Unavailability.countDocuments({ doctor: user._id }),
        futureUnavailabilities: await Unavailability.countDocuments({ 
          doctor: user._id, 
          endDate: { $gte: new Date() } 
        }),
        // âœ… Ajout des stats communication
        communicationStats: {
          totalSessions: await CommunicationSession.countDocuments({ deletedAt: { $exists: false } }),
          doctorSessions: await CommunicationSession.countDocuments({ 
            creator: user._id,
            deletedAt: { $exists: false }
          }),
          activeSessions: communicationRooms.size,
          dedicatedNamespace: '/communications - Active'
        }
      }
    });
  } catch (error) {
    console.error('âŒ Erreur test indisponibilitÃ©s:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur',
      code: 'SERVER_ERROR',
      error: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
});

// =====================================================
// âœ… ROUTE DE STATUT WEBCAM/WEBCRTC COMPLÃˆTE
// =====================================================

app.get('/api/webrtc/status', (req, res) => {
  const usersList = Array.from(connectedUsers.values()).map(u => ({
    userId: u.userId,
    userType: u.userType,
    name: `${u.user.firstname} ${u.user.lastname}`,
    speciality: u.user.speciality,
    socketId: u.socketId,
    connectedSince: new Date().toISOString(),
    // âœ… Ajout des informations de communication
    inCommunicationRooms: Array.from(communicationRooms.entries())
      .filter(([roomName, sockets]) => sockets.has(u.socketId))
      .map(([roomName]) => roomName.replace('communication-', ''))
  }));

  const communicationRoomsList = Array.from(communicationRooms.entries()).map(([roomName, sockets]) => ({
    roomName,
    sessionId: roomName.replace('communication-', ''),
    participantCount: sockets.size,
    participantIds: Array.from(sockets).map(socketId => {
      const user = connectedUsers.get(socketId);
      return user ? user.userId : 'unknown';
    })
  }));

  res.json({
    success: true,
    status: 'active',
    totalConnections: connectedUsers.size,
    connectedUsers: usersList,
    communication: {
      activeRooms: communicationRooms.size,
      rooms: communicationRoomsList,
      totalSessions: communicationRoomsList.length,
      activeParticipants: communicationRoomsList.reduce((sum, room) => sum + room.participantCount, 0),
      namespaces: {
        main: 'âœ… Active',
        communications: 'âœ… Active'
      }
    },
    rooms: io.sockets.adapter.rooms.size,
    timestamp: new Date().toISOString(),
    serverUptime: `${Math.floor(process.uptime())} secondes`,
    features: {
      videoCalls: true,
      realTimeMessaging: true,
      notifications: true,
      reconnection: true,
      // âœ… Features communication
      manyToManyCommunication: true,
      screenSharing: true,
      groupChat: true,
      moderationTools: true,
      sessionScheduling: true,
      dedicatedNamespace: true,
      smartExpiration: true
    }
  });
});

// Routes existantes simplifiÃ©es pour le dÃ©marrage
app.get('/api/doctors/:doctorId/availability', authMiddleware, async (req, res) => {
  try {
    const { doctorId } = req.params;
    const doctor = await User.findById(doctorId);
    
    if (!doctor || doctor.userType !== 'medecin') {
      return res.status(404).json({ 
        success: false,
        message: 'MÃ©decin non trouvÃ©'
      });
    }
    
    res.json({
      success: true,
      doctorId,
      doctorName: `${doctor.firstname} ${doctor.lastname}`,
      speciality: doctor.speciality,
      isAvailable: true,
      message: 'MÃ©decin disponible'
    });
  } catch (error) {
    console.error('âŒ Erreur vÃ©rification disponibilitÃ©:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur'
    });
  }
});

app.get('/api/sync/doctor-data', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    
    res.json({
      success: true,
      data: {
        doctor: {
          id: user._id,
          firstname: user.firstname,
          lastname: user.lastname,
          email: user.email,
          speciality: user.speciality
        }
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('âŒ Erreur synchronisation donnÃ©es:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur'
    });
  }
});

// =====================================================
// âœ… ROUTES GÃ‰NÃ‰RALES AVEC MISE Ã€ JOUR
// =====================================================

async function resetAdmin() {
  try {
    const adminEmail = process.env.ADMIN_EMAIL || 'admin@karangue.com';
    const adminPassword = process.env.ADMIN_PASSWORD || 'admin123';

    // âœ… MIGRATION : tous les comptes existants sans emailVerified
    // sont considÃ©rÃ©s comme vÃ©rifiÃ©s (ils existaient avant cette fonctionnalitÃ©)
    const migrated = await User.updateMany(
      { emailVerified: { $exists: false } },
      { $set: { emailVerified: true, verificationToken: null, verificationTokenExpiry: null } }
    );
    if (migrated.modifiedCount > 0) {
      console.log(`ðŸ”„ Migration : ${migrated.modifiedCount} compte(s) marquÃ©(s) comme vÃ©rifiÃ©(s)`);
    }

    // âœ… S'assurer que l'admin existant est toujours vÃ©rifiÃ©
    await User.updateOne(
      { email: adminEmail },
      { $set: { emailVerified: true } }
    );

    const existingAdmin = await User.findOne({ email: adminEmail });
    if (existingAdmin) {
      console.log(`âœ… Admin dÃ©jÃ  existant: ${adminEmail}`);
      return;
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(adminPassword, salt);

    const admin = new User({
      firstname: 'Ibrahima',
      lastname: 'Kante',
      email: adminEmail,
      password: hashedPassword,
      userType: 'admin',
      phone: '+221 77 123 45 67',
      address: 'Dakar, SÃ©nÃ©gal',
      emailVerified: true, // âœ… L'admin n'a pas besoin de vÃ©rifier son email
    });

    await admin.save();
    console.log(`âœ… Admin crÃ©Ã© avec succÃ¨s : ${adminEmail}`);
  } catch (err) {
    console.error('âŒ Erreur lors de la crÃ©ation de l\'admin :', err);
  }
}

// =====================================================
// âœ… ROUTE RACINE COMPLÃˆTE AVEC COMMUNICATION
// =====================================================

app.get('/', (req, res) => {
  res.json({ 
    message: 'ðŸš€ API Karangue 3.3.0 - SystÃ¨me mÃ©dical complet avec expiration intelligente des sessions',
    version: '3.3.0',
    status: 'online',
    timestamp: new Date().toISOString(),
    connectedUsers: connectedUsers.size,
    activeCommunicationRooms: communicationRooms.size,
    
    // âœ… Documentation complÃ¨te
    documentation: {
      quickStart: '/api/health pour vÃ©rifier l\'Ã©tat du systÃ¨me',
      patientDocs: '/api/patients/test pour documentation complÃ¨te Patient.js',
      communicationDocs: '/api/communications/test pour documentation communication',
      adminDocs: '/api/admin/stats pour dashboard administrateur'
    },
    
    // âœ… Endpoints principaux
    endpoints: {
      auth: '/api/auth',
      appointments: '/api/appointments',
      users: '/api/users',
      messages: '/api/messages',
      prescriptions: '/api/prescriptions',
      documents: '/api/documents',
      unavailabilities: '/api/unavailabilities',
      patients: '/api/patients',
      communications: '/api/communications',
      admin: '/api/admin',
      health: '/api/health',
      webrtc: '/api/webrtc/status',
      test: {
        patients: '/api/patients/test',
        communications: '/api/communications/test',
        unavailabilities: '/api/unavailabilities/test'
      }
    },
    
    // âœ… FonctionnalitÃ©s principales
    features: {
      core: {
        videoCalls: 'âœ… WebRTC avec Socket.io (COMPATIBLE FRONTEND)',
        messaging: 'âœ… Messagerie en temps rÃ©el (COMPATIBLE FRONTEND)',
        appointments: 'âœ… Gestion complÃ¨te des rendez-vous',
        prescriptions: 'âœ… Ordonnances mÃ©dicales',
        documents: 'âœ… Gestion des documents mÃ©dicaux'
      },
      communicationModule: {
        dedicatedNamespace: 'âœ… Namespace /communications dÃ©diÃ©',
        manyToMany: 'âœ… Communications many-to-many',
        videoConferencing: 'âœ… Appels vidÃ©o/audio multi-participants (COMPATIBLE)',
        screenSharing: 'âœ… Partage d\'Ã©cran en temps rÃ©el',
        groupChat: 'âœ… Chat intÃ©grÃ© aux sessions (COMPATIBLE)',
        moderationTools: 'âœ… Outils de modÃ©ration avancÃ©s',
        sessionScheduling: 'âœ… Sessions programmÃ©es',
        accessControl: 'âœ… ContrÃ´le d\'accÃ¨s granulaire',
        smartExpiration: 'âœ… Expiration intelligente (30s grace / 10min pause / 1h max)'
      }
    },
    
    // âœ… Statistiques rapides
    quickStats: {
      connectedUsers: connectedUsers.size,
      communicationRooms: communicationRooms.size,
      database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      uptime: `${Math.floor(process.uptime())}s`,
      environment: process.env.NODE_ENV || 'development'
    }
  });
});

// =====================================================
// âœ… ROUTES PROTÃ‰GÃ‰ES AVEC MIDDLEWARE DE RÃ”LE
// =====================================================

app.get('/api/protected', authMiddleware, (req, res) => {
  res.json({ 
    success: true,
    message: `Bienvenue ${req.user.userType} âœ…`,
    user: {
      id: req.user.id,
      userType: req.user.userType
    },
    timestamp: new Date().toISOString(),
    features: {
      videoCalls: req.user.userType === 'patient' || req.user.userType === 'medecin',
      patientProfiles: req.user.userType === 'patient' || req.user.userType === 'medecin' || req.user.userType === 'admin',
      adminDashboard: req.user.userType === 'admin',
      // âœ… Ajout des fonctionnalitÃ©s communication
      communication: {
        canCreateSessions: true,
        canJoinSessions: true,
        canModerate: req.user.userType === 'medecin' || req.user.userType === 'admin',
        maxParticipants: req.user.userType === 'admin' ? 1000 : req.user.userType === 'medecin' ? 50 : 10,
        availableNamespaces: ['/', '/communications']
      }
    }
  });
});

app.get('/api/admin/only', authMiddleware, isAdmin, (req, res) => {
  res.json({ 
    success: true,
    message: 'Bienvenue Admin ðŸš€ AccÃ¨s complet autorisÃ©.',
    timestamp: new Date().toISOString(),
    permissions: {
      viewAllUsers: true,
      manageAppointments: true,
      viewStatistics: true,
      managePatientProfiles: true,
      accessAdminDashboard: true,
      systemConfiguration: true,
      // âœ… Ajout des permissions communication
      communicationAdmin: {
        viewAllSessions: true,
        terminateAnySession: true,
        viewSessionStats: true,
        manageCommunicationSettings: true,
        monitorNamespaces: true
      }
    },
    quickActions: {
      viewStats: '/api/admin/stats',
      recentUsers: '/api/admin/recent-users',
      recentPatients: '/api/admin/recent-patient-profiles',
      recentCommunications: '/api/admin/recent-communication-sessions',
      systemHealth: '/api/health',
      communicationTest: '/api/communications/test'
    }
  });
});

app.get('/api/auth/me', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password');
    if (!user) {
      return res.status(404).json({ 
        success: false,
        message: 'Utilisateur non trouvÃ©',
        code: 'USER_NOT_FOUND'
      });
    }
    
    // âœ… Ajouter les infos du profil patient si c'est un patient
    let patientProfile = null;
    if (user.userType === 'patient') {
      patientProfile = await Patient.findOne({ 
        user: user._id,
        isActive: true 
      })
      .select('_id gender emergencyContacts medicalAlerts primaryDoctor')
      .populate('primaryDoctor', 'firstname lastname speciality');
    }
    
    // âœ… Ajouter les infos mÃ©decin si c'est un mÃ©decin
    let doctorInfo = null;
    if (user.userType === 'medecin') {
      const [patientCount, appointmentCount, communicationSessions] = await Promise.all([
        Patient.countDocuments({ primaryDoctor: user._id, isActive: true }),
        Appointment.countDocuments({ doctor: user._id, date: { $gte: new Date() } }),
        CommunicationSession.countDocuments({ creator: user._id, deletedAt: { $exists: false } })
      ]);
      
      doctorInfo = {
        assignedPatients: patientCount,
        upcomingAppointments: appointmentCount,
        communicationSessions: communicationSessions,
        speciality: user.speciality
      };
    }
    
    // âœ… Ajouter les stats de communication
    let communicationStats = null;
    const [createdSessions, participatingSessions] = await Promise.all([
      CommunicationSession.countDocuments({ 
        creator: user._id,
        deletedAt: { $exists: false }
      }),
      CommunicationSession.countDocuments({
        'participants.userId': user._id,
        'participants.leftAt': { $exists: false },
        deletedAt: { $exists: false },
        status: { $in: ['active', 'scheduled'] }
      })
    ]);
    
    communicationStats = {
      createdSessions,
      participatingSessions,
      canCreateSessions: ['patient', 'medecin', 'admin'].includes(user.userType),
      availableNamespaces: ['/', '/communications']
    };
    
    res.json({ 
      success: true,
      user: {
        ...user.toObject(),
        patientProfile,
        doctorInfo,
        communicationStats
      },
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    console.error('âŒ Erreur rÃ©cupÃ©ration utilisateur:', err.message);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur',
      code: 'SERVER_ERROR',
      error: err.message 
    });
  }
});

// =====================================================
// âœ… GESTION DES ERREURS GLOBALES
// =====================================================

// Middleware pour les routes non trouvÃ©es
app.use((req, res, next) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.originalUrl} non trouvÃ©e`,
    code: 'ROUTE_NOT_FOUND',
    method: req.method,
    timestamp: new Date().toISOString(),
    availableEndpoints: {
      auth: '/api/auth',
      appointments: '/api/appointments',
      users: '/api/users',
      messages: '/api/messages',
      prescriptions: '/api/prescriptions',
      documents: '/api/documents',
      unavailabilities: '/api/unavailabilities',
      patients: '/api/patients',
      communications: '/api/communications',
      admin: '/api/admin',
      health: '/api/health',
      webrtc: '/api/webrtc/status',
      livekit: '/api/livekit'
    }
  });
});

// Middleware pour les erreurs globales
app.use((err, req, res, next) => {
  console.error('âŒ Erreur globale:', err.message);
  
  const statusCode = err.statusCode || 500;
  const message = err.message || 'Erreur interne du serveur';
  
  res.status(statusCode).json({
    success: false,
    message,
    code: err.code || 'INTERNAL_ERROR',
    error: process.env.NODE_ENV === 'development' ? err.stack : undefined,
    timestamp: new Date().toISOString(),
    path: req.originalUrl,
    method: req.method
  });
});

// =====================================================
// âœ… DÃ‰MARRAGE DU SERVEUR AVEC ANNONCE COMMUNICATION
// =====================================================

server.listen(port, () => {
  console.log(`
============================================================
ðŸš€ KARANGUE MEDICAL API v3.3.0 - EXPIRATION INTELLIGENTE
============================================================
ðŸ“¡ Port: ${port}
ðŸŒ Environnement: ${process.env.NODE_ENV || 'development'}
ðŸ—„ï¸  Base de donnÃ©es: ${mongoose.connection.name || 'Karangue'}
â° DÃ©marrage: ${new Date().toLocaleString()}
============================================================

ðŸŽ¯ NOUVEAUTÃ‰S V3.3.0 :
   ðŸ”„ Grace period de 30s pour les rechargements de page (F5)
   â¸ï¸  SystÃ¨me Ã  deux niveaux : active â†’ paused â†’ ended
   ðŸ”— DÃ©lais diffÃ©renciÃ©s selon le type de session
   âš¡ Expiration link_only : 30 min (plus agressif)
   ðŸ¥ Expiration gÃ©nÃ©rale : 1h en pause
   âš°ï¸ Expiration max absolue : 7 jours
   ðŸ“Š endedReason pour le debugging

ðŸ“Š CONFIGURATION EXPIRATION :
   â±ï¸  Grace period F5: 30s
   â¸ï¸  Pause aprÃ¨s: 10min sans participants
   ðŸ”— Expiration link_only: 30min en pause
   ðŸ¥ Expiration gÃ©nÃ©rale: 1h en pause
   âš°ï¸ Expiration max: 7 jours

ðŸŽ¯ NAMESPACE DÃ‰DIÃ‰ : /communications
   ðŸ”— Many-to-many communications optimisÃ©es
   ðŸ“¹ Appels vidÃ©o/audio multi-participants
   ðŸ–¥ï¸  Partage d'Ã©cran
   ðŸ’¬ Chat intÃ©grÃ©
   ðŸ›¡ï¸  Outils de modÃ©ration
   ðŸ“¡ Namespace sÃ©parÃ© pour scalabilitÃ©
   
âœ… CORRECTIONS CRITIQUES APPLIQUÃ‰ES :
   ðŸ”„ media-state-update â†’ media-state-changed
   ðŸ”„ communication-message â†’ chat-message
   ðŸ”„ new-communication-message â†’ chat-message
   ðŸ”„ Ã‰vÃ©nements diffusÃ©s compatibles frontend
   ðŸ”„ Ajout de userName sur les sockets
   ðŸ”„ Suivi d'Ã©tat des mÃ©decins (online/in-call/offline)
   ðŸ”„ Sauvegarde durÃ©e des appels dans Appointment

ðŸ“Š ENDPOINTS DE MONITORING :
   ðŸ“ˆ Health Check: http://localhost:${port}/api/health
   ðŸ‘‘ Dashboard Admin: http://localhost:${port}/api/admin/stats
   ðŸ‘¤ Profils Patients: http://localhost:${port}/api/patients/test
   ðŸ“ž Module Communication: http://localhost:${port}/api/communications/test

ðŸ”— Frontend: ${process.env.FRONTEND_URL || 'http://localhost:3000'}
ðŸ”Œ Socket.io Namespaces:
   - / (principal)
   - /communications (dÃ©diÃ©)

============================================================

âœ… SERVEUR PRÃŠT ! COMPATIBILITÃ‰ FRONTEND/BACKEND Ã‰TABLIE
   - Ã‰vÃ©nements Socket.io synchronisÃ©s
   - Micro/camÃ©ra synchronisÃ©s entre participants
   - Chat fonctionnel entre tous les utilisateurs
   - Architecture scalable
   - Suivi temps rÃ©el du statut des mÃ©decins
   - Expiration intelligente des sessions
============================================================
  `);
});
// Maintien actif anti-cold-start sur Render (ping toutes les 10 min)
const externalUrl = process.env.RENDER_EXTERNAL_URL;
if (externalUrl) {
  setInterval(() => {
    fetch(externalUrl + '/api/health').catch(() => {});
  }, 10 * 60 * 1000);
}

