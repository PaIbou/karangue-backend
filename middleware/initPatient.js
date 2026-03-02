// middleware/initPatient.js
const Patient = require('../models/Patient');

const initPatient = async (req, res, next) => {
  try {
    // Vérifier si l'utilisateur a déjà un profil patient
    const existingPatient = await Patient.findOne({ user: req.user.id });
    
    if (!existingPatient && req.user.userType === 'patient') {
      // Créer automatiquement un profil patient pour les utilisateurs patients
      const newPatient = new Patient({
        user: req.user.id,
        gender: req.user.gender || 'prefer-not-to-say'
      });
      
      await newPatient.save();
    }
    
    next();
  } catch (err) {
    console.error('Erreur initialisation patient:', err);
    next();
  }
};

module.exports = initPatient;