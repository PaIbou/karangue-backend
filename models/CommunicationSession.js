// models/CommunicationSession.js
// VERSION 2.1 - AVEC GESTION DE L'ÉTAT PAUSED ET ENDEDREASON AMÉLIORÉE
//
// AMÉLIORATIONS INTÉGRÉES :
// ✅ Ajout de l'état 'paused' pour les sessions en pause
// ✅ Ajout du champ 'endedReason' pour le debugging
// ✅ Méthode terminate() avec paramètre 'force' pour écrasement forcé
// ✅ Index optimisés pour les nouvelles requêtes
// ✅ Méthodes utilitaires pour la gestion des sessions en pause
// ✅ Support de l'expiration intelligente

const mongoose = require('mongoose');
const Schema = mongoose.Schema;

/**
 * Sous-schéma pour un participant
 */
const participantSchema = new Schema({
  userId: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  joinedAt: {
    type: Date,
    default: Date.now
  },
  leftAt: {
    type: Date
  },
  role: {
    type: String,
    enum: ['host', 'co-host', 'participant', 'guest'],
    default: 'participant'
  },
  peerId: {
    type: String,
    sparse: true
  },
  mediaState: {
    audio: { type: Boolean, default: false },
    video: { type: Boolean, default: false },
    screenShare: { type: Boolean, default: false }
  },
  networkStats: {
    lastUpdate: Date,
    bitrate: Number,
    packetLoss: Number,
    latency: Number,
    jitter: Number
  }
}, { _id: false });

/**
 * Sous-schéma pour un invité
 */
const invitedParticipantSchema = new Schema({
  userId: {
    type: Schema.Types.ObjectId,
    ref: 'User'
  },
  email: {
    type: String,
    lowercase: true,
    trim: true
  },
  invitedAt: {
    type: Date,
    default: Date.now
  },
  status: {
    type: String,
    enum: ['pending', 'accepted', 'declined', 'canceled'],
    default: 'pending'
  }
}, { _id: false });

/**
 * Sous-schéma pour un utilisateur banni
 */
const bannedParticipantSchema = new Schema({
  userId: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  bannedAt: {
    type: Date,
    default: Date.now
  },
  bannedBy: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  reason: {
    type: String,
    trim: true
  },
  duration: {
    type: Number,
    default: 0
  }
}, { _id: false });

/**
 * Sous-schéma pour un modérateur
 */
const moderatorSchema = new Schema({
  userId: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  addedAt: {
    type: Date,
    default: Date.now
  },
  permissions: {
    canMuteParticipants: { type: Boolean, default: true },
    canRemoveParticipants: { type: Boolean, default: true },
    canLockSession: { type: Boolean, default: false },
    canChangeSettings: { type: Boolean, default: false }
  }
}, { _id: false });

/**
 * Sous-schéma pour les statistiques de session
 */
const sessionStatsSchema = new Schema({
  totalParticipants: { type: Number, default: 0 },
  peakParticipants: { type: Number, default: 0 },
  averageDuration: { type: Number, default: 0 },
  totalDuration: { type: Number, default: 0 },
  mediaQuality: {
    averageBitrate: Number,
    averageLatency: Number,
    averagePacketLoss: Number
  }
}, { _id: false });

/**
 * Schéma principal de la session de communication
 */
