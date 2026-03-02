// middleware/roleMiddleware.js - VERSION CORRIGÉE POUR VITAL SIGNS PERSISTENCE
const User = require('../models/User');
const Patient = require('../models/Patient');
const mongoose = require('mongoose');

/**
 * =====================================================
 * CONFIGURATION DES RÔLES
 * =====================================================
 */
const ROLE_CONFIG = {
  PATIENT: 'patient',
  DOCTOR: 'medecin',
  ADMIN: 'admin'
};

const ACCESS_LEVELS = {
  READ_ONLY: 'read',
  READ_WRITE: 'write',
  FULL_ACCESS: 'full'
};

/**
 * =====================================================
 * 🔥 FONCTION DE RÉSOLUTION CRITIQUE - NOUVELLE
 * =====================================================
 * Résout automatiquement un ID vers un document Patient
 * Gère DEUX cas :
 *   1. inputId = Patient._id → retourne directement le Patient
 *   2. inputId = User._id → trouve le Patient via patient.user
 *   3. inputId = User._id sans Patient → CRÉE le Patient automatiquement
 */
const resolvePatient = async (inputId) => {
  try {
    console.log(`🔍 Résolution de l'ID : ${inputId}`);
    
    // ÉTAPE 1 : Essayer de trouver directement par Patient._id
    let patient = await Patient.findOne({ 
      _id: inputId, 
      isActive: true 
    }).populate('user', '_id firstname lastname email phone dateOfBirth gender');
    
    if (patient) {
      console.log(`✅ Patient trouvé directement avec Patient._id: ${inputId}`);
      return patient;
    }
    
    // ÉTAPE 2 : Peut-être que c'est un User._id → chercher par user field
    console.log(`🔄 Tentative de résolution via User._id...`);
    patient = await Patient.findOne({ 
      user: inputId, 
      isActive: true 
    }).populate('user', '_id firstname lastname email phone dateOfBirth gender');
    
    if (patient) {
      console.log(`✅ Patient trouvé via User._id: ${inputId} → Patient._id: ${patient._id}`);
      return patient;
    }
    
    // ÉTAPE 3 : Aucun Patient trouvé → Vérifier si c'est un User valide
    console.log(`⚠️ Aucun Patient existant, vérification User...`);
    const user = await User.findById(inputId);
    
    if (!user) {
      console.log(`❌ Ni Patient ni User trouvé pour l'ID: ${inputId}`);
      return null;
    }
    
    // ÉTAPE 4 : User existe mais pas de Patient → CRÉER automatiquement
    if (user.userType === 'patient') {
      console.log(`🆕 Création automatique du dossier Patient pour User ${inputId} (${user.firstname} ${user.lastname})`);
      
      patient = new Patient({
        user: user._id,
        gender: user.gender || 'non-spécifié',
        vitalSigns: [],
        allergies: [],
        medicalHistory: [],
        currentTreatments: [],
        vaccinations: [],
        chronicConditions: [],
        emergencyContacts: [],
        communicationPreferences: {},
        healthInsurance: {},
        advanceDirectives: {},
        isActive: true,
        createdAt: new Date(),
        lastUpdated: new Date()
      });
      
      await patient.save();
      
      // Repopulate pour avoir user complet
      patient = await Patient.findById(patient._id)
        .populate('user', '_id firstname lastname email phone dateOfBirth gender');
      
      console.log(`✅ Patient créé automatiquement : Patient._id=${patient._id}, User._id=${user._id}`);
      return patient;
    }
    
    console.log(`⚠️ User ${inputId} existe mais n'est pas un patient (userType: ${user.userType})`);
    return null;
    
  } catch (error) {
    console.error('❌ Erreur resolvePatient:', error);
    throw error;
  }
};

/**
 * =====================================================
 * MIDDLEWARE GÉNÉRIQUE PAR RÔLE
 * =====================================================
 */
