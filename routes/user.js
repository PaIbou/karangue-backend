// routes/user.js
const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/authMiddleware');
const User = require('../models/User');

// @route   PUT /api/users/profile
// @desc    Mettre à jour le profil utilisateur
// @access  Private
router.put('/profile', authMiddleware, async (req, res) => {
  try {
    // Extraction des champs mis à jour, y compris les NOUVEAUX CHAMPS
    const { 
      firstname, 
      lastname, 
      email, 
      speciality, 
      address, 
      phone, 
      weight, 
      dateOfBirth, 
      bloodType, 
      medicalHistoryNotes 
    } = req.body;
    
    const userId = req.user.id;

    // Vérifier que l'utilisateur existe
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ msg: 'Utilisateur non trouvé' });
    }

    // Vérifier si l'email est déjà utilisé par un autre utilisateur
    if (email && email !== user.email) {
      const existingUser = await User.findOne({ email });
      if (existingUser) {
        return res.status(400).json({ msg: 'Cet email est déjà utilisé' });
      }
    }

    // Mettre à jour les champs de base
    if (firstname !== undefined) user.firstname = firstname;
    if (lastname !== undefined) user.lastname = lastname;
    if (email !== undefined) user.email = email;
    
    // Mettre à jour les champs spécifiques au Médecin
    if (user.userType === 'medecin' && speciality !== undefined) {
      user.speciality = speciality;
    }
    
    // ====================================================================
    // Mettre à jour les NOUVEAUX champs spécifiques au Patient
    // On permet la mise à jour si l'utilisateur est un patient
    // ====================================================================
    if (user.userType === 'patient') {
      // Les contrôles `!== undefined` permettent de vider un champ en envoyant une chaîne vide ou null
      if (address !== undefined) user.address = address;
      if (phone !== undefined) user.phone = phone;
      if (bloodType !== undefined) user.bloodType = bloodType;
      if (medicalHistoryNotes !== undefined) user.medicalHistoryNotes = medicalHistoryNotes;

      // Pour les champs numériques/date, on vérifie également qu'ils ne sont pas null
      if (weight !== undefined && weight !== null) user.weight = weight;
      if (dateOfBirth !== undefined && dateOfBirth !== null) user.dateOfBirth = dateOfBirth;
    }
    // ====================================================================


    await user.save();

    // Retourner l'utilisateur mis à jour (sans le mot de passe)
    const updatedUser = await User.findById(userId).select('-password');
    res.json({ user: updatedUser });

  } catch (err) {
    console.error(err.message);
    res.status(500).send('Erreur serveur');
  }
});

module.exports = router;