// models/Conversation.js
const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const ConversationSchema = new Schema({
  // Participants à la conversation
  participants: [{
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true
  }],
  // Pour un accès rapide, on peut spécifier les deux rôles
  patient: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  doctor: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  lastMessage: {
    type: Schema.Types.ObjectId,
    ref: 'Message'
  }
}, {
  timestamps: true // ajoute createdAt et updatedAt
});

// Assure qu'il n'y a qu'une seule conversation entre une paire patient/médecin
ConversationSchema.index({ patient: 1, doctor: 1 }, { unique: true });

module.exports = mongoose.model('Conversation', ConversationSchema);