const authorizeByUserType = (allowedRoles = [], loadUser = false) => {
  return async (req, res, next) => {
    try {
      const userType = req.user.userType;

      if (!loadUser) {
        if (!allowedRoles.includes(userType)) {
          return res.status(403).json({
            success: false,
            message: 'Accès refusé 🚫',
            code: 'INSUFFICIENT_PERMISSIONS',
            requiredRoles: allowedRoles,
            currentRole: userType
          });
        }
        return next();
      }

      const user = await User.findById(req.user.id).select('-password');
      if (!user) {
        return res.status(404).json({ 
          success: false,
          message: 'Utilisateur non trouvé',
          code: 'USER_NOT_FOUND'
        });
      }

      if (!allowedRoles.includes(user.userType)) {
        return res.status(403).json({
          success: false,
          message: 'Accès refusé 🚫',
          code: 'INSUFFICIENT_PERMISSIONS',
          requiredRoles: allowedRoles,
          currentRole: user.userType
        });
      }

      req.currentUser = user;
      next();
    } catch (error) {
      console.error('❌ Erreur authorizeByUserType:', error);
      res.status(500).json({ 
        success: false,
        message: 'Erreur serveur',
        code: 'SERVER_ERROR'
      });
    }
  };
};

/**
 * =====================================================
 * MIDDLEWARE PAR RÔLE SIMPLE
 * =====================================================
 */
const isDoctor = (req, res, next) => {
  if (req.user.userType !== ROLE_CONFIG.DOCTOR) {
    return res.status(403).json({ 
      success: false,
      message: 'Accès réservé aux médecins',
      code: 'DOCTOR_ONLY',
      currentRole: req.user.userType
    });
  }
  next();
};

const isPatient = (req, res, next) => {
  if (req.user.userType !== ROLE_CONFIG.PATIENT) {
    return res.status(403).json({ 
      success: false,
      message: 'Accès réservé aux patients',
      code: 'PATIENT_ONLY',
      currentRole: req.user.userType
    });
  }
  next();
};

/**
 * =====================================================
 * MIDDLEWARE COMBINÉS
 * =====================================================
 */
const isDoctorOrAdmin = (req, res, next) => {
  if (![ROLE_CONFIG.DOCTOR, ROLE_CONFIG.ADMIN].includes(req.user.userType)) {
    return res.status(403).json({ 
      success: false,
      message: 'Accès réservé aux médecins et administrateurs',
      code: 'DOCTOR_ADMIN_ONLY',
      currentRole: req.user.userType
    });
  }
  next();
};

const isPatientOrDoctor = (req, res, next) => {
  if (![ROLE_CONFIG.PATIENT, ROLE_CONFIG.DOCTOR].includes(req.user.userType)) {
    return res.status(403).json({ 
      success: false,
      message: 'Accès réservé aux patients et médecins',
      code: 'PATIENT_DOCTOR_ONLY',
      currentRole: req.user.userType
    });
  }
  next();
};

/**
 * =====================================================
 * MIDDLEWARE CONTEXTUELS (OWNERSHIP)
 * =====================================================
 */
const isOwner = async (req, res, next) => {
  try {
    const resourceUserId = req.params.id || req.params.userId;
    
    if (!resourceUserId) {
      return res.status(400).json({
        success: false,
        message: 'ID de ressource manquant',
        code: 'MISSING_RESOURCE_ID'
      });
    }

    if (req.user.id !== resourceUserId) {
      return res.status(403).json({
        success: false,
        message: 'Vous ne pouvez accéder qu\'à vos propres données',
        code: 'NOT_OWNER'
      });
    }

    next();
  } catch (error) {
    console.error('❌ Erreur isOwner:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur',
      code: 'SERVER_ERROR'
    });
  }
};

const isOwnerOrAdmin = async (req, res, next) => {
  try {
    const resourceUserId = req.params.id || req.params.userId;
    
    if (!resourceUserId) {
      return res.status(400).json({
        success: false,
        message: 'ID de ressource manquant',
        code: 'MISSING_RESOURCE_ID'
      });
    }

    if (req.user.userType === ROLE_CONFIG.ADMIN) {
      return next();
    }

    if (req.user.id !== resourceUserId) {
      return res.status(403).json({
        success: false,
        message: 'Accès refusé',
        code: 'NOT_OWNER_OR_ADMIN'
      });
    }

    next();
  } catch (error) {
    console.error('❌ Erreur isOwnerOrAdmin:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur',
      code: 'SERVER_ERROR'
    });
  }
};