const communicationSessionSchema = new Schema({
  // Identification
  sessionId: {
    type: String,
    required: true,
    unique: true,
    index: true,
    default: () => `comm_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
  },
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 100
  },
  description: {
    type: String,
    trim: true,
    maxlength: 500
  },

  // Créateur et propriété
  creator: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  creatorType: {
    type: String,
    enum: ['patient', 'medecin', 'admin'],
    required: true
  },

  // Configuration de la session
  sessionType: {
    type: String,
    enum: ['one-to-one', 'group', 'conference'],
    required: true,
    default: 'group'
  },
  mediaType: {
    type: String,
    enum: ['video', 'audio', 'mixed', 'screen_share'],
    default: 'mixed'
  },
  accessType: {
    type: String,
    // 📌 DIFFÉRENCE ENTRE TYPES D'ACCÈS:
    // - 'public' : Visible par tous, accessible sans restriction
    // - 'link_only' : Visible uniquement via lien direct + code à 6 chiffres
    // - 'password_protected' : Protégé par mot de passe
    // - 'private' : Visible UNIQUEMENT pour le créateur et les invités explicites
    enum: ['public', 'private', 'password_protected', 'link_only'],
    default: 'public'
  },
  password: {
    type: String,
    sparse: true
  },

  // Code d'accès pour les sessions link_only (6 chiffres)
  joinCode: {
    type: String,
    sparse: true,
    index: true
  },

  // Capacité et participants
  maxParticipants: {
    type: Number,
    min: 2,
    max: 1000,
    default: 10
  },
  participants: [participantSchema],
  invitedParticipants: [invitedParticipantSchema],
  bannedParticipants: [bannedParticipantSchema],
  moderators: [moderatorSchema],

  // Planning
  scheduledStart: {
    type: Date,
    index: true
  },
  actualStart: {
    type: Date
  },
  scheduledEnd: {
    type: Date
  },
  actualEnd: {
    type: Date
  },

  // État - VERSION AMÉLIORÉE AVEC 'paused'
  status: {
    type: String,
    enum: ['scheduled', 'active', 'paused', 'ended', 'canceled'],
    default: 'scheduled',
    index: true
  },
  
  // ✅ NOUVEAU : Raison de l'expiration (pour debugging)
  endedReason: {
    type: String,
    enum: [
      'scheduled_end',           // Fin programmée dépassée
      'empty_session',           // Plus de participants (ancien système)
      'pause_expired',           // Expiration après pause (1h)
      'link_only_expired',       // Session link_only expirée (30min)
      'max_age_reached',         // 7 jours max atteint
      'orphaned_on_restart',     // Orpheline au redémarrage du serveur
      'manual_termination',      // Terminée manuellement par un admin/host
      'auto_expired_on_startup'  // Expirée automatiquement au démarrage
    ],
    default: null,
    sparse: true,
    index: true
  },

  isLocked: {
    type: Boolean,
    default: false
  },
  isRecording: {
    type: Boolean,
    default: false
  },

  // Configuration WebRTC / Réseau
  networkConfig: {
    iceServers: [{
      urls: String,
      username: String,
      credential: String
    }],
    preferredCodec: {
      video: { type: String, default: 'VP8' },
      audio: { type: String, default: 'opus' }
    },
    bandwidth: {
      video: { type: Number, default: 500 },
      audio: { type: Number, default: 64 }
    },
    simulcast: { type: Boolean, default: false },
    sdpSemantics: { type: String, default: 'unified-plan' }
  },

  // Métadonnées et statistiques
  tags: [{
    type: String,
    trim: true,
    lowercase: true
  }],
  category: {
    type: String,
    enum: [
      'consultation',
      'medical',
      'meeting',
      'training',
      'support',
      'social',
      'emergency',
      'followup',
      'other'
    ],
    default: 'meeting'
  },
  language: {
    type: String,
    default: 'fr'
  },
  timezone: {
    type: String,
    default: 'UTC'
  },
  stats: sessionStatsSchema,

  // Timestamps
  createdAt: {
    type: Date,
    default: Date.now,
    index: true
  },
  updatedAt: {
    type: Date,
    default: Date.now
  },
  deletedAt: {
    type: Date,
    sparse: true,
    index: true
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

/**
 * Virtuals et méthodes utilitaires
 */

// Nombre actuel de participants
communicationSessionSchema.virtual('currentParticipants').get(function() {
  return this.participants.filter(p => !p.leftAt).length;
});

// Durée de la session
communicationSessionSchema.virtual('duration').get(function() {
  if (!this.actualStart) return 0;
  
  const end = this.actualEnd || new Date();
  return Math.round((end - this.actualStart) / 60000);
});

// Vérifier si la session est en cours
communicationSessionSchema.virtual('isActive').get(function() {
  return this.status === 'active';
});

// Vérifier si la session est programmée
communicationSessionSchema.virtual('isScheduled').get(function() {
  return this.status === 'scheduled' && this.scheduledStart > new Date();
});

// ✅ NOUVEAU : Vérifier si la session est en pause
communicationSessionSchema.virtual('isPaused').get(function() {
  return this.status === 'paused';
});

// ✅ NOUVEAU : Vérifier si la session peut être réactivée
communicationSessionSchema.virtual('canBeResumed').get(function() {
  return this.status === 'paused' && this.deletedAt === undefined;
});

// ✅ NOUVEAU : Temps écoulé depuis la dernière activité
communicationSessionSchema.virtual('inactivityDuration').get(function() {
  const lastActivity = this.updatedAt || this.createdAt;
  return Date.now() - new Date(lastActivity).getTime();
});

// Vérifier si la session est accessible
communicationSessionSchema.methods.isAccessible = function() {
  if (this.status === 'ended' || this.status === 'canceled') return false;
  if (this.isLocked) return false;
  if (this.deletedAt) return false;
  
  if (this.status === 'scheduled') {
    return new Date() >= this.scheduledStart;
  }
  
  // ✅ Les sessions en pause sont accessibles (seront réactivées)
  if (this.status === 'paused') {
    return true;
  }
  
  return true;
};

// Ajouter un participant
communicationSessionSchema.methods.addParticipant = function(userId, peerId = null) {
  const existingParticipant = this.participants.find(
    p => p.userId.toString() === userId.toString() && !p.leftAt
  );
  
  if (existingParticipant) {
    existingParticipant.peerId = peerId;
    existingParticipant.joinedAt = new Date();
    existingParticipant.leftAt = null;
    return existingParticipant;
  }
  
  const participant = {
    userId,
    joinedAt: new Date(),
    peerId,
    role: this.creator.toString() === userId.toString() ? 'host' : 'participant'
  };
  
  this.participants.push(participant);
  
  if (this.stats) {
    this.stats.totalParticipants = Math.max(this.stats.totalParticipants, this.participants.length);
    this.stats.peakParticipants = Math.max(this.stats.peakParticipants, this.currentParticipants);
  }
  
  return participant;
};

// Retirer un participant
communicationSessionSchema.methods.removeParticipant = function(userId) {
  const participant = this.participants.find(
    p => p.userId.toString() === userId.toString() && !p.leftAt
  );
  
  if (participant) {
    participant.leftAt = new Date();
    return participant;
  }
  
  return null;
};

// Vérifier si un utilisateur est participant actif
communicationSessionSchema.methods.isActiveParticipant = function(userId) {
  return this.participants.some(
    p => p.userId.toString() === userId.toString() && !p.leftAt
  );
};

// Obtenir la liste des participants actifs
communicationSessionSchema.methods.getActiveParticipants = function() {
  return this.participants.filter(p => !p.leftAt);
};

// Générer un lien d'invitation
communicationSessionSchema.methods.generateInviteLink = function() {
  const baseUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
  return `${baseUrl}/communication/join/${this.sessionId}`;
};

// Mettre à jour les statistiques réseau d'un participant
communicationSessionSchema.methods.updateNetworkStats = function(userId, stats) {
  const participant = this.participants.find(
    p => p.userId.toString() === userId.toString() && !p.leftAt
  );
  
  if (participant) {
    participant.networkStats = {
      ...stats,
      lastUpdate: new Date()
    };
    return true;
  }
  
  return false;
};

// ✅ NOUVEAU : Mettre la session en pause
communicationSessionSchema.methods.pause = function() {
  if (this.status === 'active') {
    this.status = 'paused';
    this.updatedAt = new Date();
    return true;
  }
  return false;
};

// ✅ NOUVEAU : Réactiver une session en pause
communicationSessionSchema.methods.resume = function() {
  if (this.status === 'paused') {
    this.status = 'active';
    this.updatedAt = new Date();
    return true;
  }
  return false;
};

// ✅ NOUVEAU : Terminer la session avec une raison (version améliorée avec force)
// @param {string} reason - La raison de la terminaison
// @param {boolean} force - Si true, écrase la raison existante
communicationSessionSchema.methods.terminate = function(reason, force = false) {
  if (this.status !== 'ended' && this.status !== 'canceled') {
    this.status = 'ended';
    this.actualEnd = new Date();
    this.updatedAt = new Date();
    
    // Écraser la raison si force=true ou si pas de raison existante
    if (reason && (force || !this.endedReason)) {
      this.endedReason = reason;
    }
    return true;
  }
  return false;
};

// Index composés pour les performances
communicationSessionSchema.index({ status: 1, scheduledStart: 1 });
communicationSessionSchema.index({ creator: 1, createdAt: -1 });
communicationSessionSchema.index({ 'participants.userId': 1, status: 1 });
communicationSessionSchema.index({ sessionId: 1, accessType: 1 });
communicationSessionSchema.index({ tags: 1, category: 1 });
communicationSessionSchema.index({ createdAt: -1, status: 1, sessionType: 1 });
// ✅ Nouveaux index pour l'expiration intelligente
communicationSessionSchema.index({ status: 1, updatedAt: 1 });
communicationSessionSchema.index({ accessType: 1, status: 1, updatedAt: 1 });
communicationSessionSchema.index({ endedReason: 1, status: 1 });

// Middleware pre-save
communicationSessionSchema.pre('save', function(next) {
  this.updatedAt = new Date();
  
  // Mettre à jour automatiquement le statut des sessions programmées
  if (this.status === 'scheduled' && this.scheduledStart && new Date() >= this.scheduledStart) {
    this.status = 'active';
    this.actualStart = this.actualStart || new Date();
  }
  
  // ✅ Les sessions en pause ne sont pas automatiquement terminées
  // La terminaison est gérée par le cron
  if (this.status === 'active' && this.scheduledEnd && new Date() > this.scheduledEnd) {
    this.status = 'ended';
    this.actualEnd = this.actualEnd || new Date();
    if (!this.endedReason) this.endedReason = 'scheduled_end';
  }
  
  next();
});

const CommunicationSession = mongoose.model('CommunicationSession', communicationSessionSchema);

module.exports = CommunicationSession;