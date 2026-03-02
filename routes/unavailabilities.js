// routes/unavailabilities.js
const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/authMiddleware');
const Unavailability = require('../models/Unavailability');
const Appointment = require('../models/Appointment');
const User = require('../models/User');

//==============================================================
// UTILITAIRES
//==============================================================

// ✅ Validation des dates
const validateDates = (startDate, endDate) => {
  const start = new Date(startDate);
  const end = new Date(endDate);
  
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    return { valid: false, error: 'Dates invalides' };
  }
  
  if (start >= end) {
    return { valid: false, error: 'La date de fin doit être postérieure à la date de début' };
  }
  
  // ✅ Vérifier que les dates ne sont pas trop anciennes
  const now = new Date();
  if (end < now) {
    return { valid: false, error: 'Impossible de créer une indisponibilité dans le passé' };
  }
  
  return { valid: true, start, end };
};

// ✅ Vérification des permissions
const checkDoctorPermission = async (userId) => {
  const user = await User.findById(userId);
  if (!user || user.userType !== 'medecin') {
    throw new Error('Accès réservé aux médecins');
  }
  return user;
};

//==============================================================
// ROUTES INDISPONIBILITÉS MÉDECIN
//==============================================================

// @route   POST /api/unavailabilities/create
// @desc    Créer une nouvelle période d'indisponibilité
// @access  Private (Médecin uniquement)
router.post('/create', authMiddleware, async (req, res) => {
  const { startDate, endDate, reason, type, force } = req.body;
  const doctorId = req.user.id;

  try {
    // Vérifier que l'utilisateur est un médecin
    const user = await checkDoctorPermission(doctorId);

    // ✅ Validation des dates
    const validation = validateDates(startDate, endDate);
    if (!validation.valid) {
      return res.status(400).json({ msg: validation.error });
    }
    
    const { start, end } = validation;

    // Vérifier les chevauchements avec des indisponibilités existantes
    const overlappingUnavailability = await Unavailability.findOne({
      doctor: doctorId,
      $or: [
        { startDate: { $lte: end }, endDate: { $gte: start } }
      ]
    });

    if (overlappingUnavailability) {
      return res.status(400).json({ 
        msg: 'Cette période chevauche une indisponibilité existante',
        existing: {
          reason: overlappingUnavailability.reason,
          startDate: overlappingUnavailability.startDate,
          endDate: overlappingUnavailability.endDate,
          type: overlappingUnavailability.type
        }
      });
    }

    // Vérifier s'il y a des rendez-vous confirmés pendant cette période
    const conflictingAppointments = await Appointment.find({
      doctor: doctorId,
      patient: { $ne: null }, // Rendez-vous confirmés uniquement
      date: { $gte: start, $lte: end }
    }).populate('patient', 'firstname lastname email phone');

    // ✅ Si conflits ET pas de force, demander confirmation
    if (conflictingAppointments.length > 0 && !force) {
      return res.status(409).json({ 
        msg: `⚠️ ${conflictingAppointments.length} rendez-vous confirmé(s) pendant cette période`,
        conflicts: conflictingAppointments.map(apt => ({
          appointmentId: apt._id,
          date: apt.date,
          patient: {
            id: apt.patient._id,
            name: `${apt.patient.firstname} ${apt.patient.lastname}`,
            email: apt.patient.email,
            phone: apt.patient.phone
          }
        })),
        requiresConfirmation: true,
        message: 'Vous devez contacter ces patients avant de continuer. Utilisez force=true pour confirmer.'
      });
    }

    // Créer l'indisponibilité
    const newUnavailability = new Unavailability({
      doctor: doctorId,
      startDate: start,
      endDate: end,
      reason,
      type: type || 'conge',
    });

    await newUnavailability.save();

    // Supprimer automatiquement les créneaux disponibles (non réservés) dans cette période
    const deletedSlots = await Appointment.deleteMany({
      doctor: doctorId,
      patient: null, // Créneaux non réservés uniquement
      date: { $gte: start, $lte: end }
    });

    // ✅ Logs pour monitoring
    console.log(`✅ Indisponibilité créée par Dr. ${user.firstname} ${user.lastname}`);
    console.log(`   Type: ${type || 'conge'} | Raison: ${reason}`);
    console.log(`   Du ${start.toISOString()} au ${end.toISOString()}`);
    console.log(`   🗑️ ${deletedSlots.deletedCount} créneau(x) disponible(s) supprimé(s)`);
    if (conflictingAppointments.length > 0) {
      console.log(`   ⚠️ ${conflictingAppointments.length} RDV confirmé(s) à gérer manuellement`);
    }

    res.status(201).json({ 
      msg: 'Indisponibilité créée avec succès',
      unavailability: newUnavailability,
      deletedAvailableSlots: deletedSlots.deletedCount,
      confirmedAppointments: conflictingAppointments.length,
      warning: conflictingAppointments.length > 0 
        ? 'Des rendez-vous confirmés existent pendant cette période. Pensez à contacter les patients.'
        : null
    });

  } catch (err) {
    console.error('❌ Erreur création indisponibilité:', err.message);
    res.status(500).json({ 
      msg: 'Erreur serveur', 
      error: err.message,
      stack: process.env.NODE_ENV === 'development' ? err.stack : undefined
    });
  }
});