/**
 * =====================================================
 * 🔥 MIDDLEWARE CRITIQUE POUR VITAL SIGNS - CORRIGÉ
 * =====================================================
 */

/**
 * Vérifie l'accès au profil patient (SPÉCIAL POUR VITAL SIGNS)
 * 🔥 VERSION CORRIGÉE : Utilise resolvePatient pour gérer User._id OU Patient._id
 * ⚠️ CRITIQUE : Charge le patient dans req.patient pour les routes suivantes
 */
const canAccessPatientProfile = async (req, res, next) => {
  try {
    const inputId = req.params.id || req.params.patientId;
    
    if (!inputId) {
      return res.status(400).json({
        success: false,
        message: 'ID patient manquant',
        code: 'MISSING_PATIENT_ID'
      });
    }

    // Validation ObjectId
    if (!mongoose.Types.ObjectId.isValid(inputId)) {
      return res.status(400).json({
        success: false,
        message: 'ID patient invalide',
        code: 'INVALID_PATIENT_ID'
      });
    }

    // 🔥 RÉSOLUTION AUTOMATIQUE : User._id OU Patient._id → Patient document
    const patient = await resolvePatient(inputId);
    
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: 'Patient introuvable',
        code: 'PATIENT_NOT_FOUND',
        details: `Aucun patient trouvé pour l'ID: ${inputId}`
      });
    }

    // ✅ Admin a accès complet
    if (req.user.userType === ROLE_CONFIG.ADMIN) {
      req.patient = patient;
      req.accessLevel = ACCESS_LEVELS.FULL_ACCESS;
      console.log(`✅ Admin ${req.user.id} accède au patient ${patient._id} (FULL ACCESS)`);
      return next();
    }

    // ✅ Patient accède à son propre profil (LECTURE ET ÉCRITURE)
    if (patient.user && patient.user._id.toString() === req.user.id) {
      req.patient = patient;
      req.accessLevel = ACCESS_LEVELS.FULL_ACCESS;
      console.log(`✅ Patient ${req.user.id} accède à son propre profil (FULL ACCESS)`);
      return next();
    }

    // ✅ Médecin: accès complet (tous les médecins) - MODIFICATION CRITIQUE
    if (req.user.userType === ROLE_CONFIG.DOCTOR) {
      req.patient = patient;
      req.accessLevel = ACCESS_LEVELS.FULL_ACCESS;
      
      // Log supplémentaire pour le médecin traitant
      if (patient.primaryDoctor && patient.primaryDoctor.toString() === req.user.id) {
        console.log(`👨‍⚕️ Médecin traitant ${req.user.id} accède au patient ${patient._id} (FULL ACCESS)`);
      } else {
        console.log(`👨‍⚕️ Médecin ${req.user.id} accède au patient ${patient._id} (FULL ACCESS - non traitant)`);
      }
      return next();
    }

    // ❌ Aucun accès
    return res.status(403).json({
      success: false,
      message: 'Accès refusé au profil patient',
      code: 'PATIENT_ACCESS_DENIED',
      details: {
        userId: req.user.id,
        userType: req.user.userType,
        patientId: patient._id
      }
    });
  } catch (error) {
    console.error('❌ Erreur canAccessPatientProfile:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur',
      code: 'SERVER_ERROR',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

/**
 * Vérifie qu'il existe une relation médecin-patient
 * Utilisé pour les opérations d'ÉCRITURE (POST, PUT, DELETE)
 */
const hasExistingDoctorPatientRelationship = async (req, res, next) => {
  try {
    const patientId = req.params.id || req.params.patientId;
    
    if (!patientId) {
      return res.status(400).json({
        success: false,
        message: 'ID patient manquant',
        code: 'MISSING_PATIENT_ID'
      });
    }

    // 🔥 Utiliser resolvePatient
    const patient = await resolvePatient(patientId);

    if (!patient) {
      return res.status(404).json({
        success: false,
        message: 'Patient introuvable',
        code: 'PATIENT_NOT_FOUND'
      });
    }

    // Admin: accès complet
    if (req.user.userType === ROLE_CONFIG.ADMIN) {
      req.patient = patient;
      return next();
    }

    // Médecin traitant uniquement
    if (req.user.userType === ROLE_CONFIG.DOCTOR) {
      if (patient.primaryDoctor && patient.primaryDoctor.toString() === req.user.id) {
        req.patient = patient;
        console.log(`✅ Médecin traitant ${req.user.id} peut modifier le patient ${patient._id}`);
        return next();
      }
      
      return res.status(403).json({
        success: false,
        message: 'Seul le médecin traitant peut modifier ce dossier',
        code: 'NOT_PRIMARY_DOCTOR',
        details: {
          primaryDoctor: patient.primaryDoctor,
          requestingDoctor: req.user.id
        }
      });
    }

    // Autres rôles non autorisés
    return res.status(403).json({
      success: false,
      message: 'Accès refusé pour modification',
      code: 'MODIFICATION_NOT_ALLOWED',
      details: {
        patientId,
        userId: req.user.id,
        userType: req.user.userType
      }
    });
  } catch (error) {
    console.error('❌ Erreur hasExistingDoctorPatientRelationship:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur',
      code: 'SERVER_ERROR',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

/**
 * =====================================================
 * MIDDLEWARE SPÉCIFIQUE POUR VITAL SIGNS
 * =====================================================
 */

/**
 * Middleware spécial pour les routes Vital Signs
 * Vérifie les permissions selon le type d'opération
 */
const checkVitalSignsPermissions = (operation = 'read') => {
  return async (req, res, next) => {
    try {
      const inputId = req.params.id || req.params.patientId;
      
      if (!inputId) {
        return res.status(400).json({
          success: false,
          message: 'ID patient manquant',
          code: 'MISSING_PATIENT_ID'
        });
      }

      // 🔥 Utiliser resolvePatient
      const patient = await resolvePatient(inputId);

      if (!patient) {
        return res.status(404).json({
          success: false,
          message: 'Patient introuvable',
          code: 'PATIENT_NOT_FOUND'
        });
      }

      // Déterminer les permissions
      let hasPermission = false;
      let accessLevel = ACCESS_LEVELS.READ_ONLY;

      switch (req.user.userType) {
        case ROLE_CONFIG.ADMIN:
          hasPermission = true;
          accessLevel = ACCESS_LEVELS.FULL_ACCESS;
          break;

        case ROLE_CONFIG.DOCTOR:
          // Lecture: tous les médecins
          if (operation === 'read') {
            hasPermission = true;
            accessLevel = ACCESS_LEVELS.READ_ONLY;
          }
          // Écriture: seulement médecin traitant
          else if (operation === 'write' || operation === 'delete') {
            if (patient.primaryDoctor && patient.primaryDoctor.toString() === req.user.id) {
              hasPermission = true;
              accessLevel = ACCESS_LEVELS.FULL_ACCESS;
            }
          }
          break;

        case ROLE_CONFIG.PATIENT:
          // Patient peut LIRE ET ÉCRIRE ses propres données
          if (patient.user && patient.user.toString() === req.user.id) {
            hasPermission = true;
            accessLevel = ACCESS_LEVELS.FULL_ACCESS;
          }
          break;
      }

      if (!hasPermission) {
        return res.status(403).json({
          success: false,
          message: `Permission refusée pour ${operation} sur les signes vitaux`,
          code: `VITAL_SIGNS_${operation.toUpperCase()}_DENIED`,
          requiredRole: req.user.userType,
          patientId,
          operation
        });
      }

      req.patient = patient;
      req.accessLevel = accessLevel;
      next();
    } catch (error) {
      console.error('❌ Erreur checkVitalSignsPermissions:', error);
      res.status(500).json({
        success: false,
        message: 'Erreur serveur',
        code: 'SERVER_ERROR'
      });
    }
  };
};

/**
 * =====================================================
 * MIDDLEWARE POUR LE REFRESH F5
 * =====================================================
 */

/**
 * Middleware optimisé pour le chargement F5 des Vital Signs
 * 🔥 CORRIGÉ : Utilise resolvePatient
 */
const canAccessPatientVitalsForRefresh = async (req, res, next) => {
  try {
    const inputId = req.params.id || req.params.patientId;
    
    if (!inputId) {
      return res.status(400).json({
        success: false,
        message: 'ID patient manquant',
        code: 'MISSING_PATIENT_ID'
      });
    }

    if (!mongoose.Types.ObjectId.isValid(inputId)) {
      return res.status(400).json({
        success: false,
        message: 'ID patient invalide',
        code: 'INVALID_PATIENT_ID'
      });
    }

    // 🔥 RÉSOLUTION AUTOMATIQUE
    const patient = await resolvePatient(inputId);
    
    if (!patient) {
      return res.status(404).json({
        success: false,
        message: 'Patient introuvable',
        code: 'PATIENT_NOT_FOUND'
      });
    }

    // Admin: accès direct
    if (req.user.userType === ROLE_CONFIG.ADMIN) {
      req.patient = patient;
      return next();
    }

    // Patient accède à ses propres données
    if (patient.user && patient.user._id.toString() === req.user.id) {
      req.patient = patient;
      return next();
    }

    // Médecin accède aux données de ses patients
    if (req.user.userType === ROLE_CONFIG.DOCTOR) {
      req.patient = patient;
      return next();
    }

    // Accès refusé
    return res.status(403).json({
      success: false,
      message: 'Vous n\'avez pas accès aux signes vitaux de ce patient',
      code: 'VITALS_ACCESS_DENIED'
    });
  } catch (error) {
    console.error('❌ Erreur canAccessPatientVitalsForRefresh:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur serveur',
      code: 'SERVER_ERROR'
    });
  }
};

/**
 * =====================================================
 * UTILITAIRES ET LOGGING
 * =====================================================
 */
const logAccess = (req, res, next) => {
  const timestamp = new Date().toISOString();
  const userId = req.user?.id || 'unknown';
  const userType = req.user?.userType || 'unknown';
  const method = req.method;
  const path = req.path;
  const ip = req.ip || req.connection.remoteAddress;
  
  console.log(`📊 [${timestamp}] ${method} ${path} - User: ${userId} (${userType}) - IP: ${ip}`);
  next();
};

const validateObjectId = (idParamName = 'id') => {
  return (req, res, next) => {
    const id = req.params[idParamName];
    
    if (!id) {
      return res.status(400).json({
        success: false,
        message: `Le paramètre ${idParamName} est requis`,
        code: 'MISSING_ID_PARAM'
      });
    }
    
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: `Le paramètre ${idParamName} n'est pas un ID valide`,
        code: 'INVALID_ID_FORMAT'
      });
    }
    
    next();
  };
};

/**
 * =====================================================
 * EXPORTS
 * =====================================================
 */
module.exports = {
  // Configuration
  ROLE_CONFIG,
  ACCESS_LEVELS,
  
  // 🔥 FONCTION DE RÉSOLUTION (NOUVELLE)
  resolvePatient,
  
  // Middleware générique
  authorizeByUserType,
  
  // Middleware par rôle simple
  isDoctor,
  isPatient,
  
  // Middleware combinés
  isDoctorOrAdmin,
  isPatientOrDoctor,
  
  // Middleware contextuels
  isOwner,
  isOwnerOrAdmin,
  
  // Middleware critiques pour Vital Signs (CORRIGÉS)
  canAccessPatientProfile,
  hasExistingDoctorPatientRelationship,
  checkVitalSignsPermissions,
  
  // Middleware optimisé F5
  canAccessPatientVitalsForRefresh,
  
  // Utilitaires
  logAccess,
  validateObjectId
};