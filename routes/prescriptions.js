// routes/prescriptions.js - VERSION COMPLÈTE AVEC PRESCRIPTION ID
const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { authMiddleware } = require('../middleware/authMiddleware');
const Prescription = require('../models/Prescription');
const Patient = require('../models/Patient'); // CORRECTION : Modèle Patient
const User = require('../models/User');

const isValidObjectId = (id) => {
  return mongoose.Types.ObjectId.isValid(id) && (String)(new mongoose.Types.ObjectId(id)) === id;
};

// ✅ FONCTION HELPER OPTIMISÉE : Détection des doublons avec prescriptionId
async function detectDuplicateTreatments(patientId, medications) {
  if (!medications || medications.length === 0) return [];
  
  const medNames = medications.map(m => m.name);
  
  // Chercher dans les currentTreatments du patient
  const patient = await Patient.findById(patientId);
  
  if (!patient) return [];
  
  // Filtrer les traitements actifs qui correspondent aux médicaments
  const existingTreatments = (patient.currentTreatments || []).filter(treatment => 
    medNames.includes(treatment.medicationName) && 
    treatment.active === true
  );

  if (existingTreatments.length === 0) return [];

  // Regroupement par médicament
  const duplicates = [];
  
  // On crée un Map pour regrouper rapidement
  const treatmentsByMedication = {};
  existingTreatments.forEach(treatment => {
    if (!treatmentsByMedication[treatment.medicationName]) {
      treatmentsByMedication[treatment.medicationName] = [];
    }
    treatmentsByMedication[treatment.medicationName].push(treatment);
  });

  // On construit le tableau de réponse
  medications.forEach(med => {
    if (treatmentsByMedication[med.name]) {
      duplicates.push({
        medication: med.name,
        existingTreatments: treatmentsByMedication[med.name].map(t => ({
          id: t._id,
          dosage: t.dosage,
          frequency: t.frequency,
          startDate: t.startDate,
          prescriptionId: t.prescriptionId // AJOUTÉ
        }))
      });
    }
  });
  
  return duplicates;
}

// ✅ FONCTION HELPER : Clôture automatique des anciens treatments
async function closeOldTreatments(patientId, duplicates, reason) {
  const closedTreatments = [];
  
  const patient = await Patient.findById(patientId);
  
  if (!patient) return closedTreatments;
  
  for (const duplicate of duplicates) {
    for (const existingTreatment of duplicate.existingTreatments) {
      // Trouver l'index du traitement dans le tableau currentTreatments
      const treatmentIndex = patient.currentTreatments.findIndex(
        t => t._id.toString() === existingTreatment.id.toString()
      );
      
      if (treatmentIndex !== -1) {
        // Mettre à jour le traitement
        patient.currentTreatments[treatmentIndex].active = false;
        patient.currentTreatments[treatmentIndex].endDate = new Date();
        patient.currentTreatments[treatmentIndex].statusReason = reason || 'Nouvelle prescription émise';
        
        patient.markModified('currentTreatments');
        
        closedTreatments.push({
          medication: duplicate.medication,
          treatmentId: existingTreatment.id,
          prescriptionId: existingTreatment.prescriptionId // AJOUTÉ
        });
      }
    }
  }
  
  if (closedTreatments.length > 0) {
    await patient.save();
  }
  
  return closedTreatments;
}

// ✅ FONCTION HELPER pour calculer la date de fin à partir de la durée
// Formats supportés: "5 jours", "2 semaines", "3 mois", "1 an", etc.
function calculateEndDate(duration) {
  if (!duration) return null;
  
  // Expression régulière pour capturer les formats avec ou sans "s" pluriel
  const match = duration.match(/(\d+)\s*(jour|semaine|mois|an|année|jours|semaines|années|ans)/i);
  if (!match) {
    console.warn(`⚠️ Format de durée non reconnu: "${duration}"`);
    return null;
  }
  
  const value = parseInt(match[1]);
  const unit = match[2].toLowerCase();
  
  const endDate = new Date();
  
  switch(unit) {
    case 'jour':
    case 'jours':
      endDate.setDate(endDate.getDate() + value);
      break;
    case 'semaine':
    case 'semaines':
      endDate.setDate(endDate.getDate() + (value * 7));
      break;
    case 'mois':
      endDate.setMonth(endDate.getMonth() + value);
      break;
    case 'an':
    case 'ans':
    case 'année':
    case 'années':
      endDate.setFullYear(endDate.getFullYear() + value);
      break;
    default:
      console.warn(`⚠️ Unité de temps non supportée: "${unit}"`);
      return null;
  }
  
  console.log(`📅 Date de fin calculée: ${endDate.toLocaleDateString('fr-FR')} (durée: ${duration})`);
  return endDate;
}

