// models/Appointment.js
const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const appointmentSchema = new Schema({
  // Le médecin qui a créé le rendez-vous
  doctor: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  
  // Le patient qui a réservé le rendez-vous
  patient: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    // Le patient n'est pas requis au moment de la création du créneau
    // Un créneau est d'abord disponible avant d'être réservé par un patient
  },
  
  date: {
    type: Date,
    required: true,
  },

  // Statut du rendez-vous
  status: {
    type: String,
    enum: ['available', 'reserved', 'confirmed', 'in-progress', 'completed', 'cancelled', 'no-show'],
    default: 'available',
  },

  // Type de consultation
  typeOfConsultation: {
    type: String,
    enum: ['video', 'phone', 'in-person'],
    default: 'video',
  },

  // Motif de la consultation (renseigné par le patient lors de la réservation)
  reason: {
    type: String,
    default: '',
  },

  // Informations de paiement / facturation (si nécessaire)
  price: {
    type: Number,
    min: 0,
  },
  isPaid: {
    type: Boolean,
    default: false,
  },
  paymentMethod: {
    type: String,
    enum: ['card', 'cash', 'insurance', 'none'],
    default: 'none',
  },

  // Pour les consultations en présentiel (adresse du cabinet)
  location: {
    type: String,
    default: '',
  },

  // Référence vers le rapport de consultation (nouveau)
  consultationReport: {
    type: Schema.Types.ObjectId,
    ref: 'ConsultationReport',
  },

  createdAt: {
    type: Date,
    default: Date.now,
  },
  
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

// Middleware pre-save pour mettre à jour updatedAt
appointmentSchema.pre('save', function(next) {
  this.updatedAt = Date.now();
  next();
});

const Appointment = mongoose.model('Appointment', appointmentSchema);

module.exports = Appointment;