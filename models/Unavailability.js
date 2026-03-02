// models/Unavailability.js
const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const unavailabilitySchema = new Schema({
  // Le médecin concerné par l'indisponibilité
  doctor: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true, // ✅ OPTIMISATION : Index pour requêtes rapides
  },
  
  // Date et heure de début de l'indisponibilité
  startDate: {
    type: Date,
    required: true,
    index: true, // ✅ OPTIMISATION : Index pour recherches par date
  },
  
  // Date et heure de fin de l'indisponibilité
  endDate: {
    type: Date,
    required: true,
    validate: {
      validator: function(value) {
        return value > this.startDate;
      },
      message: 'La date de fin doit être postérieure à la date de début'
    }
  },
  
  // Type d'indisponibilité
  type: {
    type: String,
    enum: ['conge', 'urgence', 'formation', 'autre'],
    default: 'conge',
  },
  
  // Raison de l'indisponibilité
  reason: {
    type: String,
    required: true,
    trim: true,
    maxlength: [500, 'La raison ne peut pas dépasser 500 caractères']
  },
  
  // Date de création
  createdAt: {
    type: Date,
    default: Date.now,
  },
  
  // ✅ NOUVEAU : Traçabilité
  updatedAt: {
    type: Date,
    default: Date.now,
  }
});

// ✅ OPTIMISATION : Index composé pour recherches complexes
unavailabilitySchema.index({ doctor: 1, startDate: 1, endDate: 1 });

// ✅ OPTIMISATION : Index pour recherche des indisponibilités futures
unavailabilitySchema.index({ doctor: 1, endDate: 1 });

// ✅ MIDDLEWARE : Mise à jour automatique de updatedAt
unavailabilitySchema.pre('save', function(next) {
  this.updatedAt = Date.now();
  next();
});

// ✅ MÉTHODE UTILITAIRE : Vérifier si une date chevauche cette indisponibilité
unavailabilitySchema.methods.overlaps = function(startDate, endDate) {
  return this.startDate <= endDate && this.endDate >= startDate;
};

// ✅ MÉTHODE STATIQUE : Trouver toutes les indisponibilités qui chevauchent une période
unavailabilitySchema.statics.findOverlapping = function(doctorId, startDate, endDate) {
  return this.find({
    doctor: doctorId,
    $or: [
      { startDate: { $lte: endDate }, endDate: { $gte: startDate } }
    ]
  });
};

// ✅ MÉTHODE STATIQUE : Vérifier si un médecin est disponible à une date donnée
unavailabilitySchema.statics.isAvailable = async function(doctorId, dateTime) {
  const date = new Date(dateTime);
  const unavailability = await this.findOne({
    doctor: doctorId,
    startDate: { $lte: date },
    endDate: { $gte: date }
  });
  
  return !unavailability; // Retourne true si disponible, false si indisponible
};

// ✅ MÉTHODE STATIQUE : Récupérer les indisponibilités futures d'un médecin
unavailabilitySchema.statics.getFutureUnavailabilities = function(doctorId) {
  return this.find({
    doctor: doctorId,
    endDate: { $gte: new Date() }
  }).sort({ startDate: 1 });
};

const Unavailability = mongoose.model('Unavailability', unavailabilitySchema);

module.exports = Unavailability;