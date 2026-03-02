// routes/auth.js
const express  = require('express');
const bcrypt   = require('bcryptjs');
const jwt      = require('jsonwebtoken');
const crypto   = require('crypto');
const User     = require('../models/User');
const {
  sendVerificationEmail,
  sendResetPasswordEmail,
  sendPasswordChangedEmail,
} = require('../utils/mailer');

const router = express.Router();

// ─── Inscription ──────────────────────────────────────────────────────────────
router.post('/register', async (req, res) => {
  const { firstname, lastname, email, password, userType, speciality } = req.body;
  try {
    let user = await User.findOne({ email });
    if (user) return res.status(400).json({ msg: "L'utilisateur existe déjà" });

    // Générer un token de vérification sécurisé
    const verificationToken = crypto.randomBytes(32).toString('hex');
    const verificationTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24h

    user = new User({
      firstname, lastname, email, password, userType,
      speciality: userType === 'medecin' ? speciality : undefined,
      emailVerified: false,
      verificationToken,
      verificationTokenExpiry,
    });

    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(password, salt);
    await user.save();

    // Envoyer l'email de vérification
    try {
      await sendVerificationEmail(email, firstname, verificationToken);
      console.log(`📧 Email de vérification envoyé à ${email}`);
    } catch (mailErr) {
      console.error('❌ Erreur envoi email vérification:', mailErr.message);
      // On ne bloque pas l'inscription si l'email échoue
    }

    res.status(201).json({
      msg: `Inscription réussie ! Un email de vérification a été envoyé à ${email}. Vérifiez votre boîte mail pour activer votre compte.`,
      emailSent: true,
    });

  } catch (err) {
    console.error(err.message);
    res.status(500).send('Erreur serveur');
  }
});

// ─── Vérification email ───────────────────────────────────────────────────────
router.get('/verify-email', async (req, res) => {
  const { token } = req.query;

  try {
    if (!token) {
      return res.status(400).json({ msg: 'Token de vérification manquant' });
    }

    const user = await User.findOne({
      verificationToken: token,
      verificationTokenExpiry: { $gt: new Date() }, // token non expiré
    });

    if (!user) {
      return res.status(400).json({
        msg: 'Lien de vérification invalide ou expiré. Veuillez vous réinscrire.',
      });
    }

    // Activer le compte
    user.emailVerified         = true;
    user.verificationToken     = null;
    user.verificationTokenExpiry = null;
    await user.save();

    console.log(`✅ Compte vérifié : ${user.email}`);

    res.json({ msg: 'Votre email a été vérifié avec succès ! Vous pouvez maintenant vous connecter.' });

  } catch (err) {
    console.error(err.message);
    res.status(500).send('Erreur serveur');
  }
});

// ─── Connexion ────────────────────────────────────────────────────────────────
router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  try {
    const user = await User.findOne({ email });
    if (!user) return res.status(400).json({ msg: 'Identifiants invalides' });

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ msg: 'Identifiants invalides' });

    // ✅ Bloquer les comptes suspendus
    if (user.suspended) {
      return res.status(403).json({
        msg: "Votre compte a été suspendu. Veuillez contacter l'administrateur.",
        code: 'ACCOUNT_SUSPENDED',
      });
    }

    // ✅ Bloquer les comptes non vérifiés
    if (!user.emailVerified) {
      return res.status(403).json({
        msg: 'Votre compte n\'est pas encore activé. Vérifiez votre boîte email et cliquez sur le lien d\'activation.',
        code: 'EMAIL_NOT_VERIFIED',
      });
    }

    const payload = { user: { id: user.id, userType: user.userType } };
    jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '1h' }, (err, token) => {
      if (err) throw err;
      res.json({ token, userType: user.userType });
    });

  } catch (err) {
    console.error(err.message);
    res.status(500).send('Erreur serveur');
  }
});

// ─── Mot de passe oublié ──────────────────────────────────────────────────────
router.post('/forgot-password', async (req, res) => {
  const { email } = req.body;

  try {
    if (!email) {
      return res.status(400).json({ msg: 'Veuillez fournir votre adresse email' });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() });

    // Sécurité : toujours répondre la même chose
    // (pour ne pas révéler si un email existe ou non)
    const genericMsg = 'Si un compte existe avec cet email, vous recevrez un lien de réinitialisation sous quelques minutes.';

    if (!user) {
      return res.json({ msg: genericMsg });
    }

    if (!user.emailVerified) {
      return res.json({ msg: genericMsg });
    }

    // Générer un token de reset sécurisé (expire dans 1h)
    const resetToken = crypto.randomBytes(32).toString('hex');
    user.resetToken       = resetToken;
    user.resetTokenExpiry = new Date(Date.now() + 60 * 60 * 1000); // 1h
    await user.save();

    // Envoyer l'email
    try {
      await sendResetPasswordEmail(email, user.firstname, resetToken);
      console.log(`📧 Email de reset envoyé à ${email}`);
    } catch (mailErr) {
      console.error('❌ Erreur envoi email reset:', mailErr.message);
      return res.status(500).json({ msg: 'Erreur lors de l\'envoi de l\'email. Réessayez plus tard.' });
    }

    res.json({ msg: genericMsg });

  } catch (err) {
    console.error(err.message);
    res.status(500).send('Erreur serveur');
  }
});

// ─── Réinitialisation du mot de passe ────────────────────────────────────────
router.post('/reset-password', async (req, res) => {
  const { token, password } = req.body;

  try {
    if (!token || !password) {
      return res.status(400).json({ msg: 'Token et nouveau mot de passe requis' });
    }

    if (password.length < 8) {
      return res.status(400).json({ msg: 'Le mot de passe doit contenir au moins 8 caractères' });
    }

    const user = await User.findOne({
      resetToken: token,
      resetTokenExpiry: { $gt: new Date() }, // token non expiré
    });

    if (!user) {
      return res.status(400).json({
        msg: 'Lien de réinitialisation invalide ou expiré. Veuillez faire une nouvelle demande.',
      });
    }

    // Hasher et sauvegarder le nouveau mot de passe
    const salt = await bcrypt.genSalt(10);
    user.password       = await bcrypt.hash(password, salt);
    user.resetToken     = null;
    user.resetTokenExpiry = null;
    await user.save();

    // Envoyer email de confirmation
    try {
      await sendPasswordChangedEmail(user.email, user.firstname);
    } catch (mailErr) {
      console.error('❌ Erreur email confirmation reset:', mailErr.message);
    }

    console.log(`✅ Mot de passe réinitialisé : ${user.email}`);

    res.json({ msg: 'Votre mot de passe a été réinitialisé avec succès. Vous pouvez maintenant vous connecter.' });

  } catch (err) {
    console.error(err.message);
    res.status(500).send('Erreur serveur');
  }
});

module.exports = router;