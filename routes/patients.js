// routes/patients.js - VERSION COMPLÈTE AVEC ROUTES ALLERGIES ET VACCINATIONS
const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/authMiddleware');
const { 
  canAccessPatientProfile,
  hasExistingDoctorPatientRelationship,
  logAccess,
  validateObjectId
} = require('../middleware/roleMiddleware');
const Patient = require('../models/Patient');
const User = require('../models/User');
const mongoose = require('mongoose');

// =====================================================
// UTILITAIRES DE VALIDATION
// =====================================================

const isValidObjectId = (id) => mongoose.Types.ObjectId.isValid(id);

const apiResponse = (success, message, data = null, errorDetails = null) => {
  const response = { 
    success, 
    message,
    timestamp: new Date().toISOString()
  };
  
  if (data !== null) response.data = data;
  if (errorDetails !== null) response.errorDetails = errorDetails;
  
  return response;
};

const validateVitalSignData = (data) => {
  const errors = [];
  
  if (data.bloodPressure) {
    if (data.bloodPressure.systolic && (data.bloodPressure.systolic < 50 || data.bloodPressure.systolic > 250)) {
      errors.push('Tension systolique invalide (50-250 mmHg)');
    }
    if (data.bloodPressure.diastolic && (data.bloodPressure.diastolic < 30 || data.bloodPressure.diastolic > 150)) {
      errors.push('Tension diastolique invalide (30-150 mmHg)');
    }
    if (data.bloodPressure.systolic && data.bloodPressure.diastolic && 
        data.bloodPressure.systolic <= data.bloodPressure.diastolic) {
      errors.push('La tension systolique doit être supérieure à la diastolique');
    }
  }
  
  if (data.heartRate && (data.heartRate < 30 || data.heartRate > 250)) {
    errors.push('Fréquence cardiaque invalide (30-250 bpm)');
  }
  
  if (data.temperature && (data.temperature < 30 || data.temperature > 45)) {
    errors.push('Température invalide (30-45 °C)');
  }
  
  if (data.oxygenSaturation && (data.oxygenSaturation < 70 || data.oxygenSaturation > 100)) {
    errors.push('Saturation O₂ invalide (70-100 %)');
  }
  
  if (data.bloodSugar && (data.bloodSugar < 0.3 || data.bloodSugar > 3.0)) {
    errors.push('Glycémie invalide (0.3-3.0 g/L)');
  }
  
  if (data.respiratoryRate && (data.respiratoryRate < 6 || data.respiratoryRate > 60)) {
    errors.push('Fréquence respiratoire invalide (6-60 /min)');
  }
  
  if (data.weight && (data.weight < 1 || data.weight > 300)) {
    errors.push('Poids invalide (1-300 kg)');
  }
  
  if (data.height && (data.height < 30 || data.height > 250)) {
    errors.push('Taille invalide (30-250 cm)');
  }
  
  if (data.painLevel !== undefined && (data.painLevel < 0 || data.painLevel > 10)) {
    errors.push('Niveau de douleur invalide (0-10)');
  }
  
  if (data.date) {
    const date = new Date(data.date);
    if (isNaN(date.getTime())) {
      errors.push('Date invalide');
    }
  }
  
  return errors;
};

const validateAllergyData = (data) => {
  const errors = [];
  
  // Validation de base
  if (!data.name || data.name.trim().length < 2) {
    errors.push('Le nom de l\'allergie est requis (minimum 2 caractères)');
  }
  
  if (!data.type || !['médicament', 'aliment', 'environnement', 'insecte', 'latex', 'autre'].includes(data.type)) {
    errors.push('Type d\'allergie invalide');
  }
  
  if (data.severity && !['légère', 'modérée', 'sévère', 'anaphylaxie'].includes(data.severity)) {
    errors.push('Sévérité invalide');
  }
  
  // Validation des longueurs
  if (data.name && data.name.length > 100) {
    errors.push('Le nom ne doit pas dépasser 100 caractères');
  }
  
  if (data.symptoms && data.symptoms.length > 500) {
    errors.push('Les symptômes ne doivent pas dépasser 500 caractères');
  }
  
  if (data.notes && data.notes.length > 1000) {
    errors.push('Les notes ne doivent pas dépasser 1000 caractères');
  }
  
  // Validation de la date
  if (data.diagnosedDate) {
    const date = new Date(data.diagnosedDate);
    if (isNaN(date.getTime())) {
      errors.push('Date de diagnostic invalide');
    }
    if (date > new Date()) {
      errors.push('La date de diagnostic ne peut pas être dans le futur');
    }
  }
  
  return errors;
};

// =====================================================
// ============ ROUTES VITAL SIGNS ============
// =====================================================