// @route   POST /api/prescriptions/create
// @desc    Créer une ordonnance avec gestion des doublons
// @access  Private (Médecin)
router.post('/create', authMiddleware, async (req, res) => {
  
  try {
    console.log('=== DÉBUT CRÉATION ORDONNANCE + TRAITEMENTS ===');
    console.log('📥 Données reçues:', req.body);
    
    const user = await User.findById(req.user.id);
    if (!user || user.userType !== 'medecin') {
      return res.status(403).json({ 
        success: false,
        message: 'Accès réservé aux médecins' 
      });
    }

    const { 
      patientId, 
      medications, 
      instructions, 
      diagnosis,
      autoCloseDuplicates = true
    } = req.body;

    // Validations
    if (!patientId || !isValidObjectId(patientId)) {
      return res.status(400).json({ 
        success: false,
        message: 'ID patient invalide' 
      });
    }

    const patientUser = await User.findById(patientId);
    if (!patientUser || patientUser.userType !== 'patient') {
      return res.status(404).json({ 
        success: false,
        message: 'Patient non trouvé' 
      });
    }

    // ✅ Récupérer ou créer automatiquement le dossier Patient
    // Un User peut exister sans dossier Patient si l'inscription ne le crée pas
    let patientRecord = await Patient.findOne({ user: patientId });
    if (!patientRecord) {
      console.log(`⚠️  Dossier Patient inexistant pour ${patientId} — création automatique`);
      patientRecord = new Patient({
        user:             patientId,
        firstname:        patientUser.firstname,
        lastname:         patientUser.lastname,
        email:            patientUser.email,
        currentTreatments: [],
        isActive:         true,
      });
      await patientRecord.save();
      console.log(`✅ Dossier Patient créé automatiquement : ${patientRecord._id}`);
    }

    if (!medications || !Array.isArray(medications) || medications.length === 0) {
      return res.status(400).json({ 
        success: false,
        message: 'Au moins un médicament est requis' 
      });
    }

    // ✅ DÉTECTION DES DOUBLONS (optimisée)
    const duplicates = await detectDuplicateTreatments(patientRecord._id, medications);
    
    let closedTreatments = [];
    
    if (duplicates.length > 0) {
      if (autoCloseDuplicates) {
        // Clôture automatique
        closedTreatments = await closeOldTreatments(
          patientRecord._id,
          duplicates, 
          'Remplacé par nouvelle prescription'
        );
        console.log(`✅ ${closedTreatments.length} ancien(s) traitement(s) clôturé(s)`);
      } else {
        // Mode alerte : informer le médecin sans clôturer
        return res.status(409).json({
          success: false,
          message: 'Traitements actifs détectés',
          data: {
            duplicates,
            suggestion: 'Utilisez autoCloseDuplicates=true pour clôturer automatiquement'
          }
        });
      }
    }

    // Création de la PRESCRIPTION
    const prescriptionCount = await Prescription.countDocuments();
    const prescriptionNumber = `RX-${Date.now()}-${prescriptionCount + 1}`;

    const prescription = new Prescription({
      prescriptionNumber,
      doctor: req.user.id,
      patient: patientId,
      medications,
      instructions: instructions || '',
      diagnosis: diagnosis || '',
      status: 'draft'
    });

    await prescription.save();
    console.log('✅ Prescription créée:', prescription._id);
    console.log('📝 Détails prescription:', {
      id: prescription._id,
      patient: patientId,
      doctor: req.user.id,
      medicationsCount: medications.length
    });

    // Création des TREATMENTS - AVEC PRESCRIPTION ID ET DATE DE FIN
    const treatmentsCreated = [];
    
    for (const medication of medications) {
      // ✅ CALCULER LA DATE DE FIN À PARTIR DE LA DURÉE
      const endDate = calculateEndDate(medication.duration);
      
      const treatmentData = {
        medicationName: medication.name,
        dosage: medication.dosage,
        frequency: medication.frequency,
        instructions: medication.instructions || '',
        startDate: new Date(),
        endDate: endDate, // ✅ AJOUT DE LA DATE DE FIN
        reason: diagnosis || '',
        prescribedBy: req.user.id,
        prescriptionId: prescription._id, // CRITIQUE : Lien vers l'ordonnance
        active: true
      };

      // Utiliser la méthode addTreatment du modèle Patient
      const newTreatment = await patientRecord.addTreatment(treatmentData, req.user.id);
      treatmentsCreated.push(newTreatment);
      console.log(`✅ Traitement créé: ${medication.name} (prescription: ${prescription._id}, fin: ${endDate ? endDate.toLocaleDateString('fr-FR') : 'indéterminée'})`);
    }

    await patientRecord.save();
    console.log(`✅ ${treatmentsCreated.length} nouveau(x) traitement(s) ajouté(s) au patient`);
    
    console.log('📊 Résumé création:', {
      prescriptionId: prescription._id,
      treatmentsCreated: treatmentsCreated.length,
      treatmentsWithPrescriptionId: treatmentsCreated.filter(t => t.prescriptionId).length
    });

    
    // Récupération des données complètes
    await prescription.populate('patient', 'firstname lastname dateOfBirth bloodType weight');
    await prescription.populate('doctor', 'firstname lastname speciality');

    res.status(201).json({
      success: true,
      message: 'Ordonnance créée avec succès',
      data: {
        prescription,
        treatmentsCreated: treatmentsCreated.length,
        duplicatesHandled: closedTreatments.length > 0 ? {
          count: closedTreatments.length,
          details: closedTreatments
        } : null,
        details: {
          prescriptionId: prescription._id,
          treatmentIds: treatmentsCreated.map(t => t._id),
          patientId: patientRecord._id
        }
      }
    });

  } catch (error) {
    console.error('❌ ERREUR CRÉATION:', error);
    
    if (error.code === 11000) {
      return res.status(400).json({ 
        success: false,
        message: 'Erreur de numéro d\'ordonnance. Veuillez réessayer.'
      });
    }
    
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur lors de la création',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  } finally {
  }
});

