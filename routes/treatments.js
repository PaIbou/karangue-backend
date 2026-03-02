// routes/treatments.js - NOUVELLES ROUTES POUR SUIVI MÉDICAL
const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { authMiddleware } = require('../middleware/authMiddleware');
const Patient = require('../models/Patient');
const User = require('../models/User');

// ==================== HELPER FUNCTIONS ====================

/**
 * Calculer l'âge à partir de la date de naissance
 */
function calculateAge(birthDate) {
  if (!birthDate) return null;
  const today = new Date();
  const birth = new Date(birthDate);
  let age = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
    age--;
  }
  return age;
}

/**
 * Calculer le statut d'un traitement
 */
function calculateTreatmentStatus(treatment) {
  const now = new Date();
  const startDate = new Date(treatment.startDate);
  const endDate = treatment.endDate ? new Date(treatment.endDate) : null;
  
  // Inactif si explicitement marqué comme inactif
  if (treatment.active === false) {
    return 'inactive';
  }
  
  // Pas encore commencé
  if (startDate > now) {
    return 'scheduled';
  }
  
  // Actif
  if (!endDate || endDate > now) {
    // Vérifier si expire bientôt (dans les 7 jours)
    if (endDate) {
      const daysUntilExpiry = Math.ceil((endDate - now) / (1000 * 60 * 60 * 24));
      if (daysUntilExpiry <= 7 && daysUntilExpiry > 0) {
        return 'expiring_soon';
      }
    }
    return 'active';
  }
  
  // Expiré
  return 'expired';
}

/**
 * Calculer la progression d'un traitement (%)
 */
function calculateProgress(treatment) {
  const now = new Date();
  const startDate = new Date(treatment.startDate);
  const endDate = treatment.endDate ? new Date(treatment.endDate) : null;
  
  if (!endDate) return 0;
  
  const totalDuration = endDate - startDate;
  const elapsed = now - startDate;
  
  if (elapsed < 0) return 0; // Pas encore commencé
  if (elapsed > totalDuration) return 100; // Terminé
  
  return Math.round((elapsed / totalDuration) * 100);
}

// ==================== ROUTES ====================

/**
 * @route   GET /api/treatments/doctor/:doctorId
 * @desc    Récupérer tous les traitements d'un médecin
 * @access  Private (Médecin)
 */