// @route   GET /api/patients/:id/vital-signs
// @desc    Récupérer tous les signes vitaux d'un patient
// @access  Private
router.get('/:id/vital-signs', authMiddleware, logAccess, canAccessPatientProfile, async (req, res) => {
  try {
    const { 
      page = 1, 
      limit = 100,
      sortBy = 'date', 
      sortOrder = 'desc'
    } = req.query;

    // Recharger le patient avec SEULEMENT les signes vitaux (optimisation)
    const patient = await Patient.findById(req.patient._id)
      .select('vitalSigns');
    
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: 'Patient introuvable'
      });
    }

    let vitalSigns = patient.vitalSigns || [];
    
    // Trier
    vitalSigns.sort((a, b) => {
      const aVal = a[sortBy] ? (a[sortBy] instanceof Date ? a[sortBy].getTime() : a[sortBy]) : 0;
      const bVal = b[sortBy] ? (b[sortBy] instanceof Date ? b[sortBy].getTime() : b[sortBy]) : 0;
      
      return sortOrder === 'desc' ? bVal - aVal : aVal - bVal;
    });

    // Formater
    const formattedVitalSigns = vitalSigns.map(vs => ({
      ...vs.toObject(),
      bloodPressure: vs.bloodPressure || null,
      recordedByName: vs.recordedByName || 'Utilisateur'
    }));

    
    res.json({
      patient: {
        vitalSigns: formattedVitalSigns
      },
      pagination: {
        total: vitalSigns.length,
        page: parseInt(page),
        limit: parseInt(limit),
        totalPages: Math.ceil(vitalSigns.length / parseInt(limit))
      }
    });

  } catch (err) {
    console.error('❌ Erreur GET /patients/:id/vital-signs:', err.message);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des signes vitaux',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

// @route   POST /api/patients/:id/vital-signs
// @desc    Ajouter un relevé de signes vitaux
// @access  Private (Médecin ou Patient lui-même)
router.post(
  '/:id/vital-signs', 
  authMiddleware, 
  logAccess, 
  canAccessPatientProfile, 
  (req, res, next) => {
    console.log(`🔐 Vérification permissions POST - userType: ${req.user.userType}, accessLevel: ${req.accessLevel}`);
    
    // ✅ Le patient peut créer ses propres signes vitaux
    if (req.user.userType === 'patient') {
      const patient = req.patient;
      if (patient && patient.user && patient.user._id.toString() === req.user.id) {
        console.log(`✅ Patient ${req.user.id} peut créer ses propres signes vitaux`);
        return next();
      }
    }
    
    // ✅ Admin : accès complet
    if (req.user.userType === 'admin') {
      console.log(`✅ Admin ${req.user.id} peut créer des signes vitaux`);
      return next();
    }
    
    // ✅ Médecin : autoriser tous les médecins à créer des signes vitaux
    if (req.user.userType === 'medecin') {
      console.log(`✅ Médecin ${req.user.id} peut créer des signes vitaux pour patient ${req.patient?._id}`);
      return next();
    }
    
    // ✅ Vérifier accessLevel comme fallback
    if (req.accessLevel === 'full' || req.accessLevel === 'write') {
      console.log(`✅ Utilisateur ${req.user.id} autorisé via accessLevel: ${req.accessLevel}`);
      return next();
    }
    
    console.log(`❌ Accès refusé - userType: ${req.user.userType}, accessLevel: ${req.accessLevel}`);
    return res.status(403).json({
      success: false,
      message: 'Vous ne pouvez pas créer de signes vitaux pour ce patient',
      code: 'CREATE_DENIED'
    });
  },
  async (req, res) => {
    try {
      const validationErrors = validateVitalSignData(req.body);
      if (validationErrors.length > 0) {
        return res.status(400).json({
          success: false,
          message: 'Données invalides',
          errors: validationErrors
        });
      }

      // ✅ Vérifier date future
      if (req.body.date && new Date(req.body.date) > new Date()) {
        return res.status(400).json({
          success: false,
          message: 'La date ne peut pas être dans le futur'
        });
      }

      const patient = req.patient;
      
      if (!patient) {
        return res.status(404).json({
          success: false,
          message: 'Patient introuvable'
        });
      }

      // Récupérer le nom de l'utilisateur
      const user = await User.findById(req.user.id);
      const recordedByName = user ? `${user.firstname} ${user.lastname}` : 'Utilisateur';

      // Préparer les données
      const vitalSignData = {
        date: req.body.date || new Date(),
        bloodPressure: req.body.bloodPressure || null,
        heartRate: req.body.heartRate,
        temperature: req.body.temperature,
        weight: req.body.weight,
        height: req.body.height,
        oxygenSaturation: req.body.oxygenSaturation,
        bloodSugar: req.body.bloodSugar,
        respiratoryRate: req.body.respiratoryRate,
        painLevel: req.body.painLevel || 0,
        notes: req.body.notes || '',
        recordedBy: req.user.id,
        recordedByName: recordedByName,
        createdAt: new Date(),
        updatedAt: new Date()
      };

      // 🔥 CALCUL AUTOMATIQUE DU BMI (IMPORTANT POUR LA PERSISTANCE)
      if (vitalSignData.weight && vitalSignData.height) {
        const heightInMeters = vitalSignData.height / 100;
        vitalSignData.bmi = parseFloat(
          (vitalSignData.weight / (heightInMeters * heightInMeters)).toFixed(1)
        );
      }

      // 🔥 UTILISER LA MÉTHODE DU MODÈLE POUR ASSURER LA PERSISTANCE
      // Ajouter au tableau avec unshift pour que le plus récent soit en premier
      patient.vitalSigns.unshift(vitalSignData);
      
      // Marquer le champ comme modifié pour que Mongoose sauvegarde correctement
      patient.markModified('vitalSigns');
      patient.lastUpdated = new Date();
      
      await patient.save();

      // Récupérer le dernier signe vital ajouté (premier du tableau)
      const addedVitalSign = patient.vitalSigns[0];
      
      // 🔥 CORRECTION: Retourner une réponse avec success: true et data
      res.status(201).json({
        success: true,
        message: 'Signe vital ajouté avec succès',
        data: {
          _id: addedVitalSign._id,
          date: addedVitalSign.date,
          bloodPressure: addedVitalSign.bloodPressure || null,
          heartRate: addedVitalSign.heartRate,
          temperature: addedVitalSign.temperature,
          weight: addedVitalSign.weight,
          height: addedVitalSign.height,
          bmi: addedVitalSign.bmi,
          oxygenSaturation: addedVitalSign.oxygenSaturation,
          bloodSugar: addedVitalSign.bloodSugar,
          respiratoryRate: addedVitalSign.respiratoryRate,
          painLevel: addedVitalSign.painLevel,
          notes: addedVitalSign.notes,
          recordedBy: addedVitalSign.recordedBy,
          recordedByName: addedVitalSign.recordedByName,
          createdAt: addedVitalSign.createdAt,
          updatedAt: addedVitalSign.updatedAt
        }
      });

    } catch (err) {
      console.error('❌ Erreur POST /patients/:id/vital-signs:', err);
      res.status(500).json({
        success: false,
        message: 'Erreur serveur lors de l\'ajout',
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
      });
    }
  }
);

// @route   PUT /api/patients/:id/vital-signs/:vitalSignId
// @desc    Modifier un relevé de signes vitaux
// @access  Private
router.put(
  '/:id/vital-signs/:vitalSignId', 
  authMiddleware, 
  logAccess, 
  canAccessPatientProfile,
  (req, res, next) => {
    console.log(`🔐 Vérification permissions PUT - userType: ${req.user.userType}, accessLevel: ${req.accessLevel}`);
    
    // ✅ Le patient peut modifier ses propres signes vitaux
    if (req.user.userType === 'patient') {
      const patient = req.patient;
      if (patient && patient.user && patient.user._id.toString() === req.user.id) {
        console.log(`✅ Patient ${req.user.id} peut modifier ses propres signes vitaux`);
        return next();
      }
    }
    
    // ✅ Admin : accès complet
    if (req.user.userType === 'admin') {
      console.log(`✅ Admin ${req.user.id} peut modifier des signes vitaux`);
      return next();
    }
    
    // ✅ Médecin : autoriser tous les médecins à modifier des signes vitaux
    if (req.user.userType === 'medecin') {
      console.log(`✅ Médecin ${req.user.id} peut modifier des signes vitaux pour patient ${req.patient?._id}`);
      return next();
    }
    
    // ✅ Vérifier accessLevel comme fallback
    if (req.accessLevel === 'full' || req.accessLevel === 'write') {
      console.log(`✅ Utilisateur ${req.user.id} autorisé via accessLevel: ${req.accessLevel}`);
      return next();
    }
    
    console.log(`❌ Accès refusé - userType: ${req.user.userType}, accessLevel: ${req.accessLevel}`);
    return res.status(403).json({
      success: false,
      message: 'Vous ne pouvez pas modifier de signes vitaux pour ce patient',
      code: 'UPDATE_DENIED'
    });
  },
  async (req, res) => {
    try {
      const validationErrors = validateVitalSignData(req.body);
      if (validationErrors.length > 0) {
        return res.status(400).json({
          success: false,
          message: 'Données invalides',
          errors: validationErrors
        });
      }

      // ✅ Vérifier date future
      if (req.body.date && new Date(req.body.date) > new Date()) {
        return res.status(400).json({
          success: false,
          message: 'La date ne peut pas être dans le futur'
        });
      }

      const patient = req.patient;
      
      if (!patient) {
        return res.status(404).json({
          success: false,
          message: 'Patient introuvable'
        });
      }

      const vitalSignId = req.params.vitalSignId;
      
      if (!isValidObjectId(vitalSignId)) {
        return res.status(400).json({
          success: false,
          message: 'ID de signe vital invalide'
        });
      }

      // Récupérer le nom de l'utilisateur
      const user = await User.findById(req.user.id);
      const recordedByName = user ? `${user.firstname} ${user.lastname}` : 'Utilisateur';

      // Trouver l'index du signe vital
      const vitalSignIndex = patient.vitalSigns.findIndex(
        vs => vs._id.toString() === vitalSignId
      );

      if (vitalSignIndex === -1) {
        return res.status(404).json({
          success: false,
          message: 'Signe vital non trouvé'
        });
      }

      // Préparer les données de mise à jour
      const updateData = {
        date: req.body.date || patient.vitalSigns[vitalSignIndex].date,
        bloodPressure: req.body.bloodPressure || null,
        heartRate: req.body.heartRate,
        temperature: req.body.temperature,
        weight: req.body.weight,
        height: req.body.height,
        oxygenSaturation: req.body.oxygenSaturation,
        bloodSugar: req.body.bloodSugar,
        respiratoryRate: req.body.respiratoryRate,
        painLevel: req.body.painLevel !== undefined ? req.body.painLevel : 0,
        notes: req.body.notes || '',
        updatedAt: new Date()
      };

      // 🔥 CALCUL AUTOMATIQUE DU BMI
      if (updateData.weight && updateData.height) {
        const heightInMeters = updateData.height / 100;
        updateData.bmi = parseFloat(
          (updateData.weight / (heightInMeters * heightInMeters)).toFixed(1)
        );
      }

      // Mettre à jour le signe vital
      patient.vitalSigns[vitalSignIndex] = {
        ...patient.vitalSigns[vitalSignIndex].toObject(),
        ...updateData
      };

      // Marquer le champ comme modifié
      patient.markModified('vitalSigns');
      patient.lastUpdated = new Date();
      
      await patient.save();

      const updatedVitalSign = patient.vitalSigns[vitalSignIndex];

      // 🔥 CORRECTION: Retourner une réponse avec success: true et data
      res.json({
        success: true,
        message: 'Signe vital modifié avec succès',
        data: {
          _id: updatedVitalSign._id,
          date: updatedVitalSign.date,
          bloodPressure: updatedVitalSign.bloodPressure || null,
          heartRate: updatedVitalSign.heartRate,
          temperature: updatedVitalSign.temperature,
          weight: updatedVitalSign.weight,
          height: updatedVitalSign.height,
          bmi: updatedVitalSign.bmi,
          oxygenSaturation: updatedVitalSign.oxygenSaturation,
          bloodSugar: updatedVitalSign.bloodSugar,
          respiratoryRate: updatedVitalSign.respiratoryRate,
          painLevel: updatedVitalSign.painLevel,
          notes: updatedVitalSign.notes,
          recordedBy: updatedVitalSign.recordedBy,
          recordedByName: updatedVitalSign.recordedByName,
          createdAt: updatedVitalSign.createdAt,
          updatedAt: updatedVitalSign.updatedAt
        }
      });

    } catch (err) {
      console.error('❌ Erreur PUT /patients/:id/vital-signs/:vitalSignId:', err);
      res.status(500).json({
        success: false,
        message: 'Erreur serveur lors de la modification',
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
      });
    }
  }
);

// @route   DELETE /api/patients/:id/vital-signs/:vitalSignId
// @desc    Supprimer un relevé de signes vitaux
// @access  Private
router.delete(
  '/:id/vital-signs/:vitalSignId', 
  authMiddleware, 
  logAccess, 
  canAccessPatientProfile,
  (req, res, next) => {
    console.log(`🔐 Vérification permissions DELETE - userType: ${req.user.userType}, accessLevel: ${req.accessLevel}`);
    
    // ✅ Le patient peut supprimer ses propres signes vitaux
    if (req.user.userType === 'patient') {
      const patient = req.patient;
      if (patient && patient.user && patient.user._id.toString() === req.user.id) {
        console.log(`✅ Patient ${req.user.id} peut supprimer ses propres signes vitaux`);
        return next();
      }
    }
    
    // ✅ Admin : accès complet
    if (req.user.userType === 'admin') {
      console.log(`✅ Admin ${req.user.id} peut supprimer des signes vitaux`);
      return next();
    }
    
    // ✅ Médecin : autoriser tous les médecins à supprimer des signes vitaux
    if (req.user.userType === 'medecin') {
      console.log(`✅ Médecin ${req.user.id} peut supprimer des signes vitaux pour patient ${req.patient?._id}`);
      return next();
    }
    
    // ✅ Vérifier accessLevel comme fallback
    if (req.accessLevel === 'full' || req.accessLevel === 'write') {
      console.log(`✅ Utilisateur ${req.user.id} autorisé via accessLevel: ${req.accessLevel}`);
      return next();
    }
    
    console.log(`❌ Accès refusé - userType: ${req.user.userType}, accessLevel: ${req.accessLevel}`);
    return res.status(403).json({
      success: false,
      message: 'Vous ne pouvez pas supprimer de signes vitaux pour ce patient',
      code: 'DELETE_DENIED'
    });
  },
  async (req, res) => {
    try {
      const patient = req.patient;
      
      if (!patient) {
        return res.status(404).json({
          success: false,
          message: 'Patient introuvable'
        });
      }

      const vitalSignId = req.params.vitalSignId;
      
      if (!isValidObjectId(vitalSignId)) {
        return res.status(400).json({
          success: false,
          message: 'ID de signe vital invalide'
        });
      }

      // Trouver l'index du signe vital
      const vitalSignIndex = patient.vitalSigns.findIndex(
        vs => vs._id.toString() === vitalSignId
      );

      if (vitalSignIndex === -1) {
        return res.status(404).json({
          success: false,
          message: 'Signe vital non trouvé'
        });
      }

      // Supprimer le signe vital
      patient.vitalSigns.splice(vitalSignIndex, 1);
      
      // Marquer le champ comme modifié
      patient.markModified('vitalSigns');
      patient.lastUpdated = new Date();
      
      await patient.save();

      // 🔥 CORRECTION: Retourner une réponse avec success: true
      res.json({
        success: true,
        message: 'Signe vital supprimé avec succès'
      });

    } catch (err) {
      console.error('❌ Erreur DELETE /patients/:id/vital-signs/:vitalSignId:', err);
      res.status(500).json({
        success: false,
        message: 'Erreur serveur lors de la suppression',
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
      });
    }
  }
);

// =====================================================
// AUTRES ROUTES VITAL SIGNS
// =====================================================

// @route   GET /api/patients/:id/full-vitals
// @desc    Récupérer tous les signes vitaux (sans pagination)
// @access  Private
router.get('/:id/full-vitals', authMiddleware, logAccess, canAccessPatientProfile, async (req, res) => {
  try {
    console.log('🔍 GET /patients/:id/full-vitals appelé');
    
    // Recharger le patient avec SEULEMENT les signes vitaux (optimisation performance)
    const patient = await Patient.findById(req.patient._id)
      .select('vitalSigns')
      .lean(); // .lean() pour meilleure performance
    
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: 'Patient introuvable'
      });
    }

    console.log('📊 Données trouvées:', patient.vitalSigns?.length || 0, 'relevés');

        res.json({
      patient: {
        vitalSigns: patient.vitalSigns || []
      }
    });
    
  } catch (err) {
    console.error('❌ Erreur GET /patients/:id/full-vitals:', err.message);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors du chargement des signes vitaux',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

// =====================================================
// ============ ROUTE SPÉCIALE POUR VITAL SIGNS ============
// =====================================================

// @route   GET /api/patients/:id/vital-signs-full
// @desc    Récupérer profil complet avec signes vitaux
// @access  Private
router.get('/:id/vital-signs-full', authMiddleware, logAccess, canAccessPatientProfile, async (req, res) => {
  try {
    const patient = await Patient.findById(req.patient._id)
      .populate('user', 'firstname lastname email phone dateOfBirth')
      .populate('primaryDoctor', 'firstname lastname speciality');

    if (!patient) {
      return res.status(404).json({
        success: false,
        message: 'Patient introuvable'
      });
    }

        res.json({
      patient: {
        vitalSigns: patient.vitalSigns || [],
      },
      user: {
        id: req.user.id,
        name: `${req.user.firstname} ${req.user.lastname}` || 'Utilisateur'
      }
    });

  } catch (err) {
    console.error('❌ Erreur GET /patients/:id/vital-signs-full:', err.message);
    
    res.status(500).json({
      success: false,
      message: 'Erreur serveur',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

// =====================================================
// ============ ROUTES ESSENTIELLES (autres) ============
// =====================================================

// @route   GET /api/patients/:id/vital-signs/latest
// @desc    Récupérer le dernier relevé de signes vitaux
// @access  Private
router.get('/:id/vital-signs/latest', authMiddleware, logAccess, canAccessPatientProfile, async (req, res) => {
  try {
    const patient = await Patient.findById(req.patient._id)
      .select('vitalSigns');
    
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: 'Patient introuvable'
      });
    }

    const vitalSigns = patient.vitalSigns || [];
    const latestVitalSign = vitalSigns.length > 0 
      ? vitalSigns.reduce((latest, current) => 
          new Date(current.date) > new Date(latest.date) ? current : latest
        )
      : null;

    res.json({
      patient: {
        vitalSigns: latestVitalSign ? [latestVitalSign] : []
      }
    });

  } catch (err) {
    console.error('❌ Erreur GET /patients/:id/vital-signs/latest:', err.message);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

// @route   GET /api/patients/:id/vital-signs/stats
// @desc    Récupérer les statistiques des signes vitaux
// @access  Private
router.get('/:id/vital-signs/stats', authMiddleware, logAccess, canAccessPatientProfile, async (req, res) => {
  try {
    const patient = await Patient.findById(req.patient._id)
      .select('vitalSigns');
    
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: 'Patient introuvable'
      });
    }

    const vitalSigns = patient.vitalSigns || [];
    
    // Calculer les moyennes
    const stats = {
      total: vitalSigns.length,
      last30Days: vitalSigns.filter(vs => {
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        return new Date(vs.date) >= thirtyDaysAgo;
      }).length,
      averages: {}
    };

    // Moyenne de la tension artérielle
    const bloodPressures = vitalSigns.filter(vs => vs.bloodPressure?.systolic && vs.bloodPressure?.diastolic);
    if (bloodPressures.length > 0) {
      stats.averages.bloodPressure = {
        systolic: Math.round(bloodPressures.reduce((sum, vs) => sum + vs.bloodPressure.systolic, 0) / bloodPressures.length),
        diastolic: Math.round(bloodPressures.reduce((sum, vs) => sum + vs.bloodPressure.diastolic, 0) / bloodPressures.length)
      };
    }

    // Moyenne de la fréquence cardiaque
    const heartRates = vitalSigns.filter(vs => vs.heartRate);
    if (heartRates.length > 0) {
      stats.averages.heartRate = Math.round(heartRates.reduce((sum, vs) => sum + vs.heartRate, 0) / heartRates.length);
    }

    res.json({
      patient: {
        stats: stats
      }
    });

  } catch (err) {
    console.error('❌ Erreur GET /patients/:id/vital-signs/stats:', err.message);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

// =====================================================
// MIDDLEWARE DE VALIDATION SPÉCIFIQUE
// =====================================================

/**
 * Middleware pour valider les données de signes vitaux
 */
const validateVitalSignInput = (req, res, next) => {
  const errors = validateVitalSignData(req.body);
  
  if (errors.length > 0) {
    return res.status(400).json({
      success: false,
      message: 'Validation échouée',
      errors
    });
  }
  
  next();
};

// =====================================================
// ROUTES HISTORIQUE MÉDICAL (MEDICAL HISTORY)
// Basées sur le pattern VitalSigns pour persistance F5
// =====================================================

/**
 * @route   POST /api/patients/:id/medical-history
 * @desc    Ajouter une nouvelle entrée dans l'historique médical
 * @access  Private (Médecin ou Patient lui-même)
 */
router.post('/:id/medical-history', authMiddleware, canAccessPatientProfile, async (req, res) => {
  try {
    // req.patient est injecté par le middleware canAccessPatientProfile via resolvePatient
    const patient = req.patient;

    // Création de l'entrée avec les données du body
    const newEntry = {
      date: req.body.date || Date.now(),
      type: req.body.type,
      title: req.body.title,
      description: req.body.description,
      severity: req.body.severity || 'modérée',
      location: req.body.location,
      doctor: req.user.id, // On enregistre l'ID de celui qui fait la saisie
    };

    // Validation minimale côté serveur
    if (!newEntry.type || !newEntry.title) {
      return res.status(400).json({
        success: false,
        message: "Le type et le titre sont obligatoires."
      });
    }

    // Ajout au tableau (Mongoose gère l'ID automatique de l'entrée)
    patient.medicalHistory.push(newEntry);
    
    // Sauvegarde du document Patient complet
    await patient.save();

    res.status(201).json({
      success: true,
      message: "Entrée ajoutée avec succès",
      data: patient.medicalHistory
    });
  } catch (err) {
    console.error('Erreur lors de l\'ajout à l\'historique:', err);
    res.status(500).json({
      success: false,
      message: "Erreur serveur lors de l'enregistrement",
      error: err.message
    });
  }
});

/**
 * @route   DELETE /api/patients/:id/medical-history/:entryId
 * @desc    Supprimer une entrée de l'historique médical
 * @access  Private (Médecin ou Patient lui-même)
 */
router.delete('/:id/medical-history/:entryId', authMiddleware, canAccessPatientProfile, async (req, res) => {
  try {
    const patient = req.patient;
    const { entryId } = req.params;

    // Utilisation de la méthode .pull() de Mongoose pour supprimer par sous-ID
    // Cela garantit l'intégrité même après un rafraîchissement de la page
    patient.medicalHistory.pull({ _id: entryId });
    
    await patient.save();

    res.json({
      success: true,
      message: "Entrée supprimée avec succès",
      data: patient.medicalHistory
    });
  } catch (err) {
    console.error('Erreur lors de la suppression de l\'entrée:', err);
    res.status(500).json({
      success: false,
      message: "Erreur serveur lors de la suppression"
    });
  }
});

/**
 * @route   PUT /api/patients/:id/medical-history/:entryId
 * @desc    Modifier une entrée existante
 * @access  Private
 */
router.put('/:id/medical-history/:entryId', authMiddleware, canAccessPatientProfile, async (req, res) => {
  try {
    const patient = req.patient;
    const { entryId } = req.params;

    // Trouver le sous-document spécifique
    const entry = patient.medicalHistory.id(entryId);
    
    if (!entry) {
      return res.status(404).json({
        success: false,
        message: "Entrée d'historique introuvable"
      });
    }

    // Mise à jour des champs
    if (req.body.type) entry.type = req.body.type;
    if (req.body.title) entry.title = req.body.title;
    if (req.body.description) entry.description = req.body.description;
    if (req.body.severity) entry.severity = req.body.severity;
    if (req.body.location) entry.location = req.body.location;
    if (req.body.date) entry.date = req.body.date;

    await patient.save();

    res.json({
      success: true,
      message: "Entrée mise à jour avec succès",
      data: patient.medicalHistory
    });
  } catch (err) {
    console.error('Erreur lors de la mise à jour:', err);
    res.status(500).json({
      success: false,
      message: "Erreur serveur lors de la modification"
    });
  }
});

// =====================================================
// ROUTES ALLERGIES - Pattern VitalSigns/MedicalHistory
// Compatible avec méthodes Mongoose du modèle Patient
// =====================================================

/**
 * @route   GET /api/patients/:id/allergies
 * @desc    Récupérer toutes les allergies d'un patient
 * @access  Private
 */
router.get('/:id/allergies', authMiddleware, logAccess, canAccessPatientProfile, async (req, res) => {
  try {
    console.log(`🔍 GET /patients/:id/allergies appelé pour patient ${req.patient?._id}`);
    
    // Recharger le patient avec SEULEMENT les allergies (optimisation)
    const patient = await Patient.findById(req.patient._id)
      .select('allergies')
      .lean();
    
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: 'Patient introuvable'
      });
    }

    console.log(`📊 Allergies trouvées: ${patient.allergies?.length || 0}`);
    
    res.json({
      success: true,
      message: 'Allergies récupérées avec succès',
      data: {
        allergies: patient.allergies || []
      }
    });
    
  } catch (err) {
    console.error('❌ Erreur GET /patients/:id/allergies:', err.message);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des allergies',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

/**
 * @route   POST /api/patients/:id/allergies
 * @desc    Ajouter une nouvelle allergie
 * @access  Private (Médecin ou Patient lui-même)
 */
router.post('/:id/allergies', 
  authMiddleware, 
  logAccess,
  canAccessPatientProfile, 
  (req, res, next) => {
    console.log(`🔐 Vérification permissions POST allergies - userType: ${req.user.userType}`);
    
    // ✅ Le patient peut créer ses propres allergies
    if (req.user.userType === 'patient') {
      const patient = req.patient;
      if (patient && patient.user && patient.user._id.toString() === req.user.id) {
        console.log(`✅ Patient ${req.user.id} peut créer ses propres allergies`);
        return next();
      }
    }
    
    // ✅ Admin : accès complet
    if (req.user.userType === 'admin') {
      console.log(`✅ Admin ${req.user.id} peut créer des allergies`);
      return next();
    }
    
    // ✅ Médecin : autoriser tous les médecins à créer des allergies
    if (req.user.userType === 'medecin') {
      console.log(`✅ Médecin ${req.user.id} peut créer des allergies pour patient ${req.patient?._id}`);
      return next();
    }
    
    console.log(`❌ Accès refusé - userType: ${req.user.userType}`);
    return res.status(403).json({
      success: false,
      message: 'Vous ne pouvez pas créer d\'allergies pour ce patient',
      code: 'CREATE_DENIED'
    });
  },
  async (req, res) => {
    try {
      const patient = req.patient;

      // Validation des données
      const validationErrors = validateAllergyData(req.body);
      if (validationErrors.length > 0) {
        return res.status(400).json({
          success: false,
          message: 'Données invalides',
          errors: validationErrors
        });
      }

      // Utiliser la méthode Mongoose du modèle
      const newAllergy = await patient.addAllergy(req.body, req.user.id);

      res.status(201).json({
        success: true,
        message: "Allergie ajoutée avec succès",
        data: {
          allergy: newAllergy,
          totalAllergies: patient.allergies.length
        }
      });
      
    } catch (err) {
      console.error('❌ Erreur POST /patients/:id/allergies:', err);
      res.status(500).json({
        success: false,
        message: "Erreur serveur lors de l'enregistrement",
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
      });
    }
  }
);

/**
 * @route   PUT /api/patients/:id/allergies/:allergyId
 * @desc    Modifier une allergie existante
 * @access  Private
 */
router.put('/:id/allergies/:allergyId', 
  authMiddleware, 
  logAccess,
  canAccessPatientProfile,
  (req, res, next) => {
    console.log(`🔐 Vérification permissions PUT allergies - userType: ${req.user.userType}`);
    
    // ✅ Le patient peut modifier ses propres allergies
    if (req.user.userType === 'patient') {
      const patient = req.patient;
      if (patient && patient.user && patient.user._id.toString() === req.user.id) {
        console.log(`✅ Patient ${req.user.id} peut modifier ses propres allergies`);
        return next();
      }
    }
    
    // ✅ Admin : accès complet
    if (req.user.userType === 'admin') {
      console.log(`✅ Admin ${req.user.id} peut modifier des allergies`);
      return next();
    }
    
    // ✅ Médecin : autoriser tous les médecins à modifier des allergies
    if (req.user.userType === 'medecin') {
      console.log(`✅ Médecin ${req.user.id} peut modifier des allergies pour patient ${req.patient?._id}`);
      return next();
    }
    
    console.log(`❌ Accès refusé - userType: ${req.user.userType}`);
    return res.status(403).json({
      success: false,
      message: 'Vous ne pouvez pas modifier d\'allergies pour ce patient',
      code: 'UPDATE_DENIED'
    });
  },
  async (req, res) => {
    try {
      const patient = req.patient;
      const { allergyId } = req.params;

      // Validation des données
      const validationErrors = validateAllergyData(req.body);
      if (validationErrors.length > 0) {
        return res.status(400).json({
          success: false,
          message: 'Données invalides',
          errors: validationErrors
        });
      }

      // Validation de l'ID
      if (!isValidObjectId(allergyId)) {
        return res.status(400).json({
          success: false,
          message: "ID d'allergie invalide"
        });
      }

      // Utiliser la méthode Mongoose
      const updatedAllergy = await patient.updateAllergy(allergyId, req.body);

      res.json({
        success: true,
        message: "Allergie mise à jour avec succès",
        data: {
          allergy: updatedAllergy,
          totalAllergies: patient.allergies.length
        }
      });
      
    } catch (err) {
      console.error('❌ Erreur PUT /patients/:id/allergies/:allergyId:', err);
      
      if (err.message === 'Allergie non trouvée') {
        return res.status(404).json({
          success: false,
          message: "Allergie introuvable"
        });
      }
      
      res.status(500).json({
        success: false,
        message: "Erreur serveur lors de la modification",
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
      });
    }
  }
);

/**
 * @route   DELETE /api/patients/:id/allergies/:allergyId
 * @desc    Supprimer une allergie
 * @access  Private
 */
router.delete('/:id/allergies/:allergyId', 
  authMiddleware, 
  logAccess,
  canAccessPatientProfile,
  (req, res, next) => {
    console.log(`🔐 Vérification permissions DELETE allergies - userType: ${req.user.userType}`);
    
    // ✅ Le patient peut supprimer ses propres allergies
    if (req.user.userType === 'patient') {
      const patient = req.patient;
      if (patient && patient.user && patient.user._id.toString() === req.user.id) {
        console.log(`✅ Patient ${req.user.id} peut supprimer ses propres allergies`);
        return next();
      }
    }
    
    // ✅ Admin : accès complet
    if (req.user.userType === 'admin') {
      console.log(`✅ Admin ${req.user.id} peut supprimer des allergies`);
      return next();
    }
    
    // ✅ Médecin : autoriser tous les médecins à supprimer des allergies
    if (req.user.userType === 'medecin') {
      console.log(`✅ Médecin ${req.user.id} peut supprimer des allergies pour patient ${req.patient?._id}`);
      return next();
    }
    
    console.log(`❌ Accès refusé - userType: ${req.user.userType}`);
    return res.status(403).json({
      success: false,
      message: 'Vous ne pouvez pas supprimer d\'allergies pour ce patient',
      code: 'DELETE_DENIED'
    });
  },
  async (req, res) => {
    try {
      const patient = req.patient;
      const { allergyId } = req.params;

      // Validation de l'ID
      if (!isValidObjectId(allergyId)) {
        return res.status(400).json({
          success: false,
          message: "ID d'allergie invalide"
        });
      }

      // Utiliser la méthode Mongoose
      await patient.deleteAllergy(allergyId);

      res.json({
        success: true,
        message: "Allergie supprimée avec succès",
        data: {
          totalAllergies: patient.allergies.length
        }
      });
      
    } catch (err) {
      console.error('❌ Erreur DELETE /patients/:id/allergies/:allergyId:', err);
      
      if (err.message === 'Allergie non trouvée') {
        return res.status(404).json({
          success: false,
          message: "Allergie introuvable"
        });
      }
      
      res.status(500).json({
        success: false,
        message: "Erreur serveur lors de la suppression",
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
      });
    }
  }
);

/**
 * @route   GET /api/patients/:id/allergies/severe
 * @desc    Récupérer les allergies sévères/critiques
 * @access  Private
 */
router.get('/:id/allergies/severe', authMiddleware, logAccess, canAccessPatientProfile, async (req, res) => {
  try {
    console.log(`🔍 GET /patients/:id/allergies/severe appelé`);
    
    // Recharger le patient avec SEULEMENT les allergies
    const patient = await Patient.findById(req.patient._id)
      .select('allergies')
      .lean();
    
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: 'Patient introuvable'
      });
    }

    // Filtrer les allergies sévères
    const severeAllergies = (patient.allergies || []).filter(a => 
      a.severity === 'sévère' || a.severity === 'anaphylaxie'
    );

    console.log(`⚠️ Allergies sévères trouvées: ${severeAllergies.length}`);
    
    res.json({
      success: true,
      message: 'Allergies sévères récupérées avec succès',
      data: {
        severeAllergies: severeAllergies,
        total: severeAllergies.length
      }
    });
    
  } catch (err) {
    console.error('❌ Erreur GET /patients/:id/allergies/severe:', err.message);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération des allergies sévères',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

/**
 * @route   GET /api/patients/:id/allergies/:allergyId
 * @desc    Récupérer une allergie spécifique
 * @access  Private
 */
router.get('/:id/allergies/:allergyId', authMiddleware, logAccess, canAccessPatientProfile, async (req, res) => {
  try {
    const { allergyId } = req.params;

    // Validation de l'ID
    if (!isValidObjectId(allergyId)) {
      return res.status(400).json({
        success: false,
        message: "ID d'allergie invalide"
      });
    }

    // Recharger le patient et chercher l'allergie spécifique
    const patient = await Patient.findById(req.patient._id)
      .select('allergies');
    
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: 'Patient introuvable'
      });
    }

    // Trouver l'allergie par son ID
    const allergy = patient.allergies.id(allergyId);
    
    if (!allergy) {
      return res.status(404).json({
        success: false,
        message: "Allergie introuvable"
      });
    }

    res.json({
      success: true,
      message: 'Allergie récupérée avec succès',
      data: {
        allergy: allergy
      }
    });
    
  } catch (err) {
    console.error('❌ Erreur GET /patients/:id/allergies/:allergyId:', err.message);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur lors de la récupération de l\'allergie',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

// =====================================================
// ============ ROUTES VACCINATIONS ============
// Pattern identique à VitalSigns et Allergies
// =====================================================

/**
 * Fonction de validation des données de vaccination
 * @param {Object} data - Données à valider
 * @returns {Array} Liste des erreurs de validation
 */
const validateVaccinationData = (data) => {
  const errors = [];
  
  // 1. VALIDATION NOM DU VACCIN
  if (!data.vaccineName || data.vaccineName.trim().length < 2) {
    errors.push('Le nom du vaccin est requis (minimum 2 caractères)');
  }
  
  if (data.vaccineName && data.vaccineName.length > 100) {
    errors.push('Le nom du vaccin ne doit pas dépasser 100 caractères');
  }
  
  // 2. VALIDATION DATE
  if (data.date) {
    const date = new Date(data.date);
    if (isNaN(date.getTime())) {
      errors.push('Date de vaccination invalide');
    }
    // Avertissement si date future (autorisé pour vaccinations programmées)
    if (date > new Date()) {
      console.warn('⚠️ Date de vaccination dans le futur (vaccination programmée)');
    }
  }
  
  // 3. VALIDATION NEXT DUE DATE
  if (data.nextDueDate) {
    const nextDue = new Date(data.nextDueDate);
    if (isNaN(nextDue.getTime())) {
      errors.push('Date de prochaine dose invalide');
    }
    if (data.date && nextDue <= new Date(data.date)) {
      errors.push('La date de prochaine dose doit être après la date de vaccination');
    }
  }
  
  // 4. VALIDATION DOSES
  if (data.doseNumber !== undefined) {
    const doseNum = parseInt(data.doseNumber);
    if (isNaN(doseNum) || doseNum < 1 || doseNum > 10) {
      errors.push('Numéro de dose invalide (1-10)');
    }
  }
  
  if (data.totalDoses !== undefined) {
    const totalDoses = parseInt(data.totalDoses);
    if (isNaN(totalDoses) || totalDoses < 1 || totalDoses > 10) {
      errors.push('Nombre total de doses invalide (1-10)');
    }
  }
  
  if (data.doseNumber && data.totalDoses) {
    if (parseInt(data.doseNumber) > parseInt(data.totalDoses)) {
      errors.push('Le numéro de dose ne peut pas dépasser le nombre total de doses');
    }
  }
  
  // 5. VALIDATION VALIDITÉ
  if (data.validityYears !== undefined) {
    const validity = parseInt(data.validityYears);
    if (isNaN(validity) || validity < 1 || validity > 100) {
      errors.push('Durée de validité invalide (1-100 ans)');
    }
  }
  
  // 6. VALIDATION CATÉGORIE
  if (data.category && !['OBLIGATOIRE', 'RECOMMANDÉ', 'OPTIONNEL', 'OBLIGATORY', 'RECOMMENDED', 'OPTIONAL'].includes(data.category)) {
    errors.push('Catégorie invalide');
  }
  
  // 7. VALIDATION ROUTE D'ADMINISTRATION
  if (data.administrationRoute && !['orale', 'intramusculaire', 'sous-cutanée', 'intradermique', 'intranasale', 'autre'].includes(data.administrationRoute)) {
    errors.push('Route d\'administration invalide');
  }
  
  // 8. VALIDATION RÉACTION
  if (data.reaction && !['Aucune', 'Légère', 'Modérée', 'Sévère'].includes(data.reaction)) {
    errors.push('Type de réaction invalide');
  }
  
  // 9. VALIDATION LONGUEURS
  if (data.lotNumber && data.lotNumber.length > 50) {
    errors.push('Le numéro de lot ne doit pas dépasser 50 caractères');
  }
  
  if (data.brand && data.brand.length > 100) {
    errors.push('La marque ne doit pas dépasser 100 caractères');
  }
  
  if (data.vaccineType && data.vaccineType.length > 100) {
    errors.push('Le type de vaccin ne doit pas dépasser 100 caractères');
  }
  
  if (data.location && data.location.length > 100) {
    errors.push('Le lieu ne doit pas dépasser 100 caractères');
  }
  
  if (data.administrationLocation && data.administrationLocation.length > 200) {
    errors.push('Le lieu d\'administration ne doit pas dépasser 200 caractères');
  }
  
  if (data.reactions && data.reactions.length > 500) {
    errors.push('Les réactions ne doivent pas dépasser 500 caractères');
  }
  
  if (data.reactionNotes && data.reactionNotes.length > 1000) {
    errors.push('Les notes de réaction ne doivent pas dépasser 1000 caractères');
  }
  
  if (data.notes && data.notes.length > 2000) {
    errors.push('Les notes ne doivent pas dépasser 2000 caractères');
  }
  
  if (data.administeredByName && data.administeredByName.length > 100) {
    errors.push('Le nom de l\'administrateur ne doit pas dépasser 100 caractères');
  }
  
  return errors;
};

/**
 * Validation des données de traitement
 */
const validateTreatmentData = (data) => {
  const errors = [];
  
  if (!data.medicationName || data.medicationName.trim().length < 2) {
    errors.push('Le nom du médicament est requis (minimum 2 caractères)');
  }
  if (data.medicationName && data.medicationName.length > 100) {
    errors.push('Le nom du médicament ne doit pas dépasser 100 caractères');
  }
  
  if (data.genericName && data.genericName.length > 100) {
    errors.push('Le nom générique ne doit pas dépasser 100 caractères');
  }
  
  if (!data.dosage || data.dosage.trim().length === 0) {
    errors.push('La posologie est requise');
  }
  if (data.dosage && data.dosage.length > 50) {
    errors.push('La posologie ne doit pas dépasser 50 caractères');
  }
  
  if (!data.frequency || data.frequency.trim().length === 0) {
    errors.push('La fréquence est requise');
  }
  if (data.frequency && data.frequency.length > 50) {
    errors.push('La fréquence ne doit pas dépasser 50 caractères');
  }
  
  const validRoutes = ['orale', 'intraveineuse', 'intramusculaire', 'sous-cutanée', 'topique', 'inhalée', 'autre'];
  if (data.route && !validRoutes.includes(data.route)) {
    errors.push('Voie d\'administration invalide');
  }
  
  if (!data.startDate) {
    errors.push('La date de début est requise');
  } else {
    const startDate = new Date(data.startDate);
    if (isNaN(startDate.getTime())) {
      errors.push('Date de début invalide');
    }
  }
  
  if (data.endDate) {
    const endDate = new Date(data.endDate);
    if (isNaN(endDate.getTime())) {
      errors.push('Date de fin invalide');
    }
    if (data.startDate && endDate <= new Date(data.startDate)) {
      errors.push('La date de fin doit être après la date de début');
    }
  }
  
  if (data.reason && data.reason.length > 500) {
    errors.push('La raison ne doit pas dépasser 500 caractères');
  }
  
  if (data.sideEffects && data.sideEffects.length > 1000) {
    errors.push('Les effets secondaires ne doivent pas dépasser 1000 caractères');
  }
  
  if (data.instructions && data.instructions.length > 1000) {
    errors.push('Les instructions ne doivent pas dépasser 1000 caractères');
  }
  
  return errors;
};

/**
 * @route   GET /api/patients/:id/vaccinations
 * @desc    Récupérer toutes les vaccinations d'un patient
 * @access  Private (Patient, Médecin, Admin)
 */
router.get('/:id/vaccinations', 
  authMiddleware, 
  logAccess, 
  canAccessPatientProfile, 
  async (req, res) => {
    try {
      console.log(`🔍 GET /patients/:id/vaccinations appelé pour patient ${req.params.id}`);
      
      // Recharger le patient avec SEULEMENT les vaccinations (optimisation)
      const patient = await Patient.findById(req.patient._id)
        .select('vaccinations')
        .lean();
      
      if (!patient) {
        return res.status(404).json({
          success: false,
          message: 'Patient introuvable'
        });
      }

      const vaccinations = patient.vaccinations || [];
      
      // Trier par date décroissante (plus récent en premier)
      vaccinations.sort((a, b) => new Date(b.date) - new Date(a.date));

      console.log(`✅ Vaccinations récupérées: ${vaccinations.length}`);
      
      res.json({
        success: true,
        message: 'Vaccinations récupérées avec succès',
        patient: {
          vaccinations: vaccinations
        },
        pagination: {
          total: vaccinations.length
        }
      });
      
    } catch (err) {
      console.error('❌ Erreur GET /patients/:id/vaccinations:', err.message);
      res.status(500).json({
        success: false,
        message: 'Erreur serveur lors de la récupération des vaccinations',
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
      });
    }
  }
);

/**
 * @route   POST /api/patients/:id/vaccinations
 * @desc    Ajouter une vaccination
 * @access  Private (Patient lui-même, Médecin, Admin)
 */
router.post(
  '/:id/vaccinations', 
  authMiddleware, 
  logAccess, 
  canAccessPatientProfile, 
  (req, res, next) => {
    console.log(`🔐 Vérification permissions POST vaccinations - userType: ${req.user.userType}`);
    
    // ✅ Le patient peut créer ses propres vaccinations
    if (req.user.userType === 'patient') {
      const patient = req.patient;
      if (patient && patient.user && patient.user._id.toString() === req.user.id) {
        console.log(`✅ Patient ${req.user.id} peut créer ses propres vaccinations`);
        return next();
      }
    }
    
    // ✅ Admin : accès complet
    if (req.user.userType === 'admin') {
      console.log(`✅ Admin ${req.user.id} peut créer des vaccinations`);
      return next();
    }
    
    // ✅ Médecin : autoriser tous les médecins
    if (req.user.userType === 'medecin') {
      console.log(`✅ Médecin ${req.user.id} peut créer des vaccinations pour patient ${req.patient?._id}`);
      return next();
    }
    
    // ✅ Vérifier accessLevel comme fallback
    if (req.accessLevel === 'full' || req.accessLevel === 'write') {
      console.log(`✅ Utilisateur ${req.user.id} autorisé via accessLevel: ${req.accessLevel}`);
      return next();
    }
    
    console.log(`❌ Accès refusé - userType: ${req.user.userType}, accessLevel: ${req.accessLevel}`);
    return res.status(403).json({
      success: false,
      message: 'Vous ne pouvez pas créer de vaccinations pour ce patient',
      code: 'CREATE_DENIED'
    });
  },
  async (req, res) => {
    try {
      console.log(`📥 Données reçues:`, req.body);
      
      // Validation des données
      const validationErrors = validateVaccinationData(req.body);
      if (validationErrors.length > 0) {
        console.log(`❌ Erreurs de validation:`, validationErrors);
        return res.status(400).json({
          success: false,
          message: 'Données invalides',
          errors: validationErrors
        });
      }

      const patient = req.patient;

      // Utiliser la méthode Mongoose avec markModified
      const newVaccination = await patient.addVaccination(req.body, req.user.id);

      console.log(`✅ Vaccination ajoutée pour patient ${patient._id}:`, newVaccination._id);

      res.status(201).json({
        success: true,
        message: "Vaccination ajoutée avec succès",
        data: newVaccination
      });
      
    } catch (err) {
      console.error('❌ Erreur POST /patients/:id/vaccinations:', err);
      
      // Gestion des erreurs spécifiques
      if (err.message && err.message.includes('déjà été enregistré')) {
        return res.status(409).json({
          success: false,
          message: err.message,
          code: 'DUPLICATE_VACCINATION'
        });
      }
      
      res.status(500).json({
        success: false,
        message: "Erreur serveur lors de l'ajout",
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
      });
    }
  }
);

/**
 * @route   PUT /api/patients/:id/vaccinations/:vaccinationId
 * @desc    Modifier une vaccination
 * @access  Private (Patient lui-même, Médecin, Admin)
 */
router.put('/:id/vaccinations/:vaccinationId', 
  authMiddleware, 
  logAccess,
  canAccessPatientProfile,
  (req, res, next) => {
    console.log(`🔐 Vérification permissions PUT vaccinations - userType: ${req.user.userType}`);
    
    // ✅ Le patient peut modifier ses propres vaccinations
    if (req.user.userType === 'patient') {
      const patient = req.patient;
      if (patient && patient.user && patient.user._id.toString() === req.user.id) {
        console.log(`✅ Patient ${req.user.id} peut modifier ses propres vaccinations`);
        return next();
      }
    }
    
    // ✅ Admin et Médecin : accès complet
    if (req.user.userType === 'admin' || req.user.userType === 'medecin') {
      console.log(`✅ ${req.user.userType} ${req.user.id} peut modifier des vaccinations`);
      return next();
    }
    
    // ✅ Vérifier accessLevel
    if (req.accessLevel === 'full' || req.accessLevel === 'write') {
      console.log(`✅ Utilisateur ${req.user.id} autorisé via accessLevel: ${req.accessLevel}`);
      return next();
    }
    
    console.log(`❌ Accès refusé - userType: ${req.user.userType}`);
    return res.status(403).json({
      success: false,
      message: 'Vous ne pouvez pas modifier cette vaccination',
      code: 'UPDATE_DENIED'
    });
  },
  async (req, res) => {
    try {
      const patient = req.patient;
      const { vaccinationId } = req.params;

      // Validation de l'ID
      if (!isValidObjectId(vaccinationId)) {
        return res.status(400).json({
          success: false,
          message: "ID de vaccination invalide"
        });
      }

      console.log(`📥 Données de mise à jour:`, req.body);

      // Validation des données
      const validationErrors = validateVaccinationData(req.body);
      if (validationErrors.length > 0) {
        console.log(`❌ Erreurs de validation:`, validationErrors);
        return res.status(400).json({
          success: false,
          message: 'Données invalides',
          errors: validationErrors
        });
      }

      // Utiliser la méthode Mongoose
      const updatedVaccination = await patient.updateVaccination(vaccinationId, req.body);

      console.log(`✅ Vaccination ${vaccinationId} mise à jour avec succès`);

      res.json({
        success: true,
        message: "Vaccination modifiée avec succès",
        data: {
          vaccination: updatedVaccination,
          totalVaccinations: patient.vaccinations.length
        }
      });
      
    } catch (err) {
      console.error('❌ Erreur PUT /patients/:id/vaccinations/:vaccinationId:', err);
      
      if (err.message === 'Vaccination non trouvée') {
        return res.status(404).json({
          success: false,
          message: "Vaccination introuvable"
        });
      }
      
      res.status(500).json({
        success: false,
        message: "Erreur serveur lors de la modification",
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
      });
    }
  }
);

/**
 * @route   DELETE /api/patients/:id/vaccinations/:vaccinationId
 * @desc    Supprimer une vaccination
 * @access  Private (Patient lui-même, Médecin, Admin)
 */
router.delete('/:id/vaccinations/:vaccinationId', 
  authMiddleware, 
  logAccess,
  canAccessPatientProfile,
  (req, res, next) => {
    console.log(`🔐 Vérification permissions DELETE vaccinations - userType: ${req.user.userType}`);
    
    // ✅ Le patient peut supprimer ses propres vaccinations
    if (req.user.userType === 'patient') {
      const patient = req.patient;
      if (patient && patient.user && patient.user._id.toString() === req.user.id) {
        console.log(`✅ Patient ${req.user.id} peut supprimer ses propres vaccinations`);
        return next();
      }
    }
    
    // ✅ Admin et Médecin : accès complet
    if (req.user.userType === 'admin' || req.user.userType === 'medecin') {
      console.log(`✅ ${req.user.userType} ${req.user.id} peut supprimer des vaccinations`);
      return next();
    }
    
    // ✅ Vérifier accessLevel
    if (req.accessLevel === 'full' || req.accessLevel === 'write') {
      console.log(`✅ Utilisateur ${req.user.id} autorisé via accessLevel: ${req.accessLevel}`);
      return next();
    }
    
    console.log(`❌ Accès refusé - userType: ${req.user.userType}`);
    return res.status(403).json({
      success: false,
      message: 'Vous ne pouvez pas supprimer cette vaccination',
      code: 'DELETE_DENIED'
    });
  },
  async (req, res) => {
    try {
      const patient = req.patient;
      const { vaccinationId } = req.params;

      // Validation de l'ID
      if (!isValidObjectId(vaccinationId)) {
        return res.status(400).json({
          success: false,
          message: "ID de vaccination invalide"
        });
      }

      // Utiliser la méthode Mongoose
      await patient.deleteVaccination(vaccinationId);

      console.log(`✅ Vaccination ${vaccinationId} supprimée avec succès`);

      res.json({
        success: true,
        message: "Vaccination supprimée avec succès",
        data: {
          totalVaccinations: patient.vaccinations.length
        }
      });
      
    } catch (err) {
      console.error('❌ Erreur DELETE /patients/:id/vaccinations/:vaccinationId:', err);
      
      if (err.message === 'Vaccination non trouvée') {
        return res.status(404).json({
          success: false,
          message: "Vaccination introuvable"
        });
      }
      
      res.status(500).json({
        success: false,
        message: "Erreur serveur lors de la suppression",
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
      });
    }
  }
);

/**
 * @route   GET /api/patients/:id/vaccinations/:vaccinationId
 * @desc    Récupérer une vaccination spécifique
 * @access  Private (Patient, Médecin, Admin)
 */
router.get('/:id/vaccinations/:vaccinationId', 
  authMiddleware, 
  logAccess, 
  canAccessPatientProfile, 
  async (req, res) => {
    try {
      const { vaccinationId } = req.params;

      // Validation de l'ID
      if (!isValidObjectId(vaccinationId)) {
        return res.status(400).json({
          success: false,
          message: "ID de vaccination invalide"
        });
      }

      // Recharger le patient et chercher la vaccination spécifique
      const patient = await Patient.findById(req.patient._id)
        .select('vaccinations');
      
      if (!patient) {
        return res.status(404).json({
          success: false,
          message: 'Patient introuvable'
        });
      }

      // Trouver la vaccination par son ID (méthode Mongoose)
      const vaccination = patient.vaccinations.id(vaccinationId);
      
      if (!vaccination) {
        return res.status(404).json({
          success: false,
          message: "Vaccination introuvable"
        });
      }

      console.log(`✅ Vaccination ${vaccinationId} récupérée avec succès`);

      res.json({
        success: true,
        message: 'Vaccination récupérée avec succès',
        data: {
          vaccination: vaccination
        }
      });
      
    } catch (err) {
      console.error('❌ Erreur GET /patients/:id/vaccinations/:vaccinationId:', err.message);
      res.status(500).json({
        success: false,
        message: 'Erreur serveur lors de la récupération de la vaccination',
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
      });
    }
  }
);

/**
 * @route   GET /api/patients/:id/vaccinations/overdue/list
 * @desc    Récupérer les vaccinations en retard ou à renouveler
 * @access  Private (Patient, Médecin, Admin)
 */
router.get('/:id/vaccinations/overdue/list', 
  authMiddleware, 
  logAccess, 
  canAccessPatientProfile, 
  async (req, res) => {
    try {
      console.log(`🔍 GET /patients/:id/vaccinations/overdue/list appelé`);
      
      // Recharger le patient
      const patient = await Patient.findById(req.patient._id)
        .select('vaccinations');
      
      if (!patient) {
        return res.status(404).json({
          success: false,
          message: 'Patient introuvable'
        });
      }

      // Utiliser la méthode du modèle
      const overdueVaccinations = patient.getOverdueVaccinations();

      console.log(`⚠️ Vaccinations en retard trouvées: ${overdueVaccinations.length}`);
      
      res.json({
        success: true,
        message: 'Vaccinations en retard récupérées avec succès',
        data: {
          overdueVaccinations: overdueVaccinations,
          total: overdueVaccinations.length
        }
      });
      
    } catch (err) {
      console.error('❌ Erreur GET /patients/:id/vaccinations/overdue/list:', err.message);
      res.status(500).json({
        success: false,
        message: 'Erreur serveur lors de la récupération des vaccinations en retard',
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
      });
    }
  }
);

/**
 * @route   GET /api/patients/:id/vaccinations/coverage/stats
 * @desc    Obtenir les statistiques de couverture vaccinale
 * @access  Private (Patient, Médecin, Admin)
 */
router.get('/:id/vaccinations/coverage/stats', 
  authMiddleware, 
  logAccess, 
  canAccessPatientProfile, 
  async (req, res) => {
    try {
      console.log(`📊 GET /patients/:id/vaccinations/coverage/stats appelé`);
      
      // Recharger le patient
      const patient = await Patient.findById(req.patient._id)
        .select('vaccinations');
      
      if (!patient) {
        return res.status(404).json({
          success: false,
          message: 'Patient introuvable'
        });
      }

      // Obtenir les statistiques
      const coverage = patient.getVaccinationCoverage();

      console.log(`✅ Statistiques de couverture calculées:`, coverage);
      
      res.json({
        success: true,
        message: 'Statistiques de couverture récupérées avec succès',
        data: coverage
      });
      
    } catch (err) {
      console.error('❌ Erreur GET /patients/:id/vaccinations/coverage/stats:', err.message);
      res.status(500).json({
        success: false,
        message: 'Erreur serveur lors du calcul de la couverture vaccinale',
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
      });
    }
  }
);

// @route   GET /api/patients/:id
// @desc    Récupérer un profil patient (avec signes vitaux)
// @access  Private
router.get('/:id', authMiddleware, logAccess, canAccessPatientProfile, async (req, res) => {
  try {
    const patientId = req.patient._id;
    
    const patient = await Patient.findById(patientId)
      .populate('user', '-password')
      .populate('primaryDoctor', 'firstname lastname speciality email phone');

    if (!patient) {
      return res.status(404).json({
        success: false,
        message: 'Patient introuvable'
      });
    }

        res.json({
      patient: {
        vitalSigns: patient.vitalSigns || [],
        allergies: patient.allergies || [],
        vaccinations: patient.vaccinations || []
      },
      user: {
        id: req.user.id,
        name: `${req.user.firstname} ${req.user.lastname}` || 'Utilisateur'
      },
      _id: patient._id,
      gender: patient.gender,
      medicalHistory: patient.medicalHistory || []
    });

  } catch (err) {
    console.error('❌ Erreur GET /patients/:id:', err.message);
    
    res.status(500).json({
      success: false,
      message: 'Erreur serveur',
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

// =====================================================
// ROUTES TREATMENTS
// =====================================================

/**
 * GET - Récupérer tous les traitements
 */
router.get('/:id/treatments', 
  authMiddleware, 
  logAccess, 
  canAccessPatientProfile, 
  async (req, res) => {
    try {
      console.log(`🔍 GET /patients/:id/treatments pour patient ${req.params.id}`);
      
      const patient = await Patient.findById(req.patient._id)
        .select('currentTreatments')
        .lean();
      
      if (!patient) {
        return res.status(404).json({
          success: false,
          message: 'Patient introuvable'
        });
      }

      const treatments = patient.currentTreatments || [];
      treatments.sort((a, b) => new Date(b.startDate) - new Date(a.startDate));

      console.log(`✅ Traitements récupérés: ${treatments.length}`);
      
      res.json({
        success: true,
        message: 'Traitements récupérés avec succès',
        patient: {
          currentTreatments: treatments
        },
        pagination: {
          total: treatments.length
        }
      });
      
    } catch (err) {
      console.error('❌ Erreur GET /patients/:id/treatments:', err.message);
      res.status(500).json({
        success: false,
        message: 'Erreur serveur',
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
      });
    }
  }
);

/**
 * POST - Ajouter un traitement
 */
router.post('/:id/treatments', 
  authMiddleware, 
  logAccess, 
  canAccessPatientProfile, 
  (req, res, next) => {
    console.log(`🔐 Vérification permissions POST treatments - userType: ${req.user.userType}`);
    
    if (req.user.userType === 'patient') {
      const patient = req.patient;
      if (patient && patient.user && patient.user._id.toString() === req.user.id) {
        console.log(`✅ Patient ${req.user.id} peut créer ses propres traitements`);
        return next();
      }
    }
    
    if (req.user.userType === 'admin') {
      console.log(`✅ Admin ${req.user.id} peut créer des traitements`);
      return next();
    }
    
    if (req.user.userType === 'medecin') {
      console.log(`✅ Médecin ${req.user.id} peut créer des traitements`);
      return next();
    }
    
    if (req.accessLevel === 'full' || req.accessLevel === 'write') {
      console.log(`✅ Utilisateur ${req.user.id} autorisé via accessLevel`);
      return next();
    }
    
    console.log(`❌ Accès refusé`);
    return res.status(403).json({
      success: false,
      message: 'Vous ne pouvez pas créer de traitements pour ce patient',
      code: 'CREATE_DENIED'
    });
  },
  async (req, res) => {
    try {
      console.log(`📥 Données reçues:`, req.body);
      
      const validationErrors = validateTreatmentData(req.body);
      if (validationErrors.length > 0) {
        console.log(`❌ Erreurs de validation:`, validationErrors);
        return res.status(400).json({
          success: false,
          message: 'Données invalides',
          errors: validationErrors
        });
      }

      const patient = req.patient;
      const newTreatment = await patient.addTreatment(req.body, req.user.id);

      console.log(`✅ Traitement ajouté pour patient ${patient._id}:`, newTreatment._id);

      res.status(201).json({
        success: true,
        message: "Traitement ajouté avec succès",
        data: newTreatment
      });
      
    } catch (err) {
      console.error('❌ Erreur POST /patients/:id/treatments:', err);
      res.status(500).json({
        success: false,
        message: "Erreur serveur lors de l'ajout",
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
      });
    }
  }
);

/**
 * PUT - Modifier un traitement
 */
router.put('/:id/treatments/:treatmentId', 
  authMiddleware, 
  logAccess, 
  canAccessPatientProfile,
  (req, res, next) => {
    if (req.user.userType === 'patient') {
      const patient = req.patient;
      if (patient && patient.user && patient.user._id.toString() === req.user.id) {
        return next();
      }
    }
    
    if (req.user.userType === 'admin' || req.user.userType === 'medecin') {
      return next();
    }
    
    if (req.accessLevel === 'full' || req.accessLevel === 'write') {
      return next();
    }
    
    return res.status(403).json({
      success: false,
      message: 'Vous ne pouvez pas modifier ce traitement',
      code: 'UPDATE_DENIED'
    });
  },
  async (req, res) => {
    try {
      console.log(`📝 Mise à jour traitement ${req.params.treatmentId}`);
      
      const validationErrors = validateTreatmentData(req.body);
      if (validationErrors.length > 0) {
        return res.status(400).json({
          success: false,
          message: 'Données invalides',
          errors: validationErrors
        });
      }

      const patient = req.patient;
      const updatedTreatment = await patient.updateTreatment(
        req.params.treatmentId, 
        req.body, 
        req.user.id
      );

      console.log(`✅ Traitement ${req.params.treatmentId} mis à jour`);

      res.json({
        success: true,
        message: "Traitement modifié avec succès",
        data: updatedTreatment
      });
      
    } catch (err) {
      console.error('❌ Erreur PUT:', err);
      
      if (err.message.includes('introuvable')) {
        return res.status(404).json({
          success: false,
          message: err.message,
          code: 'TREATMENT_NOT_FOUND'
        });
      }
      
      res.status(500).json({
        success: false,
        message: "Erreur serveur",
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
      });
    }
  }
);

/**
 * DELETE - Supprimer un traitement
 */
router.delete('/:id/treatments/:treatmentId', 
  authMiddleware, 
  logAccess, 
  canAccessPatientProfile,
  (req, res, next) => {
    if (req.user.userType === 'patient') {
      const patient = req.patient;
      if (patient && patient.user && patient.user._id.toString() === req.user.id) {
        return next();
      }
    }
    
    if (req.user.userType === 'admin' || req.user.userType === 'medecin') {
      return next();
    }
    
    if (req.accessLevel === 'full' || req.accessLevel === 'write') {
      return next();
    }
    
    return res.status(403).json({
      success: false,
      message: 'Vous ne pouvez pas supprimer ce traitement',
      code: 'DELETE_DENIED'
    });
  },
  async (req, res) => {
    try {
      console.log(`🗑️ Suppression traitement ${req.params.treatmentId}`);

      const patient = req.patient;
      await patient.deleteTreatment(req.params.treatmentId, req.user.id);

      console.log(`✅ Traitement ${req.params.treatmentId} supprimé`);

      res.json({
        success: true,
        message: "Traitement supprimé avec succès"
      });
      
    } catch (err) {
      console.error('❌ Erreur DELETE:', err);
      
      if (err.message.includes('introuvable')) {
        return res.status(404).json({
          success: false,
          message: err.message,
          code: 'TREATMENT_NOT_FOUND'
        });
      }
      
      res.status(500).json({
        success: false,
        message: "Erreur serveur",
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
      });
    }
  }
);

// =====================================================
// 🏥 ROUTES DE SUIVI MÉDICAL DES TRAITEMENTS
// =====================================================

/**
 * @route   PATCH /api/patients/:id/treatments/:treatmentId/notes
 * @desc    Ajouter une note de suivi médical
 * @access  Private (Médecin, Admin)
 */
router.patch('/:id/treatments/:treatmentId/notes',
  authMiddleware,
  logAccess,
  canAccessPatientProfile,
  (req, res, next) => {
    if (req.user.userType === 'medecin' || req.user.userType === 'admin') {
      return next();
    }
    return res.status(403).json({
      success: false,
      message: 'Seuls les médecins peuvent ajouter des notes de suivi',
      code: 'ADD_NOTE_DENIED'
    });
  },
  async (req, res) => {
    try {
      const { note } = req.body;
      
      if (!note || note.trim().length === 0) {
        return res.status(400).json({
          success: false,
          message: 'La note est requise'
        });
      }
      
      if (note.length > 2000) {
        return res.status(400).json({
          success: false,
          message: 'La note ne doit pas dépasser 2000 caractères'
        });
      }
      
      const patient = req.patient;
      const treatment = patient.currentTreatments.id(req.params.treatmentId);
      
      if (!treatment) {
        return res.status(404).json({
          success: false,
          message: 'Traitement introuvable',
          code: 'TREATMENT_NOT_FOUND'
        });
      }
      
      treatment.medicalNotes.push({
        note: note.trim(),
        addedBy: req.user.id,
        date: new Date()
      });
      
      await patient.save();
      
      console.log(`✅ Note ajoutée au traitement ${req.params.treatmentId}`);
      
      res.json({
        success: true,
        message: 'Note ajoutée avec succès',
        data: treatment.medicalNotes[treatment.medicalNotes.length - 1]
      });
      
    } catch (err) {
      console.error('❌ Erreur ajout note:', err);
      res.status(500).json({
        success: false,
        message: 'Erreur serveur lors de l\'ajout de la note',
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
      });
    }
  }
);

/**
 * @route   PATCH /api/patients/:id/treatments/:treatmentId/status
 * @desc    Arrêter un traitement
 * @access  Private (Médecin, Admin)
 */
router.patch('/:id/treatments/:treatmentId/status',
  authMiddleware,
  logAccess,
  canAccessPatientProfile,
  (req, res, next) => {
    if (req.user.userType === 'medecin' || req.user.userType === 'admin') {
      return next();
    }
    return res.status(403).json({
      success: false,
      message: 'Seuls les médecins peuvent arrêter un traitement',
      code: 'STOP_TREATMENT_DENIED'
    });
  },
  async (req, res) => {
    try {
      const { status, reason } = req.body;
      
      if (status !== 'stopped') {
        return res.status(400).json({
          success: false,
          message: 'Statut invalide. Utilisez "stopped"'
        });
      }
      
      if (reason && reason.length > 500) {
        return res.status(400).json({
          success: false,
          message: 'La raison ne doit pas dépasser 500 caractères'
        });
      }
      
      const patient = req.patient;
      const treatment = patient.currentTreatments.id(req.params.treatmentId);
      
      if (!treatment) {
        return res.status(404).json({
          success: false,
          message: 'Traitement introuvable',
          code: 'TREATMENT_NOT_FOUND'
        });
      }
      
      if (treatment.active === false) {
        return res.status(400).json({
          success: false,
          message: 'Ce traitement est déjà arrêté'
        });
      }
      
      treatment.active = false;
      treatment.statusReason = reason ? reason.trim() : 'Arrêt prématuré par le médecin';
      treatment.endDate = new Date();
      
      await patient.save();
      
      console.log(`✅ Traitement ${req.params.treatmentId} arrêté`);
      
      res.json({
        success: true,
        message: 'Traitement arrêté avec succès',
        data: {
          _id: treatment._id,
          active: treatment.active,
          statusReason: treatment.statusReason,
          endDate: treatment.endDate
        }
      });
      
    } catch (err) {
      console.error('❌ Erreur arrêt traitement:', err);
      res.status(500).json({
        success: false,
        message: 'Erreur serveur lors de l\'arrêt du traitement',
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
      });
    }
  }
);

/**
 * @route   PATCH /api/patients/:id/treatments/:treatmentId/extend
 * @desc    Prolonger un traitement
 * @access  Private (Médecin, Admin)
 */
router.patch('/:id/treatments/:treatmentId/extend',
  authMiddleware,
  logAccess,
  canAccessPatientProfile,
  (req, res, next) => {
    if (req.user.userType === 'medecin' || req.user.userType === 'admin') {
      return next();
    }
    return res.status(403).json({
      success: false,
      message: 'Seuls les médecins peuvent prolonger un traitement',
      code: 'EXTEND_TREATMENT_DENIED'
    });
  },
  async (req, res) => {
    try {
      const { newEndDate, reason } = req.body;
      
      if (!newEndDate) {
        return res.status(400).json({
          success: false,
          message: 'La nouvelle date de fin est requise'
        });
      }
      
      const endDate = new Date(newEndDate);
      if (isNaN(endDate.getTime())) {
        return res.status(400).json({
          success: false,
          message: 'Date de fin invalide'
        });
      }
      
      if (reason && reason.length > 500) {
        return res.status(400).json({
          success: false,
          message: 'La raison ne doit pas dépasser 500 caractères'
        });
      }
      
      const patient = req.patient;
      const treatment = patient.currentTreatments.id(req.params.treatmentId);
      
      if (!treatment) {
        return res.status(404).json({
          success: false,
          message: 'Traitement introuvable',
          code: 'TREATMENT_NOT_FOUND'
        });
      }
      
      if (treatment.active === false) {
        return res.status(400).json({
          success: false,
          message: 'Impossible de prolonger un traitement arrêté'
        });
      }
      
      if (treatment.endDate && endDate <= new Date(treatment.endDate)) {
        return res.status(400).json({
          success: false,
          message: 'La nouvelle date doit être après la date actuelle'
        });
      }
      
      treatment.extensions.push({
        previousEndDate: treatment.endDate,
        newEndDate: endDate,
        reason: reason ? reason.trim() : 'Prolongation du traitement',
        extendedBy: req.user.id,
        date: new Date()
      });
      
      treatment.endDate = endDate;
      
      await patient.save();
      
      console.log(`✅ Traitement ${req.params.treatmentId} prolongé jusqu'au ${endDate.toLocaleDateString('fr-FR')}`);
      
      res.json({
        success: true,
        message: 'Traitement prolongé avec succès',
        data: {
          _id: treatment._id,
          endDate: treatment.endDate,
          extensions: treatment.extensions
        }
      });
      
    } catch (err) {
      console.error('❌ Erreur prolongation traitement:', err);
      res.status(500).json({
        success: false,
        message: 'Erreur serveur lors de la prolongation',
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
      });
    }
  }
);

module.exports = router;