// @route   GET /api/unavailabilities/doctor
// @desc    Récupérer toutes les indisponibilités d'un médecin
// @access  Private (Médecin uniquement)
router.get('/doctor', authMiddleware, async (req, res) => {
  const doctorId = req.user.id;

  try {
    await checkDoctorPermission(doctorId);

    // ✅ Ajouter option pour filtrer futures/passées
    const { filter } = req.query; // ?filter=future ou ?filter=past ou sans filtre
    
    let query = { doctor: doctorId };
    
    if (filter === 'future') {
      query.endDate = { $gte: new Date() };
    } else if (filter === 'past') {
      query.endDate = { $lt: new Date() };
    }

    const unavailabilities = await Unavailability.find(query)
      .sort({ startDate: 1 });

    res.json(unavailabilities);

  } catch (err) {
    console.error('❌ Erreur récupération indisponibilités:', err.message);
    res.status(500).json({ 
      msg: 'Erreur serveur',
      error: err.message 
    });
  }
});

// @route   GET /api/unavailabilities/check/:doctorId
// @desc    Vérifier les indisponibilités d'un médecin (pour les patients)
// @access  Private (Patient uniquement)
router.get('/check/:doctorId', authMiddleware, async (req, res) => {
  const { doctorId } = req.params;
  const { startDate, endDate } = req.query;

  try {
    const user = await User.findById(req.user.id);
    if (user.userType !== 'patient') {
      return res.status(403).json({ msg: 'Accès réservé aux patients' });
    }

    // Vérifier que le doctorId est valide
    const doctor = await User.findById(doctorId);
    if (!doctor || doctor.userType !== 'medecin') {
      return res.status(404).json({ msg: 'Médecin non trouvé' });
    }

    // Si pas de dates spécifiées, retourner toutes les indisponibilités futures
    const query = { 
      doctor: doctorId,
      endDate: { $gte: new Date() }
    };

    // Si des dates sont spécifiées, filtrer
    if (startDate && endDate) {
      query.startDate = { $lte: new Date(endDate) };
      query.endDate = { $gte: new Date(startDate) };
    }

    const unavailabilities = await Unavailability.find(query)
      .select('startDate endDate type') // ✅ Ne pas exposer la raison détaillée aux patients
      .sort({ startDate: 1 });

    res.json(unavailabilities);

  } catch (err) {
    console.error('❌ Erreur vérification indisponibilités:', err.message);
    res.status(500).json({ 
      msg: 'Erreur serveur',
      error: err.message 
    });
  }
});

