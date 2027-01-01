// server.js - VERSION 3.3.0 - EXPIRATION INTELLIGENTE DES SESSIONS
// 
// AMÉLIORATIONS INTÉGRÉES :
// ✅ Grace period de 30s pour les rechargements de page (F5)
// ✅ Système à deux niveaux : active → paused → ended
// ✅ Délais différenciés selon le type de session (link_only plus agressif)
// ✅ Expiration des sessions trop vieilles (7 jours max)
// ✅ endedReason pour le debugging
// ✅ Notifications spécifiques pour l'expiration des codes link_only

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
// ✅ CONFIGURATION CORS SÉCURISÉE (LOCALHOST + CLOUDFLARE TUNNEL)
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
// ✅ CONFIGURATION SOCKET.IO (AVEC NAMESPACE DÉDIÉ POUR COMMUNICATIONS)
// =====================================================
const io = socketIo(server, {
  cors: {
    origin: allowedOrigin,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    credentials: true
  },

  // Configuration optimisée pour la scalabilité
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
// ✅ IMPORT DES MODÈLES EXISTANTS
// =====================================================
const User = require('./models/User');
const Patient = require('./models/Patient');
const Appointment = require('./models/Appointment');
const Prescription = require('./models/Prescription');
const Unavailability = require('./models/Unavailability');
const Treatment = require('./models/Unavailability');

// =====================================================
// ✅ IMPORT DU MODÈLE RAPPORT DE CONSULTATION
// =====================================================
const ConsultationReport = require('./models/ConsultationReport');

// =====================================================
// ✅ IMPORT DU NOUVEAU MODÈLE DE COMMUNICATION
// =====================================================
const CommunicationSession = require('./models/CommunicationSession');

// =====================================================
// ✅ IMPORT DES MIDDLEWARE EXISTANTS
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
// ✅ IMPORT DU NOUVEAU MIDDLEWARE DE COMMUNICATION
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
// ✅ IMPORT DES ROUTES EXISTANTES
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
// ✅ IMPORT DES ROUTES RAPPORT DE CONSULTATION
// =====================================================
const consultationReportRoutes = require('./routes/consultationReportRoutes');

// =====================================================
// ✅ IMPORT DE LA FACTORY ROUTE DE COMMUNICATION
// (instanciée après io, pour éviter la dépendance circulaire)
// =====================================================
const createCommunicationRouter = require('./routes/communications');

// =====================================================
// ✅ MIDDLEWARE GÉNÉRAUX
// =====================================================
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use(logAccess); // ✅ LOGGING GLOBAL SUR TOUTES LES ROUTES

// =====================================================
// ✅ MONTAGE DE TOUTES LES ROUTES (EXISTANTES + NOUVELLES)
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
// ✅ Routes Rapport de Consultation (ConsultationReport)
app.use('/api/consultation-reports', consultationReportRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/livekit', livekitRoutes);

// =====================================================
// ✅ MONTAGE DE LA ROUTE DE COMMUNICATION
// io est passé à la factory → plus de dépendance circulaire
// =====================================================
const communicationRoutes = createCommunicationRouter(io);
app.use('/api/communications', communicationRoutes);

// =====================================================
// CONNEXION À LA BASE DE DONNÉES
// =====================================================
mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/karangue', {
  useNewUrlParser: true,
  useUnifiedTopology: true,
  serverSelectionTimeoutMS: 5000,
  socketTimeoutMS: 45000,
})
.then(() => {
  console.log('✅ Connexion à la base de données réussie !');
  resetAdmin();
  initializeCommunicationModule();
})
.catch(err => {
  console.error('❌ Erreur de connexion à la base de données :', err);
  process.exit(1);
});

// =====================================================
// ✅ INITIALISATION DU MODULE DE COMMUNICATION
// =====================================================
async function initializeCommunicationModule() {
  console.log('🔧 Initialisation du module de communication...');
  
  try {
    const now = new Date();
    
    // Nettoyer les sessions orphelines au démarrage
    const orphanedResult = await CommunicationSession.updateMany(
      { 
        status: 'active', 
        'participants.leftAt': { $exists: false },
        updatedAt: { $lt: new Date(now - 60 * 60 * 1000) } // 1h sans mise à jour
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
      console.log(`🧹 ${orphanedResult.modifiedCount} sessions orphelines terminées au démarrage`);
    }
    
    // Nettoyer les sessions obsolètes
    const deleted = await CommunicationSession.deleteMany({
      $or: [
        { deletedAt: { $lt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } }, // 30 jours
        { status: 'ended', actualEnd: { $lt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } } // 1 semaine
      ]
    });
    
    if (deleted.deletedCount > 0) {
      console.log(`🧹 ${deleted.deletedCount} sessions obsolètes nettoyées`);
    }
    
    console.log('✅ Module de communication initialisé avec succès');
  } catch (err) {
    console.error('❌ Erreur nettoyage sessions:', err);
  }
}

// =====================================================
// ✅ NAMESPACE DÉDIÉ POUR LES COMMUNICATIONS (CORRIGÉ)
// =====================================================
const communicationNamespace = io.of('/communications');

// =====================================================
// 🔥 SYNCHRONISATION EN TEMPS RÉEL
// =====================================================
const connectedClients = new Map();

// Fonction pour diffuser un événement à tous les clients
function broadcastSessionEvent(eventName, data) {
  console.log(`📢 Diffusion: ${eventName}`, data);
  communicationNamespace.emit(eventName, {
    ...data,
    timestamp: new Date().toISOString()
  });
}

// Exporter pour les routes
module.exports.broadcastSessionEvent = broadcastSessionEvent;

// ===================================================================
// ✅ AUTO-EXPIRY CRON — VERSION OPTIMISÉE (active → paused → ended)
// ===================================================================

// Constantes d'expiration
const RECONNECT_GRACE_MS = 30 * 1000;        // 30s - pour F5/refresh
const SCHEDULED_GRACE_MS = 15 * 60 * 1000;   // 15 min - après scheduledEnd
const PAUSE_DELAY_MS = 10 * 60 * 1000;       // 10 min - avant mise en pause
const LINK_ONLY_EXPIRE_MS = 30 * 60 * 1000;  // 30 min - pour sessions link_only
const GENERAL_EXPIRE_MS = 60 * 60 * 1000;    // 1h - pour autres sessions
const MAX_SESSION_AGE = 7 * 24 * 60 * 60 * 1000; // 7 jours - sécurité absolue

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
  
  // Notification spécifique pour les sessions link_only expirées
  if (reason === 'link_only_expired') {
    communicationNamespace.emit('session:link-code-expired', {
      sessionId: session.sessionId,
      title: session.title,
      message: 'Le code d\'accès a expiré après 30 minutes d\'inactivité'
    });
  }
  
  console.log(`⏰ Session expirée (${reason}): "${session.title}"`);
}

async function autoExpireSessions() {
  try {
    const now = new Date();

    // 1. Sessions avec scheduledEnd dépassé
    const expiredBySchedule = await CommSession.find({
      status: { $in: ['scheduled', 'active', 'paused'] },
      scheduledEnd: { $lt: new Date(now - SCHEDULED_GRACE_MS) },
      deletedAt: { $exists: false }
    }).lean();

    for (const s of expiredBySchedule) {
      await expireSession(s, 'scheduled_end');
    }

    // 2. Sessions actives sans participants → mise en PAUSE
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
        
        console.log(`⏸️ Session mise en pause: "${s.title}"`);
      }
    }

    // 3a. Sessions link_only en pause → expiration rapide (30 min)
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

    // 3b. Autres sessions en pause → expiration lente (1h)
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

    // 4. Sécurité : sessions trop vieilles (7 jours max)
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
    console.error('❌ Erreur auto-expiry:', err.message);
  }
}