// ✅ ROUTE : Vérifier les doublons AVANT création
// @route   POST /api/prescriptions/check-duplicates
// @desc    Vérifier s'il existe des traitements actifs pour les médicaments
// @access  Private (Médecin)
router.post('/check-duplicates', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user || user.userType !== 'medecin') {
      return res.status(403).json({ 
        success: false,
        message: 'Accès réservé aux médecins' 
      });
    }

    const { patientId, medications } = req.body;

    if (!patientId || !isValidObjectId(patientId)) {
      return res.status(400).json({ 
        success: false,
        message: 'ID patient invalide' 
      });
    }

    if (!medications || !Array.isArray(medications)) {
      return res.status(400).json({ 
        success: false,
        message: 'Liste de médicaments invalide' 
      });
    }

    // Chercher le dossier patient
    const patientRecord = await Patient.findOne({ user: patientId });
    if (!patientRecord) {
      // ✅ FIX : si le profil Patient n'existe pas encore (nouveau patient sans dossier),
      // on répond "aucun doublon" au lieu d'une 404 — la création créera le dossier
      return res.json({
        success: true,
        message: 'Aucun doublon détecté (nouveau patient sans dossier)',
        data: {
          hasDuplicates: false,
          duplicates: [],
          count: 0
        }
      });
    }

    // Utilisation de la fonction optimisée
    const duplicates = await detectDuplicateTreatments(patientRecord._id, medications, null);

    res.json({
      success: true,
      message: duplicates.length > 0 ? 'Doublons détectés' : 'Aucun doublon détecté',
      data: {
        hasDuplicates: duplicates.length > 0,
        duplicates,
        count: duplicates.length
      }
    });

  } catch (error) {
    console.error('❌ Erreur vérification doublons:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// @route   POST /api/prescriptions/:id/issue
// @desc    Signer et émettre une ordonnance
// @access  Private (Médecin)
router.post('/:id/issue', authMiddleware, async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ 
        success: false,
        message: 'ID d\'ordonnance invalide' 
      });
    }

    const user = await User.findById(req.user.id);
    if (!user || user.userType !== 'medecin') {
      return res.status(403).json({ 
        success: false,
        message: 'Accès réservé aux médecins' 
      });
    }

    const prescription = await Prescription.findById(req.params.id);
    if (!prescription) {
      return res.status(404).json({ 
        success: false,
        message: 'Ordonnance non trouvée' 
      });
    }

    if (prescription.doctor.toString() !== req.user.id) {
      return res.status(403).json({ 
        success: false,
        message: 'Non autorisé' 
      });
    }

    const licenseNumber = `MED-${Math.random().toString(36).substr(2, 6)}`;

    prescription.status = 'issued';
    prescription.issuedAt = new Date();
    prescription.digitalSignature = {
      doctorName: `${user.firstname} ${user.lastname}`,
      licenseNumber: licenseNumber,
      signedAt: new Date()
    };

    await prescription.save();

    await prescription.populate('patient', 'firstname lastname dateOfBirth bloodType weight');
    await prescription.populate('doctor', 'firstname lastname speciality');

    res.json({
      success: true,
      message: 'Ordonnance signée et émise avec succès',
      data: {
        prescription
      }
    });

  } catch (error) {
    console.error('❌ Erreur signature:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// @route   GET /api/prescriptions/doctor
// @desc    Récupérer les ordonnances du médecin
// @access  Private
router.get('/doctor', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user || user.userType !== 'medecin') {
      return res.status(403).json({ 
        success: false,
        message: 'Accès réservé aux médecins' 
      });
    }

    const prescriptions = await Prescription.find({ doctor: req.user.id })
      .populate('patient', 'firstname lastname dateOfBirth bloodType weight phone')
      .populate('doctor', 'firstname lastname speciality')
      .sort({ createdAt: -1 });

    res.json({
      success: true,
      message: 'Ordonnances récupérées avec succès',
      data: prescriptions
    });

  } catch (error) {
    console.error('❌ Erreur récupération:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// @route   GET /api/prescriptions/patient
// @desc    Récupérer les ordonnances du patient
// @access  Private
router.get('/patient', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user || user.userType !== 'patient') {
      return res.status(403).json({ 
        success: false,
        message: 'Accès réservé aux patients' 
      });
    }

    // ✅ Les brouillons (draft) ne sont pas visibles par le patient
    // Une ordonnance n'est accessible qu'une fois signée et émise par le médecin
    const prescriptions = await Prescription.find({
      patient: req.user.id,
      status: { $ne: 'draft' }
    })
      .populate('doctor', 'firstname lastname speciality')
      .populate('patient', 'firstname lastname dateOfBirth bloodType weight')
      .sort({ createdAt: -1 });

    res.json({
      success: true,
      message: 'Ordonnances récupérées avec succès',
      data: prescriptions
    });

  } catch (error) {
    console.error('❌ Erreur récupération patient:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// @route   GET /api/prescriptions/patient/:patientId/history
// @desc    Récupérer l'historique des ordonnances d'un patient (vue médecin)
// @access  Private (Médecin)
router.get('/patient/:patientId/history', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user || user.userType !== 'medecin') {
      return res.status(403).json({ 
        success: false,
        message: 'Accès réservé aux médecins' 
      });
    }

    if (!isValidObjectId(req.params.patientId)) {
      return res.status(400).json({ 
        success: false,
        message: 'ID patient invalide' 
      });
    }

    const prescriptions = await Prescription.find({ 
      patient: req.params.patientId 
    })
      .populate('doctor', 'firstname lastname speciality')
      .populate('patient', 'firstname lastname dateOfBirth bloodType weight')
      .sort({ createdAt: -1 });

    res.json({
      success: true,
      message: 'Historique récupéré avec succès',
      data: prescriptions
    });

  } catch (error) {
    console.error('❌ Erreur historique patient:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// @route   GET /api/prescriptions/:id
// @desc    Récupérer une ordonnance spécifique
// @access  Private
router.get('/:id', authMiddleware, async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ 
        success: false,
        message: 'ID invalide' 
      });
    }

    const prescription = await Prescription.findById(req.params.id)
      .populate('patient', 'firstname lastname dateOfBirth bloodType weight phone address')
      .populate('doctor', 'firstname lastname speciality');

    if (!prescription) {
      return res.status(404).json({ 
        success: false,
        message: 'Ordonnance non trouvée' 
      });
    }

    const user = await User.findById(req.user.id);
    if (user.userType === 'patient' && prescription.patient._id.toString() !== req.user.id) {
      return res.status(403).json({ 
        success: false,
        message: 'Accès non autorisé' 
      });
    }

    if (user.userType === 'medecin' && prescription.doctor._id.toString() !== req.user.id) {
      return res.status(403).json({ 
        success: false,
        message: 'Accès non autorisé' 
      });
    }

    res.json({
      success: true,
      message: 'Ordonnance récupérée avec succès',
      data: prescription
    });

  } catch (error) {
    console.error('❌ Erreur récupération:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// @route   PUT /api/prescriptions/:id
// @desc    Modifier une ordonnance NON SIGNÉE
// @access  Private
router.put('/:id', authMiddleware, async (req, res) => {
  
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ 
        success: false,
        message: 'ID invalide' 
      });
    }

    const user = await User.findById(req.user.id);
    if (!user || user.userType !== 'medecin') {
      return res.status(403).json({ 
        success: false,
        message: 'Accès réservé aux médecins' 
      });
    }

    const { medications, instructions, diagnosis } = req.body;

    const prescription = await Prescription.findById(req.params.id);
    if (!prescription) {
      return res.status(404).json({ 
        success: false,
        message: 'Ordonnance non trouvée' 
      });
    }

    if (prescription.doctor.toString() !== req.user.id) {
      return res.status(403).json({ 
        success: false,
        message: 'Non autorisé' 
      });
    }

    if (prescription.status === 'issued') {
      return res.status(400).json({ 
        success: false,
        message: 'Impossible de modifier une ordonnance signée' 
      });
    }

    // Mise à jour des traitements existants
    if (medications) {
      // Trouver le patient
      const patientRecord = await Patient.findOne({ user: prescription.patient });
      if (patientRecord) {
        // Supprimer les anciens traitements de cette prescription
        const initialCount = patientRecord.currentTreatments.length;
        patientRecord.currentTreatments = patientRecord.currentTreatments.filter(
          treatment => treatment.prescriptionId?.toString() !== req.params.id.toString()
        );
        
        console.log(`🗑️ Suppression de ${initialCount - patientRecord.currentTreatments.length} traitements pour mise à jour de l'ordonnance ${req.params.id}`);
        
        // Ajouter les nouveaux traitements
        const newTreatments = [];
        for (const medication of medications) {
          const treatmentData = {
            medicationName: medication.name,
            dosage: medication.dosage,
            frequency: medication.frequency,
            instructions: medication.instructions || '',
            startDate: new Date(),
            reason: diagnosis || '',
            prescribedBy: req.user.id,
            prescriptionId: prescription._id,
            active: true
          };
          
          const newTreatment = await patientRecord.addTreatment(treatmentData, req.user.id);
          newTreatments.push(newTreatment);
        }
        
        await patientRecord.save();
        console.log(`✅ ${newTreatments.length} nouveaux traitements ajoutés pour l'ordonnance mise à jour`);
      }
    }

    // Mise à jour de l'ordonnance
    if (medications) prescription.medications = medications;
    if (instructions !== undefined) prescription.instructions = instructions;
    if (diagnosis !== undefined) prescription.diagnosis = diagnosis;

    await prescription.save();

    await prescription.populate('patient', 'firstname lastname dateOfBirth bloodType weight');
    await prescription.populate('doctor', 'firstname lastname speciality');

    res.json({
      success: true,
      message: 'Ordonnance modifiée avec succès',
      data: {
        prescription
      }
    });

  } catch (error) {
    console.error('❌ Erreur modification:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  } finally {
  }
});

// @route   DELETE /api/prescriptions/:id
// @desc    Supprimer une ordonnance NON SIGNÉE
// @access  Private
router.delete('/:id', authMiddleware, async (req, res) => {
  
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ 
        success: false,
        message: 'ID invalide' 
      });
    }

    const user = await User.findById(req.user.id);
    if (!user || user.userType !== 'medecin') {
      return res.status(403).json({ 
        success: false,
        message: 'Accès réservé aux médecins' 
      });
    }

    const prescription = await Prescription.findById(req.params.id);
    if (!prescription) {
      return res.status(404).json({ 
        success: false,
        message: 'Ordonnance non trouvée' 
      });
    }

    if (prescription.doctor.toString() !== req.user.id) {
      return res.status(403).json({ 
        success: false,
        message: 'Non autorisé' 
      });
    }

    if (prescription.status === 'issued') {
      return res.status(400).json({ 
        success: false,
        message: 'Impossible de supprimer une ordonnance signée' 
      });
    }

    // CORRECTION : Trouver le patient et supprimer les traitements associés
    const patientRecord = await Patient.findOne({ user: prescription.patient });
    if (patientRecord) {
      // Maintenant on peut filtrer précisément par prescriptionId
      const initialCount = patientRecord.currentTreatments.length;
      patientRecord.currentTreatments = patientRecord.currentTreatments.filter(
        treatment => treatment.prescriptionId?.toString() !== req.params.id.toString()
      );
      
      console.log(`🗑️ Suppression: ${initialCount - patientRecord.currentTreatments.length} traitements liés à l'ordonnance ${req.params.id}`);
      
      patientRecord.markModified('currentTreatments');
      await patientRecord.save();
    }

    await Prescription.findByIdAndDelete(req.params.id);

    res.json({
      success: true,
      message: 'Ordonnance et traitements associés supprimés avec succès'
    });

  } catch (error) {
    console.error('❌ Erreur suppression:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  } finally {
  }
});

