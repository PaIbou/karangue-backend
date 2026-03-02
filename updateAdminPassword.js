// updateAdminPassword.js
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const dotenv = require('dotenv');
const User = require('./models/User'); // Assurez-vous que le chemin est correct

// Charge les variables d'environnement
dotenv.config();

// Les informations de votre compte administrateur
const adminEmail = 'kanteibrahima210@gmail.com'; // L'email de votre compte administrateur
const newPassword = 'Talibebamba1998@'; // Le mot de passe en clair que vous souhaitez

const updatePassword = async () => {
  try {
    // Connexion à la base de données
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('Connecté à la base de données.');

    // Recherche de l'utilisateur administrateur
    const adminUser = await User.findOne({ email: adminEmail });
    if (!adminUser) {
      console.error('Erreur : Compte administrateur non trouvé.');
      return;
    }

    // Hache le nouveau mot de passe
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(newPassword, salt);
    
    console.log(`Mot de passe haché par bcryptjs : ${hashedPassword}`);

    // Met à jour le mot de passe dans la base de données
    adminUser.password = hashedPassword;
    await adminUser.save();

    console.log('Mot de passe de l\'administrateur mis à jour avec succès.');
    
  } catch (err) {
    console.error('Erreur lors de la mise à jour du mot de passe :', err);
  } finally {
    // Ferme la connexion
    mongoose.connection.close();
  }
};

updatePassword();