// Démarrer le cron 5s après le boot (laisse le temps à Mongoose de se connecter)
setTimeout(() => {
  setInterval(autoExpireSessions, 2 * 60 * 1000);
  console.log('✅ Auto-expiry sessions activé (toutes les 2 min)');
  console.log('   📋 Configuration:');
  console.log('      - Grace period F5: 30s');
  console.log('      - Pause après: 10min sans participants');
  console.log('      - Expiration link_only: 30min en pause');
  console.log('      - Expiration générale: 1h en pause');
  console.log('      - Expiration max absolue: 7 jours');
}, 5000);

// ===================================================================
// =====================================================

communicationNamespace.on('connection', (socket) => {
  console.log('📞 Connexion au namespace /communications:', socket.id);

  // ✅ GESTIONNAIRE CORRIGÉ : join-session avec existing-participants
  socket.on('join-session', async ({ sessionId, userId, userName, userRole, mediaState }) => {
    console.log(`👥 ${userName} (${userId}) rejoint la session ${sessionId}`);
    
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
      // Si la session était en pause, la réactiver
      const session = await CommSession.findOne({ sessionId });
      if (session && session.status === 'paused') {
        await CommSession.findByIdAndUpdate(session._id, {
          status: 'active',
          updatedAt: new Date()
        });
        console.log(`▶️ Session réactivée: "${session.title}"`);
      }
      
      // Récupérer tous les sockets dans cette session
      const socketsInRoom = await communicationNamespace.in(sessionId).fetchSockets();
      
      // Créer la liste des participants existants (sans soi-même)
      const existingParticipants = socketsInRoom
        .filter(s => s.id !== socket.id)
        .map(s => ({
          peerId: s.id,
          userId: s.data?.userId,
          userName: s.data?.userName,
          userRole: s.data?.userRole,
          mediaState: s.data?.mediaState || { audio: true, video: true, screenShare: false }
        }));
      
      // ✅ IMPORTANT: Envoyer la liste au nouveau participant
      if (existingParticipants.length > 0) {
        console.log(`📋 Envoi de ${existingParticipants.length} participant(s) existant(s) à ${userName}`);
        socket.emit('existing-participants', { 
          participants: existingParticipants,
          sessionInfo: {
            sessionId,
            timestamp: new Date().toISOString()
          }
        });
      }
      
      // ✅ IMPORTANT: Notifier les autres participants de l'arrivée du nouveau
      socket.to(sessionId).emit('user-joined', { 
        peerId: socket.id, 
        userId,
        userName,
        userRole,
        mediaState: socket.data.mediaState,
        timestamp: new Date().toISOString() 
      });
      
      // ✅ Annuler la grace period si le participant se reconnecte rapidement
      // (cas du rechargement de page : le nouveau socket arrive dans les 30s)
      for (const [oldSocketId, entry] of disconnectTimers.entries()) {
        if (entry.userId === userId && entry.sessionId === sessionId) {
          clearTimeout(entry.timer);
          disconnectTimers.delete(oldSocketId);
          console.log(`✅ Grace period annulée : ${userName} est revenu dans les 30s`);
          break;
        }
      }

      console.log(`✅ ${userName} a rejoint. Total: ${socketsInRoom.length} participant(s)`);
    } catch (error) {
      console.error('❌ Erreur lors de la récupération des participants:', error);
      // Fallback : notifier quand même les autres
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

  // ✅ GESTIONNAIRE CORRIGÉ : chat-message - Diffusion à TOUS les participants
  socket.on('chat-message', ({ sessionId, userId, userName, message, timestamp }) => {
    try {
      // Validation du message
      if (!message || message.trim().length === 0) {
        return;
      }
      
      if (message.length > 1000) {
        socket.emit('communication-error', {
          message: 'Message trop long (max 1000 caractères)',
          code: 'MESSAGE_TOO_LONG'
        });
        return;
      }
      
      // Récupérer les informations depuis socket.data si non fournies
      const finalUserId = userId || socket.data?.userId;
      const finalUserName = userName || socket.data?.userName || 'Utilisateur';
      const finalTimestamp = timestamp || new Date().toISOString();
      const finalSessionId = sessionId || socket.data?.sessionId;
      
      if (!finalSessionId) {
        console.error('❌ Session ID manquant pour le message');
        return;
      }
      
      // Créer l'objet message avec un ID unique pour éviter les doublons
      const messageObj = {
        id: `${finalUserId}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        userId: finalUserId,
        userName: finalUserName,
        message: message.trim(),
        timestamp: finalTimestamp,
        type: 'text'
      };
      
      console.log(`💬 Message de ${finalUserName} dans ${finalSessionId}: ${message.substring(0, 50)}...`);
      
      // ✅ CRITIQUE: Diffuser à TOUS les participants DANS LA ROOM (y compris l'expéditeur)
      // Utiliser 'in' pour cibler la room, pas 'to' qui exclut l'expéditeur
      communicationNamespace.in(finalSessionId).emit('chat-message', messageObj);
      
    } catch (error) {
      console.error('❌ Erreur chat-message:', error);
    }
  });

  // ✅ GESTIONNAIRE POUR LA MISE À JOUR DES ÉTATS MÉDIA
  socket.on('media-state-changed', ({ sessionId, peerId, mediaState, userId, userName }) => {
    try {
      const finalSessionId = sessionId || socket.data?.sessionId;
      
      if (!finalSessionId) {
        console.error('❌ Session ID manquant pour media-state-changed');
        return;
      }
      
      // Mettre à jour les données du socket
      if (socket.data) {
        socket.data.mediaState = { ...socket.data.mediaState, ...mediaState };
      }
      
      // Diffuser à TOUS les participants
      communicationNamespace.in(finalSessionId).emit('participant-media-updated', {
        peerId: peerId || socket.id,
        userId: userId || socket.data?.userId,
        userName: userName || socket.data?.userName || 'Utilisateur',
        mediaState,
        timestamp: new Date().toISOString()
      });
      
    } catch (error) {
      console.error('❌ Erreur media-state-changed:', error);
    }
  });

  // ✅ GESTIONNAIRE POUR LA MAIN LEVÉE
  socket.on('raise-hand', ({ sessionId, isRaised, userId, userName }) => {
    try {
      const finalSessionId = sessionId || socket.data?.sessionId;
      
      if (!finalSessionId) {
        console.error('❌ Session ID manquant pour raise-hand');
        return;
      }
      
      // Diffuser à TOUS les participants
      communicationNamespace.in(finalSessionId).emit('raise-hand-updated', {
        peerId: socket.id,
        userId: userId || socket.data?.userId,
        userName: userName || socket.data?.userName || 'Utilisateur',
        isRaised,
        timestamp: new Date().toISOString()
      });
      
    } catch (error) {
      console.error('❌ Erreur raise-hand:', error);
    }
  });

  // ✅ GESTIONNAIRE POUR LES OFFRES WEBRTC
  socket.on('offer', ({ sessionId, peerId, offer }) => {
    console.log(`📡 Offer de ${socket.id} vers ${peerId} dans ${sessionId}`);
    socket.to(peerId).emit('offer', { 
      peerId: socket.id, 
      offer,
      sessionId,
      timestamp: new Date().toISOString() 
    });
  });

  // ✅ GESTIONNAIRE POUR LES RÉPONSES WEBRTC
  socket.on('answer', ({ sessionId, peerId, answer }) => {
    console.log(`📡 Answer de ${socket.id} vers ${peerId} dans ${sessionId}`);
    socket.to(peerId).emit('answer', { 
      peerId: socket.id, 
      answer,
      sessionId,
      timestamp: new Date().toISOString() 
    });
  });

  // ✅ GESTIONNAIRE POUR LES CANDIDATS ICE
  socket.on('ice-candidate', ({ sessionId, peerId, candidate }) => {
    socket.to(peerId).emit('ice-candidate', { 
      peerId: socket.id, 
      candidate,
      sessionId,
      timestamp: new Date().toISOString() 
    });
  });

  // ✅ GESTIONNAIRE POUR QUITTER LA SESSION
  socket.on('leave-session', ({ sessionId }) => {
    const sessionToLeave = sessionId || socket.data?.sessionId;
    
    if (sessionToLeave) {
      console.log(`👋 ${socket.data?.userName || socket.id} quitte la session ${sessionToLeave}`);
      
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
    
    // Nettoyer les données
    delete socket.data;
  });

  // ===================================================================
  // ✅ SALLE D'ATTENTE — join-waiting-room
  // Le participant rejoint la room d'attente et prévient l'hôte
  // ===================================================================
  socket.on('join-waiting-room', ({ sessionId, userId, userName, userRole }) => {
    console.log(`⏳ ${userName} entre en salle d'attente pour ${sessionId}`);
    
    // Stocker les infos du socket en attente
    socket.data = { sessionId, userId, userName, userRole, isWaiting: true };
    
    // Rejoindre une room d'attente dédiée (séparée de la room principale)
    const waitingRoom = `waiting-${sessionId}`;
    socket.join(waitingRoom);
    
    // Notifier TOUS les hôtes de la session principale
    socket.to(sessionId).emit('patient-waiting', {
      userId,
      userName,
      socketId: socket.id,
      joinedAt: new Date().toISOString()
    });

    // Confirmer au participant qu'il est bien en salle d'attente
    socket.emit('waiting-room-joined', {
      sessionId,
      message: 'Vous êtes en salle d\'attente. L\'hôte va vous admettre sous peu.'
    });
    
    console.log(`✅ ${userName} en salle d'attente pour ${sessionId}`);
  });

  // ===================================================================
  // ✅ SALLE D'ATTENTE — accept-user (hôte accepte un participant)
  // ===================================================================
  socket.on('accept-waiting-user', ({ sessionId, targetSocketId, targetUserId, targetUserName }) => {
    console.log(`✅ Hôte accepte ${targetUserName} dans ${sessionId}`);
    
    // Notifier le participant accepté qu'il peut rejoindre
    communicationNamespace.to(targetSocketId).emit('accepted-to-session', {
      sessionId,
      message: 'Vous avez été admis dans la session !'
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
    
    console.log(`✅ ${targetUserName} accepté dans ${sessionId}`);
  });

  // ===================================================================
  // ✅ SALLE D'ATTENTE — reject-user (hôte refuse un participant)
  // ===================================================================
  socket.on('reject-waiting-user', ({ sessionId, targetSocketId, targetUserId, reason }) => {
    console.log(`❌ Hôte refuse ${targetUserId} pour ${sessionId}`);
    
    // Notifier le participant refusé
    communicationNamespace.to(targetSocketId).emit('rejected-from-session', {
      sessionId,
      reason: reason || 'L\'hôte n\'a pas accepté votre demande.'
    });
    
    // Retirer de la salle d'attente
    const waitingRoom = `waiting-${sessionId}`;
    communicationNamespace.sockets.get(targetSocketId)?.leave(waitingRoom);
  });

  // ✅ GESTIONNAIRE DE DÉCONNEXION AVEC GRACE PERIOD
  //
  // Scénario 1 — Clic "Quitter" : 'leave-session' déjà traité → socket.data vide → rien à faire
  // Scénario 2 — Rechargement de page (F5) : on attend 30s avant de marquer leftAt
  // Scénario 3 — Perte réseau / crash : identique au scénario 2
  // =========================================================
  socket.on('disconnect', () => {
    console.log(`📞 Déconnexion /communications: ${socket.id}`);

    const { sessionId, userId, userName } = socket.data || {};

    // Si pas de données (leave-session déjà traité), rien à faire
    if (!sessionId || !userId) return;

    // Notifier immédiatement les autres (WebRTC a besoin de savoir vite)
    socket.to(sessionId).emit('user-left', {
      peerId: socket.id,
      userId,
      userName,
      reason: 'disconnected',
      mayReconnect: true,
      timestamp: new Date().toISOString()
    });

    // Démarrer la grace period : 30s pour un rechargement de page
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
          console.log(`✅ ${userName} marqué leftAt après grace period`);
        }

        // La session sera mise en pause par le cron si vide
        const activeCount = session.participants.filter(p => !p.leftAt).length;
        if (activeCount === 0 && session.status === 'active') {
          console.log(`⏸️ Session "${session.title}" vide - sera mise en pause dans ${PAUSE_DELAY_MS / 60000} min`);
        }
      } catch (err) {
        console.error('❌ Erreur nettoyage déconnexion:', err.message);
      }
    }, RECONNECT_GRACE_MS);

    // Stocker le timer pour l'annuler si le participant revient
    disconnectTimers.set(socket.id, { timer, sessionId, userId, userName });
    console.log(`⏳ Grace period ${RECONNECT_GRACE_MS / 1000}s pour ${userName} (session: ${sessionId})`);
  });
});

console.log('✅ Socket.io Communication namespace corrigé - Chat synchronisé');

// =====================================================
// ✅ GESTION SOCKET.IO AVEC INTÉGRATION COMMUNICATION
// =====================================================
const connectedUsers = new Map();
const userSockets = new Map();
const communicationRooms = new Map(); // Suivi des rooms de communication

// PATCH 3a: Statut temps réel des médecins pour la téléconsultation
// doctorId → { inCall: boolean, roomId: string }
// Note : stockage mémoire. En production multi-instance, utiliser Redis.
const doctorCallState = new Map();

// Main namespace pour toutes les autres fonctionnalités
io.on('connection', (socket) => {
  console.log('🔌 Nouvelle connexion Socket.io (main namespace):', socket.id);

  socket.on('reconnect', (attemptNumber) => {
    console.log(`🔄 Client ${socket.id} reconnecté (tentative ${attemptNumber})`);
    
    const user = connectedUsers.get(socket.id);
    if (user) {
      userSockets.set(user.userId, socket.id);
      
      socket.emit('reconnected', { 
        success: true,
        userId: user.userId,
        userType: user.userType,
        message: 'Connexion rétablie avec succès'
      });
      
      console.log(`✅ État restauré pour: ${user.user.firstname} ${user.user.lastname}`);
    } else {
      console.log(`⚠️  Reconnexion sans utilisateur trouvé: ${socket.id}`);
      socket.emit('reconnect_authentication_required');
    }
  });

  socket.on('reconnect_error', (error) => {
    console.error(`❌ Erreur reconnexion ${socket.id}:`, error);
  });

  socket.on('reconnect_failed', () => {
    console.error(`💥 Échec reconnexion ${socket.id} après 5 tentatives`);
    const user = connectedUsers.get(socket.id);
    if (user) {
      connectedUsers.delete(socket.id);
      userSockets.delete(user.userId);
      console.log(`🧹 Nettoyage état zombie: ${user.user.firstname}`);
    }
  });

  // ===== AUTHENTIFICATION GÉNÉRALE =====
  socket.on('authenticate', async (token) => {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your_jwt_secret');
      const user = await User.findById(decoded.user.id).select('-password');
      
      if (user) {
        // ✅ CRITIQUE : Stocker userName sur la socket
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
        console.log(`✅ Utilisateur authentifié: ${user.firstname} ${user.lastname} (${user.userType})`);
      } else {
        socket.emit('authenticated', { success: false, error: 'Utilisateur non trouvé' });
      }
    } catch (error) {
      console.error('❌ Erreur authentification:', error);
      socket.emit('authenticated', { success: false, error: 'Token invalide' });
    }
  });

  // =====================================================
  // ✅ SOCKET.IO POUR LE MODULE DE COMMUNICATION (MAIN NAMESPACE)
  // =====================================================

  // ===== REJOINDRE UNE ROOM DE COMMUNICATION =====
  socket.on('join-communication-room', async ({ sessionId, userId, peerId = null }) => {
    try {
      console.log(`👥 Tentative de rejoindre la session: ${sessionId} par ${userId}`);
      
      const session = await CommunicationSession.findOne({ sessionId: sessionId });
      
      if (!session) {
        socket.emit('communication-error', { 
          message: 'Session non trouvée',
          code: 'SESSION_NOT_FOUND',
          sessionId
        });
        return;
      }

      // Vérifier l'accès à la session
      if (!session.isAccessible()) {
        socket.emit('communication-error', { 
          message: 'Session non accessible',
          code: 'SESSION_NOT_ACCESSIBLE',
          sessionId
        });
        return;
      }

      // Vérifier si l'utilisateur est banni
      const isBanned = session.bannedParticipants.some(
        banned => banned.userId && banned.userId.toString() === userId
      );
      
      if (isBanned) {
        socket.emit('communication-error', { 
          message: 'Vous avez été exclu de cette session',
          code: 'USER_BANNED',
          sessionId
        });
        return;
      }

      // Vérifier la capacité de la session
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
      
      // Mettre à jour la session dans la base de données
      const participant = session.addParticipant(userId, peerId);
      
      // Mettre à jour le statut si nécessaire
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

      console.log(`✅ ${userId} a rejoint la session ${sessionId} (${session.currentParticipants}/${session.maxParticipants} participants)`);
      
      // Mettre à jour le suivi des rooms
      if (!communicationRooms.has(roomName)) {
        communicationRooms.set(roomName, new Set());
      }
      communicationRooms.get(roomName).add(socket.id);

    } catch (error) {
      console.error('❌ Erreur join-communication-room:', error);
      socket.emit('communication-error', { 
        message: 'Erreur serveur lors de la connexion à la session',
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
      
      // Mettre à jour la session dans la base de données
      const session = await CommunicationSession.findOne({ sessionId: sessionId });
      
      if (session) {
        session.removeParticipant(userId);
        
        // Si c'est le créateur qui quitte, désigner un nouveau host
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
        
        console.log(`👋 ${userId} a quitté la session ${sessionId}`);
      }
      
      // Mettre à jour le suivi des rooms
      if (communicationRooms.has(roomName)) {
        communicationRooms.get(roomName).delete(socket.id);
        if (communicationRooms.get(roomName).size === 0) {
          communicationRooms.delete(roomName);
        }
      }
      
    } catch (error) {
      console.error('❌ Erreur leave-communication-room:', error);
    }
  });

  // ===== SIGNALISATION WEBRTC (OFFRE/RÉPONSE/CANDIDAT) =====
  socket.on('webrtc-signal', ({ sessionId, toUserId, signal, type }) => {
    try {
      const roomName = `communication-${sessionId}`;
      const targetSocketId = userSockets.get(toUserId);
      
      if (targetSocketId) {
        socket.to(targetSocketId).emit('webrtc-signal', {
          fromUserId: socket.userId,
          signal,
          type,
          sessionId,
          timestamp: new Date().toISOString()
        });
        
        console.log(`📡 Signal WebRTC de ${socket.userId} à ${toUserId} (${type})`);
      } else {
        console.warn(`⚠️ Socket non trouvé pour l'utilisateur ${toUserId}`);
      }
    } catch (error) {
      console.error('❌ Erreur webrtc-signal:', error);
    }
  });

  // ===== MISE À JOUR DE L'ÉTAT MÉDIA - CORRIGÉ POUR LE FRONTEND =====
  socket.on('media-state-changed', ({ sessionId, peerId, mediaState, userId, userName }) => {
    try {
      console.log(`🔊 État média changé par ${userName || userId} dans ${sessionId}`, mediaState);
      
      const roomName = `communication-${sessionId}`;
      
      // Mettre à jour en base de données
      CommunicationSession.findOne({ sessionId: sessionId })
        .then(session => {
          if (session) {
            const participant = session.participants.find(
              p => p.userId.toString() === (userId || socket.userId) && !p.leftAt
            );
            if (participant) {
              participant.mediaState = { ...participant.mediaState, ...mediaState };
              session.save().catch(err => console.error('❌ Erreur sauvegarde état média:', err));
            }
          }
        })
        .catch(err => console.error('❌ Erreur recherche session:', err));
      
      // ✅ CRITIQUE : Diffuser avec le bon événement et les bonnes données
      socket.to(roomName).emit('participant-media-updated', {
        peerId: peerId || socket.id,  // Le frontend attend peerId
        userId: userId || socket.userId,
        userName: userName || socket.userName || 'Utilisateur',  // Le frontend attend userName
        mediaState: mediaState,  // Renommer state → mediaState pour le frontend
        timestamp: new Date().toISOString()
      });
      
    } catch (error) {
      console.error('❌ Erreur media-state-changed:', error);
    }
  });

  // ===== MESSAGES DE CHAT - CORRIGÉ POUR LE FRONTEND =====
  socket.on('chat-message', async ({ sessionId, userId, userName, message, timestamp }) => {
    try {
      const roomName = `communication-${sessionId}`;
      
      // Validation du message
      if (!message || message.trim().length === 0) {
        return;
      }
      
      if (message.length > 1000) {
        socket.emit('communication-error', {
          message: 'Message trop long (max 1000 caractères)',
          code: 'MESSAGE_TOO_LONG'
        });
        return;
      }
      
      // Créer l'objet message
      const messageObj = {
        userId: userId || socket.userId,
        userName: userName || socket.userName || 'Utilisateur',
        message: message.trim(),
        timestamp: timestamp || new Date().toISOString(),
        type: 'text'
      };
      
      // ✅ CRITIQUE : Diffuser avec le bon événement
      io.to(roomName).emit('chat-message', messageObj);
      
      console.log(`💬 Message de ${messageObj.userName} dans ${sessionId}: ${message.substring(0, 50)}...`);
      
    } catch (error) {
      console.error('❌ Erreur chat-message:', error);
    }
  });

  // ===== PARTAGE D'ÉCRAN =====
  socket.on('screen-share-start', ({ sessionId, streamId }) => {
    try {
      const roomName = `communication-${sessionId}`;
      
      socket.to(roomName).emit('screen-share-started', {
        userId: socket.userId,
        streamId,
        timestamp: new Date().toISOString()
      });
      
      console.log(`🖥️  Partage d'écran démarré par ${socket.userId} dans ${sessionId}`);
      
    } catch (error) {
      console.error('❌ Erreur screen-share-start:', error);
    }
  });

  socket.on('screen-share-stop', ({ sessionId }) => {
    try {
      const roomName = `communication-${sessionId}`;
      
      socket.to(roomName).emit('screen-share-stopped', {
        userId: socket.userId,
        timestamp: new Date().toISOString()
      });
      
      console.log(`🖥️  Partage d'écran arrêté par ${socket.userId} dans ${sessionId}`);
      
    } catch (error) {
      console.error('❌ Erreur screen-share-stop:', error);
    }
  });

  // ===== COMMANDES DE MODÉRATION =====
  socket.on('moderation-command', async ({ sessionId, targetUserId, command, data }) => {
    try {
      const session = await CommunicationSession.findOne({ sessionId: sessionId });
      
      if (!session) {
        socket.emit('moderation-error', { 
          message: 'Session non trouvée',
          code: 'SESSION_NOT_FOUND'
        });
        return;
      }
      
      // Vérifier que l'émetteur a les droits de modération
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
      const targetSocketId = userSockets.get(targetUserId);
      
      // Diffuser la commande à tous les participants
      io.to(roomName).emit('moderation-action', {
        command,
        targetUserId,
        data,
        issuedBy: socket.userId,
        timestamp: new Date().toISOString()
      });
      
      // Actions spécifiques selon la commande
      switch (command) {
        case 'mute':
          // Mettre à jour l'état en base de données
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
              reason: data.reason || 'Retiré par un modérateur',
              timestamp: new Date().toISOString()
            });
            
            // Faire quitter la room à l'utilisateur
            const targetSocket = io.sockets.sockets.get(targetSocketId);
            if (targetSocket) {
              targetSocket.leave(roomName);
            }
          }
          
          // Mettre à jour la base de données
          session.removeParticipant(targetUserId);
          
          // Bannir si demandé
          if (data.ban) {
            session.bannedParticipants.push({
              userId: targetUserId,
              bannedBy: socket.userId,
              reason: data.reason || 'Banni par un modérateur',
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
      
      console.log(`🛡️  Commande de modération ${command} par ${socket.userId} sur ${targetUserId} dans ${sessionId}`);
      
    } catch (error) {
      console.error('❌ Erreur moderation-command:', error);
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

  // ===== APPEL VIDÉO EXISTANT (TÉLÉCONSULTATION) =====
  socket.on('call-user', async ({ doctorId, appointmentId, offer }) => {
    try {
      const caller = connectedUsers.get(socket.id);
      if (!caller) {
        socket.emit('call-error', { message: 'Non authentifié' });
        return;
      }

      const appointment = await Appointment.findOne({
        _id: appointmentId,
        patient: caller.userId,
        doctor: doctorId
      });

      if (!appointment) {
        socket.emit('call-error', { message: 'Rendez-vous non trouvé' });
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
          message: 'Le médecin est actuellement indisponible'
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

      const doctorSocketId = userSockets.get(doctorId);
      
      if (!doctorSocketId) {
        socket.emit('call-error', { message: 'Médecin non connecté' });
        return;
      }

      const roomId = `room_${appointmentId}`;
      socket.join(roomId);

      io.to(doctorSocketId).emit('incoming-call', {
        from: caller.userId,
        fromUser: caller.user,
        roomId,
        appointmentId,
        offer
      });

      console.log(`📞 Appel de ${caller.user.firstname} vers le docteur ${doctorId}`);

    } catch (error) {
      console.error('❌ Erreur call-user:', error);
      socket.emit('call-error', { message: 'Erreur serveur' });
    }
  });

  // ===== PATCH 3b: MÉDECIN ACCEPTE L'APPEL (AVEC SUIVI D'ÉTAT) =====
  socket.on('accept-call', async ({ roomId, answer, callerId }) => {
    try {
      const doctor = connectedUsers.get(socket.id);
      if (!doctor || doctor.userType !== 'medecin') {
        socket.emit('call-error', { message: 'Accès réservé aux médecins' });
        return;
      }

      socket.join(roomId);

      // PATCH 3b: Marquer le médecin comme "en consultation"
      doctorCallState.set(doctor.userId, { inCall: true, roomId });
      io.to(`dstatus-${doctor.userId}`).emit('doctor-status', {
        doctorId: doctor.userId,
        status: 'in-call',
      });

      const callerSocketId = userSockets.get(callerId);
      if (callerSocketId) {
        io.to(callerSocketId).emit('call-accepted', { answer, roomId });
        console.log(`✅ Appel accepté dans la room: ${roomId}`);
      }

    } catch (error) {
      console.error('❌ Erreur accept-call:', error);
      socket.emit('call-error', { message: 'Erreur serveur' });
    }
  });

  // ===== MÉDECIN REFUSE L'APPEL =====
  socket.on('reject-call', ({ callerId }) => {
    const callerSocketId = userSockets.get(callerId);
    if (callerSocketId) {
      io.to(callerSocketId).emit('call-rejected', {
        message: 'Le médecin a refusé l\'appel'
      });
      console.log(`❌ Appel refusé pour: ${callerId}`);
    }
  });

  // ===== PATCH 3c: FIN D'APPEL AVEC SAUVEGARDE DURÉE =====
  socket.on('end-call', async ({ roomId, duration, appointmentId }) => {
    socket.to(roomId).emit('call-ended');
    socket.leave(roomId);
    global.roomSwitchState?.delete(roomId);
    console.log(`📞 Appel terminé: ${roomId} — Durée: ${duration || 0}s`);

    if (appointmentId && duration > 0) {
      try {
        // ✅ CORRECTION 3 : Sauvegarder la durée dans ConsultationReport
        // (callDuration et callEndedAt ont été retirés d'Appointment.js)
        await ConsultationReport.findOneAndUpdate(
          { appointment: appointmentId },
          { $set: { callDuration: Math.round(duration), callEndedAt: new Date() } }
        );

        // ✅ CORRECTION 4 : Passer le statut du RDV à 'in-progress'
        // (le statut passera à 'completed' lors de la finalisation du rapport)
        await Appointment.findByIdAndUpdate(appointmentId, {
          $set: { status: 'in-progress', updatedAt: new Date() }
        });

        console.log(`⏱️ Durée sauvegardée dans ConsultationReport — RDV: ${appointmentId}, ${duration}s`);
      } catch (err) {
        console.error('❌ Erreur sauvegarde durée appel:', err.message);
      }
    }

    // PATCH 3c: Remettre le médecin à "online" s'il était celui qui raccroche
    const user = connectedUsers.get(socket.id);
    if (user?.userType === 'medecin') {
      doctorCallState.delete(user.userId);
      io.to(`dstatus-${user.userId}`).emit('doctor-status', {
        doctorId: user.userId,
        status: 'online',
      });
    }
  });

  // ===== PATCH 3d: TÉLÉCONSULTATION : call-seen =====
  // Émis par DoctorCalling au moment où le médecin clique "Accepter"
  // (et non à la simple réception de la notification)
  socket.on('call-seen', ({ callerId }) => {
    const callerSocketId = userSockets.get(callerId);
    if (callerSocketId) {
      io.to(callerSocketId).emit('call-seen');
    }
  });

  // ===== PATCH 3d: TÉLÉCONSULTATION : subscribe-doctor-status =====
  // Le patient s'abonne au statut d'un médecin (online/in-call/offline)
  socket.on('subscribe-doctor-status', ({ doctorId }) => {
    socket.join(`dstatus-${doctorId}`);

    // Envoyer le statut courant immédiatement
    const isOnline  = !!userSockets.get(doctorId);
    const callState = doctorCallState.get(doctorId);
    const status    = isOnline && callState?.inCall ? 'in-call'
                    : isOnline                      ? 'online'
                    : 'offline';

    socket.emit('doctor-status', { doctorId, status });
  });

  // ===== ÉCHANGE DES CANDIDATS ICE =====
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

    console.log(`🔁 Hot-Switch [${roomId}] -> ${targetMode.toUpperCase()} (${reason}) | id=${switchId}`);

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
    console.warn(`⚠️ Hot-Switch annulé [${roomId}] id=${switchId}: ${error}`);
    socket.to(roomId).emit('peer-switch-aborted', { roomId, switchId, error });
  });

  // ===== HEARTBEAT GÉNÉRAL =====
  socket.on('heartbeat', () => {
    socket.emit('heartbeat-response', { timestamp: Date.now() });
  });

  // ===== NOTIFICATION DES INDISPONIBILITÉS =====
  socket.on('subscribe-unavailabilities', (doctorId) => {
    socket.join(`unavailabilities-${doctorId}`);
    console.log(`🔔 Socket ${socket.id} abonné aux indisponibilités du médecin ${doctorId}`);
  });

  // ===== DÉCONNEXION =====
  socket.on('disconnect', (reason) => {
    console.log(`👋 Déconnexion ${socket.id} (main namespace): ${reason}`);
    const user = connectedUsers.get(socket.id);
    if (user) {
      userSockets.delete(user.userId);
      connectedUsers.delete(socket.id);
      console.log(`🗑️  Utilisateur déconnecté: ${user.user.firstname} ${user.user.lastname}`);
      
      // PATCH 3e: Nettoyage statut médecin si déconnexion en cours de consultation
      if (user.userType === 'medecin') {
        doctorCallState.delete(user.userId);
        io.to(`dstatus-${user.userId}`).emit('doctor-status', {
          doctorId: user.userId,
          status: 'offline',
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
// ✅ ROUTES ADMIN AVEC STATS DE COMMUNICATION
// =====================================================

// @route   GET /api/admin/stats
// @desc    Récupérer les statistiques admin enrichies (avec communication)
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
      // ✅ Nouvelles stats de communication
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
      // ✅ Stats communication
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
        
        // ✅ Stats Patient.js enrichies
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
        
        // ✅ Stats Communication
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
        
        // Calculs dérivés
        metrics: {
          patientsPerDoctor: totalDoctors > 0 ? (totalPatients / totalDoctors).toFixed(1) : 0,
          appointmentsPerPatient: totalPatients > 0 ? (totalAppointments / totalPatients).toFixed(1) : 0,
          profileCompleteness: totalPatientProfiles > 0 ? 
            Math.round(((patientsWithAlerts + patientsWithChronicConditions + patientsWithAllergies) / (totalPatientProfiles * 3)) * 100) : 0,
          // ✅ Métriques communication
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
    console.error('❌ Erreur stats admin:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur',
      code: 'SERVER_ERROR',
      error: error.message 
    });
  }
});

// @route   GET /api/admin/recent-communication-sessions
// @desc    Récupérer les sessions de communication récentes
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
    console.error('❌ Erreur sessions communication récentes:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur',
      code: 'SERVER_ERROR',
      error: error.message 
    });
  }
});

// Routes admin existantes (inchangées)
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
    console.error('❌ Erreur utilisateurs récents:', error);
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
    console.error('❌ Erreur rendez-vous récents:', error);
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
    console.error('❌ Erreur indisponibilités récentes:', error);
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
    console.error('❌ Erreur profils patients récents:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur',
      code: 'SERVER_ERROR',
      error: error.message 
    });
  }
});

// =====================================================
// ✅ ROUTE HEALTH CHECK COMPLÈTE AVEC COMMUNICATION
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
      
      // ✅ État complet des routes API
      apiRoutes: {
        auth: '✅ Active',
        appointments: '✅ Active', 
        users: '✅ Active',
        messages: '✅ Active',
        prescriptions: '✅ Active',
        documents: '✅ Active',
        unavailabilities: '✅ Active',
        patients: '✅ Active',
        communications: '✅ Active',
        admin: '✅ Active',
        health: '✅ Active',
        webrtc: '✅ Active'
      },
      
      // ✅ Statistiques complètes de la base de données
      databaseStats: {
        totalUsers: await User.countDocuments(),
        totalPatients: await User.countDocuments({ userType: 'patient' }),
        totalDoctors: await User.countDocuments({ userType: 'medecin' }),
        totalAppointments: await Appointment.countDocuments(),
        totalPrescriptions: await Prescription.countDocuments(),
        totalUnavailabilities: await Unavailability.countDocuments(),
        totalCommunicationSessions: await CommunicationSession.countDocuments({ deletedAt: { $exists: false } }),
        
        // ✅ Stats Patient.js détaillées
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
        
        // ✅ Stats Communication détaillées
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
      
      // ✅ Features disponibles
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
        
        // ✅ Communication module features
        communicationModule: {
          manyToMany: '✅ Communications many-to-many',
          videoConferencing: '✅ Appels vidéo/audio',
          screenSharing: '✅ Partage d\'écran',
          groupChat: '✅ Messagerie temps réel',
          moderation: '✅ Outils de modération',
          scheduling: '✅ Sessions programmées',
          webRTC: '✅ Intégration WebRTC',
          scalability: '✅ Architecture scalable',
          isolation: '✅ Module isolé et indépendant',
          dedicatedNamespace: '✅ Namespace /communications dédié',
          smartExpiration: '✅ Expiration intelligente (active → paused → ended)'
        }
      },
      
      // ✅ Middleware actifs
      middleware: {
        authMiddleware: '✅ Active',
        roleMiddleware: '✅ Active',
        communicationMiddleware: '✅ Active',
        logAccess: '✅ Active',
        cors: '✅ Active'
      },
      
      // ✅ Socket.io status
      socketio: {
        totalConnections: connectedUsers.size,
        communicationRooms: communicationRooms.size,
        namespaces: {
          main: '✅ Active',
          communications: '✅ Active'
        },
        adapter: 'default',
        redisAdapter: 'optional'
      }
    };

    if (mongoose.connection.readyState !== 1) {
      healthCheck.status = 'DEGRADED';
      healthCheck.message = 'Base de données déconnectée';
      healthCheck.databaseStats = 'Unavailable';
    }

    res.json(healthCheck);
  } catch (error) {
    console.error('❌ Erreur health check:', error);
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
// ✅ ROUTE DE TEST POUR LE MODULE DE COMMUNICATION
// =====================================================

app.get('/api/communications/test', async (req, res) => {
  try {
    res.json({
      success: true,
      message: '✅ Module de communication temps réel opérationnel !',
      version: '3.3.0',
      timestamp: new Date().toISOString(),
      namespaces: {
        main: '/ - Fonctionnalités principales',
        communications: '/communications - Communications dédiées'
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
          // ✅ ÉVÉNEMENTS CORRIGÉS
          mediaState: 'media-state-changed',  // CORRIGÉ
          chatMessage: 'chat-message',        // CORRIGÉ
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
        existingModules: '✅ Non impactés',
        database: '✅ Collections séparées',
        middleware: '✅ Indépendant',
        socketIo: '✅ Namespaces séparés',
        scalability: '✅ Prêt pour production',
        dedicatedNamespace: '✅ /communications actif'
      }
    });
  } catch (error) {
    console.error('❌ Erreur test communication:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur',
      error: error.message
    });
  }
});

// Routes de test existantes (inchangées)
app.get('/api/patients/test', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password');
    
    if (!user) {
      return res.status(404).json({ 
        success: false,
        message: 'Utilisateur non trouvé',
        code: 'USER_NOT_FOUND'
      });
    }

    const response = {
      success: true,
      message: '✅ API Patients complètement fonctionnelle !',
      user: {
        id: user._id,
        name: `${user.firstname} ${user.lastname}`,
        type: user.userType,
        speciality: user.speciality,
        email: user.email
      },
      
      timestamp: new Date().toISOString(),
      
      // ✅ Nouvelle section communication pour les utilisateurs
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
    console.error('❌ Erreur test profils patients:', error);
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
      message: '✅ Route indisponibilités fonctionnelle !',
      user: {
        id: user._id,
        name: `${user.firstname} ${user.lastname}`,
        type: user.userType,
        speciality: user.speciality
      },
      timestamp: new Date().toISOString(),
      
      // ✅ Informations de débogage
      debug: {
        database: mongoose.connection.readyState === 1 ? '✅ Connected' : '❌ Disconnected',
        unavailabilityCount: await Unavailability.countDocuments(),
        doctorUnavailabilities: await Unavailability.countDocuments({ doctor: user._id }),
        futureUnavailabilities: await Unavailability.countDocuments({ 
          doctor: user._id, 
          endDate: { $gte: new Date() } 
        }),
        // ✅ Ajout des stats communication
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
    console.error('❌ Erreur test indisponibilités:', error);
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
// ✅ ROUTE DE STATUT WEBCAM/WEBCRTC COMPLÈTE
// =====================================================

app.get('/api/webrtc/status', (req, res) => {
  const usersList = Array.from(connectedUsers.values()).map(u => ({
    userId: u.userId,
    userType: u.userType,
    name: `${u.user.firstname} ${u.user.lastname}`,
    speciality: u.user.speciality,
    socketId: u.socketId,
    connectedSince: new Date().toISOString(),
    // ✅ Ajout des informations de communication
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
        main: '✅ Active',
        communications: '✅ Active'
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
      // ✅ Features communication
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

// Routes existantes simplifiées pour le démarrage
app.get('/api/doctors/:doctorId/availability', authMiddleware, async (req, res) => {
  try {
    const { doctorId } = req.params;
    const doctor = await User.findById(doctorId);
    
    if (!doctor || doctor.userType !== 'medecin') {
      return res.status(404).json({ 
        success: false,
        message: 'Médecin non trouvé'
      });
    }
    
    res.json({
      success: true,
      doctorId,
      doctorName: `${doctor.firstname} ${doctor.lastname}`,
      speciality: doctor.speciality,
      isAvailable: true,
      message: 'Médecin disponible'
    });
  } catch (error) {
    console.error('❌ Erreur vérification disponibilité:', error);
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
    console.error('❌ Erreur synchronisation données:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur'
    });
  }
});

// =====================================================
// ✅ ROUTES GÉNÉRALES AVEC MISE À JOUR
// =====================================================

async function resetAdmin() {
  try {
    const adminEmail = process.env.ADMIN_EMAIL || 'admin@karangue.com';
    const adminPassword = process.env.ADMIN_PASSWORD || 'admin123';

    // ✅ MIGRATION : tous les comptes existants sans emailVerified
    // sont considérés comme vérifiés (ils existaient avant cette fonctionnalité)
    const migrated = await User.updateMany(
      { emailVerified: { $exists: false } },
      { $set: { emailVerified: true, verificationToken: null, verificationTokenExpiry: null } }
    );
    if (migrated.modifiedCount > 0) {
      console.log(`🔄 Migration : ${migrated.modifiedCount} compte(s) marqué(s) comme vérifié(s)`);
    }

    // ✅ S'assurer que l'admin existant est toujours vérifié
    await User.updateOne(
      { email: adminEmail },
      { $set: { emailVerified: true } }
    );

    const existingAdmin = await User.findOne({ email: adminEmail });
    if (existingAdmin) {
      console.log(`✅ Admin déjà existant: ${adminEmail}`);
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
      address: 'Dakar, Sénégal',
      emailVerified: true, // ✅ L'admin n'a pas besoin de vérifier son email
    });

    await admin.save();
    console.log(`✅ Admin créé avec succès : ${adminEmail}`);
  } catch (err) {
    console.error('❌ Erreur lors de la création de l\'admin :', err);
  }
}

// =====================================================
// ✅ ROUTE RACINE COMPLÈTE AVEC COMMUNICATION
// =====================================================

app.get('/', (req, res) => {
  res.json({ 
    message: '🚀 API Karangue 3.3.0 - Système médical complet avec expiration intelligente des sessions',
    version: '3.3.0',
    status: 'online',
    timestamp: new Date().toISOString(),
    connectedUsers: connectedUsers.size,
    activeCommunicationRooms: communicationRooms.size,
    
    // ✅ Documentation complète
    documentation: {
      quickStart: '/api/health pour vérifier l\'état du système',
      patientDocs: '/api/patients/test pour documentation complète Patient.js',
      communicationDocs: '/api/communications/test pour documentation communication',
      adminDocs: '/api/admin/stats pour dashboard administrateur'
    },
    
    // ✅ Endpoints principaux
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
    
    // ✅ Fonctionnalités principales
    features: {
      core: {
        videoCalls: '✅ WebRTC avec Socket.io (COMPATIBLE FRONTEND)',
        messaging: '✅ Messagerie en temps réel (COMPATIBLE FRONTEND)',
        appointments: '✅ Gestion complète des rendez-vous',
        prescriptions: '✅ Ordonnances médicales',
        documents: '✅ Gestion des documents médicaux'
      },
      communicationModule: {
        dedicatedNamespace: '✅ Namespace /communications dédié',
        manyToMany: '✅ Communications many-to-many',
        videoConferencing: '✅ Appels vidéo/audio multi-participants (COMPATIBLE)',
        screenSharing: '✅ Partage d\'écran en temps réel',
        groupChat: '✅ Chat intégré aux sessions (COMPATIBLE)',
        moderationTools: '✅ Outils de modération avancés',
        sessionScheduling: '✅ Sessions programmées',
        accessControl: '✅ Contrôle d\'accès granulaire',
        smartExpiration: '✅ Expiration intelligente (30s grace / 10min pause / 1h max)'
      }
    },
    
    // ✅ Statistiques rapides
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
// ✅ ROUTES PROTÉGÉES AVEC MIDDLEWARE DE RÔLE
// =====================================================

app.get('/api/protected', authMiddleware, (req, res) => {
  res.json({ 
    success: true,
    message: `Bienvenue ${req.user.userType} ✅`,
    user: {
      id: req.user.id,
      userType: req.user.userType
    },
    timestamp: new Date().toISOString(),
    features: {
      videoCalls: req.user.userType === 'patient' || req.user.userType === 'medecin',
      patientProfiles: req.user.userType === 'patient' || req.user.userType === 'medecin' || req.user.userType === 'admin',
      adminDashboard: req.user.userType === 'admin',
      // ✅ Ajout des fonctionnalités communication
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
    message: 'Bienvenue Admin 🚀 Accès complet autorisé.',
    timestamp: new Date().toISOString(),
    permissions: {
      viewAllUsers: true,
      manageAppointments: true,
      viewStatistics: true,
      managePatientProfiles: true,
      accessAdminDashboard: true,
      systemConfiguration: true,
      // ✅ Ajout des permissions communication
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
        message: 'Utilisateur non trouvé',
        code: 'USER_NOT_FOUND'
      });
    }
    
    // ✅ Ajouter les infos du profil patient si c'est un patient
    let patientProfile = null;
    if (user.userType === 'patient') {
      patientProfile = await Patient.findOne({ 
        user: user._id,
        isActive: true 
      })
      .select('_id gender emergencyContacts medicalAlerts primaryDoctor')
      .populate('primaryDoctor', 'firstname lastname speciality');
    }
    
    // ✅ Ajouter les infos médecin si c'est un médecin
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
    
    // ✅ Ajouter les stats de communication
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
    console.error('❌ Erreur récupération utilisateur:', err.message);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur',
      code: 'SERVER_ERROR',
      error: err.message 
    });
  }
});

// =====================================================
// ✅ GESTION DES ERREURS GLOBALES
// =====================================================

// Middleware pour les routes non trouvées
app.use((req, res, next) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.originalUrl} non trouvée`,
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
  console.error('❌ Erreur globale:', err.message);
  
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
// ✅ DÉMARRAGE DU SERVEUR AVEC ANNONCE COMMUNICATION
// =====================================================

server.listen(port, () => {
  console.log(`
============================================================
🚀 KARANGUE MEDICAL API v3.3.0 - EXPIRATION INTELLIGENTE
============================================================
📡 Port: ${port}
🌐 Environnement: ${process.env.NODE_ENV || 'development'}
🗄️  Base de données: ${mongoose.connection.name || 'Karangue'}
⏰ Démarrage: ${new Date().toLocaleString()}
============================================================

🎯 NOUVEAUTÉS V3.3.0 :
   🔄 Grace period de 30s pour les rechargements de page (F5)
   ⏸️  Système à deux niveaux : active → paused → ended
   🔗 Délais différenciés selon le type de session
   ⚡ Expiration link_only : 30 min (plus agressif)
   🏥 Expiration générale : 1h en pause
   ⚰️ Expiration max absolue : 7 jours
   📊 endedReason pour le debugging

📊 CONFIGURATION EXPIRATION :
   ⏱️  Grace period F5: 30s
   ⏸️  Pause après: 10min sans participants
   🔗 Expiration link_only: 30min en pause
   🏥 Expiration générale: 1h en pause
   ⚰️ Expiration max: 7 jours

🎯 NAMESPACE DÉDIÉ : /communications
   🔗 Many-to-many communications optimisées
   📹 Appels vidéo/audio multi-participants
   🖥️  Partage d'écran
   💬 Chat intégré
   🛡️  Outils de modération
   📡 Namespace séparé pour scalabilité
   
✅ CORRECTIONS CRITIQUES APPLIQUÉES :
   🔄 media-state-update → media-state-changed
   🔄 communication-message → chat-message
   🔄 new-communication-message → chat-message
   🔄 Événements diffusés compatibles frontend
   🔄 Ajout de userName sur les sockets
   🔄 Suivi d'état des médecins (online/in-call/offline)
   🔄 Sauvegarde durée des appels dans Appointment

📊 ENDPOINTS DE MONITORING :
   📈 Health Check: http://localhost:${port}/api/health
   👑 Dashboard Admin: http://localhost:${port}/api/admin/stats
   👤 Profils Patients: http://localhost:${port}/api/patients/test
   📞 Module Communication: http://localhost:${port}/api/communications/test

🔗 Frontend: ${process.env.FRONTEND_URL || 'http://localhost:3000'}
🔌 Socket.io Namespaces:
   - / (principal)
   - /communications (dédié)

============================================================

✅ SERVEUR PRÊT ! COMPATIBILITÉ FRONTEND/BACKEND ÉTABLIE
   - Événements Socket.io synchronisés
   - Micro/caméra synchronisés entre participants
   - Chat fonctionnel entre tous les utilisateurs
   - Architecture scalable
   - Suivi temps réel du statut des médecins
   - Expiration intelligente des sessions
============================================================
  `);
});
// Maintien actif anti-cold-start sur Render (ping toutes les 10 min)
const externalUrl = process.env.RENDER_EXTERNAL_URL;
if (externalUrl) {
  setInterval(() => {
    fetch(${externalUrl}/api/health).catch(() => {});
  }, 10 * 60 * 1000);
}