// @route   POST /api/prescriptions/:id/cancel
// @desc    Annuler une ordonnance
// @access  Private
router.post('/:id/cancel', authMiddleware, async (req, res) => {
  
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ 
        success: false,
        message: 'ID invalide' 
      });
    }

    const user = await User.findById(req.user.id);
    if (!user || user.userType !== 'medecin') {
      return res.status(403).json({ 
        success: false,
        message: 'Accès réservé aux médecins' 
      });
    }

    const prescription = await Prescription.findById(req.params.id);
    if (!prescription) {
      return res.status(404).json({ 
        success: false,
        message: 'Ordonnance non trouvée' 
      });
    }

    if (prescription.doctor.toString() !== req.user.id) {
      return res.status(403).json({ 
        success: false,
        message: 'Non autorisé' 
      });
    }

    prescription.status = 'cancelled';
    await prescription.save();

    // CORRECTION : Mettre à jour les traitements dans le document patient
    const patientRecord = await Patient.findOne({ user: prescription.patient });
    if (patientRecord) {
      // Marquer seulement les traitements de cette ordonnance
      patientRecord.currentTreatments = patientRecord.currentTreatments.map(treatment => {
        if (treatment.prescriptionId?.toString() === req.params.id.toString() && treatment.active === true) {
          console.log(`❌ Annulation traitement ${treatment._id} pour ordonnance ${req.params.id}`);
          return {
            ...treatment.toObject(),
            active: false,
            endDate: new Date(),
            statusReason: 'Ordonnance annulée par le médecin'
          };
        }
        return treatment;
      });
      
      patientRecord.markModified('currentTreatments');
      await patientRecord.save();
    }

    res.json({
      success: true,
      message: 'Ordonnance annulée avec succès',
      data: {
        prescription
      }
    });

  } catch (error) {
    console.error('❌ Erreur annulation:', error);
    res.status(500).json({ 
      success: false,
      message: 'Erreur serveur',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  } finally {
  }
});