router.get('/doctor/:doctorId', authMiddleware, async (req, res) => {
  try {
    const { doctorId } = req.params;
    const { status, patientId, search } = req.query;
    
    // Vérifier que c'est bien le médecin connecté
    if (req.user.id !== doctorId) {
      return res.status(403).json({ 
        success: false, 
        message: 'Accès non autorisé' 
      });
    }
    
    // Construire le filtre
    const filter = { 'currentTreatments.prescribedBy': doctorId };
    
    if (patientId) {
      filter._id = patientId;
    }
    
    // Récupérer les patients avec leurs traitements
    const patients = await Patient.find(filter)
      .populate('user', 'firstname lastname dateOfBirth email phone')
      .lean();
    
    // Flatten les traitements et enrichir avec infos patient
    let treatments = [];
    
    patients.forEach(patient => {
      if (!patient.currentTreatments) return;
      
      patient.currentTreatments.forEach(treatment => {
        // Filtrer par médecin
        if (treatment.prescribedBy?.toString() !== doctorId) return;
        
        const enrichedTreatment = {
          ...treatment,
          _id: treatment._id.toString(),
          patientId: patient._id.toString(),
          patientInfo: {
            id: patient.user._id.toString(),
            firstname: patient.user.firstname,
            lastname: patient.user.lastname,
            age: calculateAge(patient.user.dateOfBirth),
            dateOfBirth: patient.user.dateOfBirth,
            email: patient.user.email,
            phone: patient.user.phone
          },
          // Calculer statut et progression
          calculatedStatus: calculateTreatmentStatus(treatment),
          progress: calculateProgress(treatment)
        };
        
        // Filtrer par recherche
        if (search) {
          const searchLower = search.toLowerCase();
          const matchName = enrichedTreatment.medicationName?.toLowerCase().includes(searchLower);
          const matchGeneric = enrichedTreatment.genericName?.toLowerCase().includes(searchLower);
          const matchPatient = 
            enrichedTreatment.patientInfo.firstname?.toLowerCase().includes(searchLower) ||
            enrichedTreatment.patientInfo.lastname?.toLowerCase().includes(searchLower);
          
          if (!matchName && !matchGeneric && !matchPatient) return;
        }
        
        // Filtrer par statut
        if (status && status !== 'all') {
          if (enrichedTreatment.calculatedStatus !== status) return;
        }
        
        treatments.push(enrichedTreatment);
      });
    });
    
    // Trier par date de début (plus récent d'abord)
    treatments.sort((a, b) => new Date(b.startDate) - new Date(a.startDate));
    
    // Calculer les statistiques
    const stats = {
      total: treatments.length,
      active: treatments.filter(t => t.calculatedStatus === 'active').length,
      expiring_soon: treatments.filter(t => t.calculatedStatus === 'expiring_soon').length,
      expired: treatments.filter(t => t.calculatedStatus === 'expired').length,
      inactive: treatments.filter(t => t.calculatedStatus === 'inactive').length,
      scheduled: treatments.filter(t => t.calculatedStatus === 'scheduled').length
    };
    
    res.json({
      success: true,
      treatments,
      stats
    });
    
  } catch (error) {
    console.error('❌ Erreur récupération traitements:', error);
    res.status(500).json({ 
      success: false, 
      message: 'Erreur serveur',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

/**
 * @route   PATCH /api/treatments/:patientId/:treatmentId/notes
 * @desc    Ajouter une note de suivi à un traitement
 * @access  Private (Médecin)
 */
router.patch('/:patientId/:treatmentId/notes', authMiddleware, async (req, res) => {
  try {
    const { patientId, treatmentId } = req.params;
    const { note } = req.body;
    
    if (!note || !note.trim()) {
      return res.status(400).json({ 
        success: false, 
        message: 'La note ne peut pas être vide' 
      });
    }
    
    const patient = await Patient.findById(patientId);
    
    if (!patient) {
      return res.status(404).json({ 
        success: false, 
        message: 'Patient non trouvé' 
      });
    }
    
    const treatment = patient.currentTreatments.id(treatmentId);
    
    if (!treatment) {
      return res.status(404).json({ 
        success: false, 
        message: 'Traitement non trouvé' 
      });
    }
    
    // Vérifier que c'est le médecin prescripteur
    if (treatment.prescribedBy?.toString() !== req.user.id) {
      return res.status(403).json({ 
        success: false, 
        message: 'Vous ne pouvez modifier que vos propres prescriptions' 
      });
    }
    
    // Initialiser medicalNotes si nécessaire
    if (!treatment.medicalNotes) {
      treatment.medicalNotes = [];
    }
    
    // Ajouter la note
    treatment.medicalNotes.push({
      date: new Date(),
      note: note.trim(),
      addedBy: req.user.id
    });
    
    patient.markModified('currentTreatments');
    await patient.save();
    
    res.json({
      success: true,
      message: 'Note ajoutée avec succès',
      treatment: treatment.toObject()
    });
    
  } catch (error) {
    console.error('❌ Erreur ajout note:', error);
    res.status(500).json({ 
      success: false, 
      message: 'Erreur serveur',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

/**
 * @route   PATCH /api/treatments/:patientId/:treatmentId/status
 * @desc    Modifier le statut d'un traitement (arrêt prématuré)
 * @access  Private (Médecin)
 */
router.patch('/:patientId/:treatmentId/status', authMiddleware, async (req, res) => {
  try {
    const { patientId, treatmentId } = req.params;
    const { status, reason } = req.body;
    
    if (!status) {
      return res.status(400).json({ 
        success: false, 
        message: 'Le statut est requis' 
      });
    }
    
    const patient = await Patient.findById(patientId);
    
    if (!patient) {
      return res.status(404).json({ 
        success: false, 
        message: 'Patient non trouvé' 
      });
    }
    
    const treatment = patient.currentTreatments.id(treatmentId);
    
    if (!treatment) {
      return res.status(404).json({ 
        success: false, 
        message: 'Traitement non trouvé' 
      });
    }
    
    // Vérifier que c'est le médecin prescripteur
    if (treatment.prescribedBy?.toString() !== req.user.id) {
      return res.status(403).json({ 
        success: false, 
        message: 'Vous ne pouvez modifier que vos propres prescriptions' 
      });
    }
    
    // Modifier le statut
    if (status === 'stopped') {
      treatment.active = false;
      treatment.endDate = new Date();
      treatment.statusReason = reason || 'Arrêt prématuré par le médecin';
      
      // Ajouter une note automatique
      if (!treatment.medicalNotes) {
        treatment.medicalNotes = [];
      }
      treatment.medicalNotes.push({
        date: new Date(),
        note: `Traitement arrêté : ${reason || 'Arrêt prématuré'}`,
        addedBy: req.user.id
      });
    }
    
    patient.markModified('currentTreatments');
    await patient.save();
    
    res.json({
      success: true,
      message: 'Statut modifié avec succès',
      treatment: treatment.toObject()
    });
    
  } catch (error) {
    console.error('❌ Erreur modification statut:', error);
    res.status(500).json({ 
      success: false, 
      message: 'Erreur serveur',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

/**
 * @route   PATCH /api/treatments/:patientId/:treatmentId/extend
 * @desc    Prolonger un traitement
 * @access  Private (Médecin)
 */
router.patch('/:patientId/:treatmentId/extend', authMiddleware, async (req, res) => {
  try {
    const { patientId, treatmentId } = req.params;
    const { newEndDate, reason } = req.body;
    
    if (!newEndDate) {
      return res.status(400).json({ 
        success: false, 
        message: 'La nouvelle date de fin est requise' 
      });
    }
    
    const patient = await Patient.findById(patientId);
    
    if (!patient) {
      return res.status(404).json({ 
        success: false, 
        message: 'Patient non trouvé' 
      });
    }
    
    const treatment = patient.currentTreatments.id(treatmentId);
    
    if (!treatment) {
      return res.status(404).json({ 
        success: false, 
        message: 'Traitement non trouvé' 
      });
    }
    
    // Vérifier que c'est le médecin prescripteur
    if (treatment.prescribedBy?.toString() !== req.user.id) {
      return res.status(403).json({ 
        success: false, 
        message: 'Vous ne pouvez modifier que vos propres prescriptions' 
      });
    }
    
    // Valider que la nouvelle date est après l'ancienne
    const newDate = new Date(newEndDate);
    const currentEndDate = treatment.endDate ? new Date(treatment.endDate) : new Date();
    
    if (newDate <= currentEndDate) {
      return res.status(400).json({ 
        success: false, 
        message: 'La nouvelle date doit être postérieure à la date actuelle' 
      });
    }
    
    // Initialiser extensions si nécessaire
    if (!treatment.extensions) {
      treatment.extensions = [];
    }
    
    // Ajouter l'extension
    treatment.extensions.push({
      date: new Date(),
      previousEndDate: treatment.endDate,
      newEndDate: newDate,
      reason: reason || 'Prolongation du traitement',
      extendedBy: req.user.id
    });
    
    // Mettre à jour la date de fin
    treatment.endDate = newDate;
    treatment.active = true; // Réactiver si nécessaire
    
    // Ajouter une note automatique
    if (!treatment.medicalNotes) {
      treatment.medicalNotes = [];
    }
    treatment.medicalNotes.push({
      date: new Date(),
      note: `Traitement prolongé jusqu'au ${newDate.toLocaleDateString('fr-FR')} : ${reason || 'Prolongation'}`,
      addedBy: req.user.id
    });
    
    patient.markModified('currentTreatments');
    await patient.save();
    
    res.json({
      success: true,
      message: 'Traitement prolongé avec succès',
      treatment: treatment.toObject()
    });
    
  } catch (error) {
    console.error('❌ Erreur prolongation traitement:', error);
    res.status(500).json({ 
      success: false, 
      message: 'Erreur serveur',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

/**
 * @route   GET /api/treatments/:patientId/:treatmentId
 * @desc    Récupérer les détails d'un traitement spécifique
 * @access  Private (Médecin)
 */
router.get('/:patientId/:treatmentId', authMiddleware, async (req, res) => {
  try {
    const { patientId, treatmentId } = req.params;
    
    const patient = await Patient.findById(patientId)
      .populate('user', 'firstname lastname dateOfBirth email phone');
    
    if (!patient) {
      return res.status(404).json({ 
        success: false, 
        message: 'Patient non trouvé' 
      });
    }
    
    const treatment = patient.currentTreatments.id(treatmentId);
    
    if (!treatment) {
      return res.status(404).json({ 
        success: false, 
        message: 'Traitement non trouvé' 
      });
    }
    
    // Enrichir avec infos patient et calculs
    const enrichedTreatment = {
      ...treatment.toObject(),
      patientInfo: {
        id: patient.user._id,
        firstname: patient.user.firstname,
        lastname: patient.user.lastname,
        age: calculateAge(patient.user.dateOfBirth),
        dateOfBirth: patient.user.dateOfBirth,
        email: patient.user.email,
        phone: patient.user.phone
      },
      calculatedStatus: calculateTreatmentStatus(treatment),
      progress: calculateProgress(treatment)
    };
    
    res.json({
      success: true,
      treatment: enrichedTreatment
    });
    
  } catch (error) {
    console.error('❌ Erreur récupération traitement:', error);
    res.status(500).json({ 
      success: false, 
      message: 'Erreur serveur',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

module.exports = router;