// @route   DELETE /api/unavailabilities/:id
// @desc    Supprimer une indisponibilité
// @access  Private (Médecin uniquement)
router.delete('/:id', authMiddleware, async (req, res) => {
  const { id } = req.params;
  const doctorId = req.user.id;

  try {
    const user = await checkDoctorPermission(doctorId);

    const unavailability = await Unavailability.findById(id);

    if (!unavailability) {
      return res.status(404).json({ msg: 'Indisponibilité non trouvée' });
    }

    // Vérifier que le médecin est bien le propriétaire
    if (unavailability.doctor.toString() !== doctorId) {
      return res.status(403).json({ 
        msg: 'Non autorisé à supprimer cette indisponibilité' 
      });
    }

    // ✅ Log avant suppression
    console.log(`🗑️ Suppression indisponibilité par Dr. ${user.firstname} ${user.lastname}`);
    console.log(`   Raison: ${unavailability.reason}`);
    console.log(`   Du ${unavailability.startDate.toISOString()} au ${unavailability.endDate.toISOString()}`);

    await unavailability.deleteOne();

    res.json({ 
      msg: 'Indisponibilité supprimée avec succès',
      unavailability: {
        id: unavailability._id,
        reason: unavailability.reason,
        startDate: unavailability.startDate,
        endDate: unavailability.endDate
      }
    });

  } catch (err) {
    console.error('❌ Erreur suppression indisponibilité:', err.message);
    res.status(500).json({ 
      msg: 'Erreur serveur',
      error: err.message 
    });
  }
});

// @route   PUT /api/unavailabilities/:id
// @desc    Modifier une indisponibilité
// @access  Private (Médecin uniquement)
router.put('/:id', authMiddleware, async (req, res) => {
  const { id } = req.params;
  const { startDate, endDate, reason, type } = req.body;
  const doctorId = req.user.id;

  try {
    const user = await checkDoctorPermission(doctorId);

    const unavailability = await Unavailability.findById(id);

    if (!unavailability) {
      return res.status(404).json({ msg: 'Indisponibilité non trouvée' });
    }

    if (unavailability.doctor.toString() !== doctorId) {
      return res.status(403).json({ 
        msg: 'Non autorisé à modifier cette indisponibilité' 
      });
    }

    // ✅ Validation des dates si fournies
    if (startDate && endDate) {
      const validation = validateDates(startDate, endDate);
      if (!validation.valid) {
        return res.status(400).json({ msg: validation.error });
      }
      
      const { start, end } = validation;

      // Vérifier les chevauchements (excluant l'indisponibilité actuelle)
      const overlappingUnavailability = await Unavailability.findOne({
        doctor: doctorId,
        _id: { $ne: id },
        $or: [
          { startDate: { $lte: end }, endDate: { $gte: start } }
        ]
      });

      if (overlappingUnavailability) {
        return res.status(400).json({ 
          msg: 'Cette période chevauche une autre indisponibilité' 
        });
      }

      unavailability.startDate = start;
      unavailability.endDate = end;
    }

    if (reason) unavailability.reason = reason;
    if (type) unavailability.type = type;

    await unavailability.save();

    console.log(`✏️ Modification indisponibilité par Dr. ${user.firstname} ${user.lastname}`);

    res.json({ 
      msg: 'Indisponibilité mise à jour avec succès',
      unavailability 
    });

  } catch (err) {
    console.error('❌ Erreur modification indisponibilité:', err.message);
    res.status(500).json({ 
      msg: 'Erreur serveur',
      error: err.message 
    });
  }
});

// @route   GET /api/unavailabilities/availability/:doctorId
// @desc    Vérifier la disponibilité d'un médecin à une date donnée
// @access  Private (Patient uniquement)
router.get('/availability/:doctorId', authMiddleware, async (req, res) => {
  const { doctorId } = req.params;
  const { dateTime } = req.query;

  try {
    const user = await User.findById(req.user.id);
    if (user.userType !== 'patient') {
      return res.status(403).json({ msg: 'Accès réservé aux patients' });
    }

    const doctor = await User.findById(doctorId);
    if (!doctor || doctor.userType !== 'medecin') {
      return res.status(404).json({ msg: 'Médecin non trouvé' });
    }

    if (!dateTime) {
      return res.status(400).json({ msg: 'La date est requise' });
    }

    const isAvailable = await Unavailability.isAvailable(doctorId, dateTime);

    res.json({ 
      available: isAvailable,
      doctorName: `${doctor.firstname} ${doctor.lastname}`,
      checkedAt: new Date().toISOString()
    });

  } catch (err) {
    console.error('❌ Erreur vérification disponibilité:', err.message);
    res.status(500).json({ 
      msg: 'Erreur serveur',
      error: err.message 
    });
  }
});

module.exports = router;