// @route   GET /api/prescriptions/:id/treatments
// @desc    Récupérer les traitements liés à une ordonnance
// @access  Private
router.get('/:id/treatments', authMiddleware, async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ 
        success: false,
        message: 'ID invalide' 
      });
    }

    const prescription = await Prescription.findById(req.params.id);
    if (!prescription) {
      return res.status(404).json({ 
        success: false,
        message: 'Ordonnance non trouvée' 
      });
    }

    // Vérifier les permissions
    const user = await User.findById(req.user.id);
    if (user.userType === 'patient' && prescription.patient.toString() !== req.user.id) {
      return res.status(403).json({ 
        success: false,
        message: 'Accès non autorisé' 
      });
    }

    if (user.userType === 'medecin' && prescription.doctor.toString() !== req.user.id) {
      return res.status(403).json({ 
        success: false,
        message: 'Accès non autorisé' 
      });
    }

    // Chercher le patient et ses traitements liés à cette prescription
    const patientRecord = await Patient.findOne({ user: prescription.patient });
    if (!patientRecord) {
      return res.status(404).json({ 
        success: false,
        message: 'Dossier patient non trouvé' 
      });
    }

    const treatments = patientRecord.getTreatmentsByPrescription(req.params.id);

    res.json({
      success: true,
      message: 'Traitements récupérés avec succès',
      data: {
        prescriptionId: req.params.id,
        treatments,
        count: treatments.length,
        activeCount: treatments.filter(t => t.active).length
      }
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

module.exports = router;