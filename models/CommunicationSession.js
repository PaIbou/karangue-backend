// models/CommunicationSession.js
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
    type: String, // ID WebRTC du peer
    sparse: true
  },
  mediaState: {
    audio: { type: Boolean, default: false },
    video: { type: Boolean, default: false },
    screenShare: { type: Boolean, default: false }
  },
  networkStats: {
    lastUpdate: Date,
    bitrate: Number, // kbps
    packetLoss: Number, // percentage
    latency: Number, // ms
    jitter: Number // ms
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
    type: Number, // Durée en minutes, 0 = permanent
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
  averageDuration: { type: Number, default: 0 }, // minutes
  totalDuration: { type: Number, default: 0 }, // minutes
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
    // link_only = visible uniquement via lien, join refusé sans invitation
    enum: ['public', 'private', 'password_protected', 'link_only'],
    default: 'public'
  },
  password: {
    type: String,
    sparse: true
  },

  // Code d'accès pour les sessions link_only (6 chiffres, généré automatiquement)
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

  // État
  status: {
    type: String,
    enum: ['scheduled', 'active', 'paused', 'ended', 'canceled'],
    default: 'scheduled',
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
      video: { type: Number, default: 500 }, // kbps
      audio: { type: Number, default: 64 }   // kbps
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
      'consultation',  // Consultation médicale générale
      'medical',       // ✅ AJOUTÉ - Session médicale spécialisée
      'meeting',       // Réunion générale
      'training',      // Formation/Webinaire
      'support',       // Support/Assistance
      'social',        // Session sociale
      'emergency',     // Urgence médicale
      'followup',      // Suivi médical
      'other'          // Autre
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
    sparse: true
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
  return Math.round((end - this.actualStart) / 60000); // minutes
});

// Vérifier si la session est en cours
communicationSessionSchema.virtual('isActive').get(function() {
  return this.status === 'active';
});

// Vérifier si la session est programmée
communicationSessionSchema.virtual('isScheduled').get(function() {
  return this.status === 'scheduled' && this.scheduledStart > new Date();
});

// Vérifier si la session est accessible
communicationSessionSchema.methods.isAccessible = function() {
  if (this.status === 'ended' || this.status === 'canceled') return false;
  if (this.isLocked) return false;
  if (this.deletedAt) return false;
  
  if (this.status === 'scheduled') {
    return new Date() >= this.scheduledStart;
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
  
  // Mettre à jour les statistiques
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

// Index composés pour les performances
communicationSessionSchema.index({ status: 1, scheduledStart: 1 });
communicationSessionSchema.index({ creator: 1, createdAt: -1 });
communicationSessionSchema.index({ 'participants.userId': 1, status: 1 });
communicationSessionSchema.index({ sessionId: 1, accessType: 1 });
communicationSessionSchema.index({ tags: 1, category: 1 });
communicationSessionSchema.index({ createdAt: -1, status: 1, sessionType: 1 });

// Middleware pre-save
communicationSessionSchema.pre('save', function(next) {
  this.updatedAt = new Date();
  
  // Mettre à jour automatiquement le statut
  if (this.status === 'scheduled' && this.scheduledStart && new Date() >= this.scheduledStart) {
    this.status = 'active';
    this.actualStart = this.actualStart || new Date();
  }
  
  // Marquer comme terminé si dépassé
  if (this.status === 'active' && this.scheduledEnd && new Date() > this.scheduledEnd) {
    this.status = 'ended';
    this.actualEnd = this.actualEnd || new Date();
  }
  
  next();
});

const CommunicationSession = mongoose.model('CommunicationSession', communicationSessionSchema);

module.exports = CommunicationSession;