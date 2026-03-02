// models/SuspensionRequest.js
// Demandes de déblocage envoyées par les utilisateurs suspendus depuis LoginPage
const mongoose = require('mongoose');

const suspensionRequestSchema = new mongoose.Schema({
  // Infos de l'utilisateur (saisi manuellement — il ne peut pas se connecter)
  firstname: {
    type: String,
    required: true,
    trim: true,
    maxlength: 80,
  },
  lastname: {
    type: String,
    required: true,
    trim: true,
    maxlength: 80,
  },
  email: {
    type: String,
    required: true,
    trim: true,
    lowercase: true,
    maxlength: 200,
  },
  message: {
    type: String,
    required: true,
    trim: true,
    maxlength: 1000,
  },

  // Statut de la demande côté admin
  read: {
    type: Boolean,
    default: false,
  },

  // Référence vers l'utilisateur si son email correspond à un compte suspendu
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },

  createdAt: {
    type: Date,
    default: Date.now,
  },
});

// Index pour trier par date décroissante et filtrer les non-lus rapidement
suspensionRequestSchema.index({ createdAt: -1 });
suspensionRequestSchema.index({ read: 1, createdAt: -1 });

module.exports = mongoose.model('SuspensionRequest', suspensionRequestSchema);