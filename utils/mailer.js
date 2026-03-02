// utils/mailer.js
// Configuration nodemailer pour l'envoi d'emails via Gmail SMTP
const nodemailer = require('nodemailer');

// ─── Création du transporteur Gmail ──────────────────────────────────────────
const transporter = nodemailer.createTransport({
  host: process.env.MAIL_HOST,       // smtp.gmail.com
  port: parseInt(process.env.MAIL_PORT) || 587,
  secure: false,                     // false pour port 587 (STARTTLS)
  auth: {
    user: process.env.MAIL_USER,     // noreply.karangue@gmail.com
    pass: process.env.MAIL_PASS,     // mot de passe d'application 16 caractères
  },
});

// ─── Vérification de la connexion au démarrage ────────────────────────────────
transporter.verify((error) => {
  if (error) {
    console.error('❌ Erreur configuration email:', error.message);
  } else {
    console.log('✅ Serveur email prêt à envoyer des messages');
  }
});

// ─── Template de base pour tous les emails ───────────────────────────────────
const baseTemplate = (title, content) => `
<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
</head>
<body style="
  margin: 0;
  padding: 0;
  font-family: 'Inter', Arial, sans-serif;
  background-color: #F1F5F9;
">
  <div style="max-width: 600px; margin: 40px auto; padding: 0 20px;">
    
    <!-- En-tête -->
    <div style="
      background: linear-gradient(135deg, #1E293B 0%, #0F172A 100%);
      border-radius: 12px 12px 0 0;
      padding: 30px;
      text-align: center;
    ">
      <h1 style="
        color: #FFFFFF;
        margin: 0;
        font-size: 24px;
        font-weight: 700;
        letter-spacing: -0.5px;
      ">
        ❤️ KARANGUE
      </h1>
      <p style="
        color: #94A3B8;
        margin: 8px 0 0;
        font-size: 14px;
      ">Plateforme de Télémédecine</p>
    </div>

    <!-- Corps -->
    <div style="
      background: #FFFFFF;
      padding: 40px 30px;
      border-left: 1px solid #E2E8F0;
      border-right: 1px solid #E2E8F0;
    ">
      ${content}
    </div>

    <!-- Pied de page -->
    <div style="
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-radius: 0 0 12px 12px;
      padding: 20px 30px;
      text-align: center;
    ">
      <p style="
        color: #94A3B8;
        font-size: 12px;
        margin: 0;
        line-height: 1.6;
      ">
        Cet email a été envoyé automatiquement par KARANGUE Télémédecine.<br>
        Si vous n'êtes pas à l'origine de cette demande, ignorez cet email.<br><br>
        © ${new Date().getFullYear()} KARANGUE Télémédecine — Tous droits réservés
      </p>
    </div>

  </div>
</body>
</html>
`;

// ─── EMAIL 1 : Vérification du compte à l'inscription ────────────────────────
const sendVerificationEmail = async (to, firstname, token) => {
  const verifyUrl = `${process.env.FRONTEND_URL}/verify-email?token=${token}`;

  const content = `
    <h2 style="color: #1E293B; font-size: 22px; margin: 0 0 16px;">
      Bienvenue ${firstname} ! 👋
    </h2>
    <p style="color: #475569; line-height: 1.7; margin: 0 0 24px;">
      Merci de vous être inscrit sur <strong>KARANGUE Télémédecine</strong>. 
      Pour activer votre compte et accéder à la plateforme, veuillez confirmer 
      votre adresse email en cliquant sur le bouton ci-dessous.
    </p>

    <!-- Bouton principal -->
    <div style="text-align: center; margin: 32px 0;">
      <a href="${verifyUrl}" style="
        background: linear-gradient(135deg, #3B82F6 0%, #2563EB 100%);
        color: #FFFFFF;
        padding: 14px 32px;
        border-radius: 8px;
        text-decoration: none;
        font-weight: 600;
        font-size: 16px;
        display: inline-block;
        box-shadow: 0 4px 14px rgba(59, 130, 246, 0.4);
      ">
        ✅ Activer mon compte
      </a>
    </div>

    <!-- Info expiration -->
    <div style="
      background: #FFF7ED;
      border: 1px solid #FED7AA;
      border-radius: 8px;
      padding: 14px 18px;
      margin: 24px 0;
    ">
      <p style="color: #92400E; font-size: 13px; margin: 0;">
        ⏰ <strong>Ce lien expire dans 24 heures.</strong> 
        Si vous ne l'utilisez pas dans ce délai, vous devrez vous réinscrire.
      </p>
    </div>

    <!-- Lien alternatif -->
    <p style="color: #94A3B8; font-size: 12px; margin: 16px 0 0; word-break: break-all;">
      Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br>
      <a href="${verifyUrl}" style="color: #3B82F6;">${verifyUrl}</a>
    </p>
  `;

  return transporter.sendMail({
    from: process.env.MAIL_FROM,
    to,
    subject: '✅ Activez votre compte KARANGUE Télémédecine',
    html: baseTemplate('Activation de compte', content),
  });
};

// ─── EMAIL 2 : Réinitialisation du mot de passe ──────────────────────────────
const sendResetPasswordEmail = async (to, firstname, token) => {
  const resetUrl = `${process.env.FRONTEND_URL}/reset-password?token=${token}`;

  const content = `
    <h2 style="color: #1E293B; font-size: 22px; margin: 0 0 16px;">
      Réinitialisation de mot de passe 🔑
    </h2>
    <p style="color: #475569; line-height: 1.7; margin: 0 0 24px;">
      Bonjour <strong>${firstname}</strong>,<br><br>
      Nous avons reçu une demande de réinitialisation du mot de passe 
      associé à votre compte KARANGUE. Cliquez sur le bouton ci-dessous 
      pour choisir un nouveau mot de passe.
    </p>

    <!-- Bouton principal -->
    <div style="text-align: center; margin: 32px 0;">
      <a href="${resetUrl}" style="
        background: linear-gradient(135deg, #10B981 0%, #059669 100%);
        color: #FFFFFF;
        padding: 14px 32px;
        border-radius: 8px;
        text-decoration: none;
        font-weight: 600;
        font-size: 16px;
        display: inline-block;
        box-shadow: 0 4px 14px rgba(16, 185, 129, 0.4);
      ">
        🔑 Réinitialiser mon mot de passe
      </a>
    </div>

    <!-- Info expiration -->
    <div style="
      background: #FFF7ED;
      border: 1px solid #FED7AA;
      border-radius: 8px;
      padding: 14px 18px;
      margin: 24px 0;
    ">
      <p style="color: #92400E; font-size: 13px; margin: 0;">
        ⏰ <strong>Ce lien expire dans 1 heure.</strong> 
        Après ce délai, vous devrez faire une nouvelle demande.
      </p>
    </div>

    <!-- Avertissement sécurité -->
    <div style="
      background: #FEF2F2;
      border: 1px solid #FECACA;
      border-radius: 8px;
      padding: 14px 18px;
      margin: 16px 0;
    ">
      <p style="color: #991B1B; font-size: 13px; margin: 0;">
        🔒 <strong>Si vous n'avez pas demandé cette réinitialisation</strong>, 
        ignorez cet email. Votre mot de passe actuel reste inchangé.
      </p>
    </div>

    <!-- Lien alternatif -->
    <p style="color: #94A3B8; font-size: 12px; margin: 16px 0 0; word-break: break-all;">
      Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br>
      <a href="${resetUrl}" style="color: #3B82F6;">${resetUrl}</a>
    </p>
  `;

  return transporter.sendMail({
    from: process.env.MAIL_FROM,
    to,
    subject: '🔑 Réinitialisation de votre mot de passe KARANGUE',
    html: baseTemplate('Réinitialisation de mot de passe', content),
  });
};

// ─── EMAIL 3 : Confirmation après réinitialisation réussie ───────────────────
const sendPasswordChangedEmail = async (to, firstname) => {
  const content = `
    <h2 style="color: #1E293B; font-size: 22px; margin: 0 0 16px;">
      Mot de passe modifié ✅
    </h2>
    <p style="color: #475569; line-height: 1.7; margin: 0 0 24px;">
      Bonjour <strong>${firstname}</strong>,<br><br>
      Votre mot de passe KARANGUE a été modifié avec succès le 
      <strong>${new Date().toLocaleString('fr-FR')}</strong>.
    </p>

    <div style="
      background: #F0FDF4;
      border: 1px solid #BBF7D0;
      border-radius: 8px;
      padding: 14px 18px;
      margin: 24px 0;
    ">
      <p style="color: #15803D; font-size: 13px; margin: 0;">
        ✅ Si c'est bien vous qui avez effectué ce changement, 
        vous pouvez ignorer cet email.
      </p>
    </div>

    <div style="
      background: #FEF2F2;
      border: 1px solid #FECACA;
      border-radius: 8px;
      padding: 14px 18px;
    ">
      <p style="color: #991B1B; font-size: 13px; margin: 0;">
        🚨 <strong>Si vous n'êtes pas à l'origine de ce changement</strong>, 
        contactez immédiatement l'administrateur de la plateforme.
      </p>
    </div>
  `;

  return transporter.sendMail({
    from: process.env.MAIL_FROM,
    to,
    subject: '✅ Votre mot de passe KARANGUE a été modifié',
    html: baseTemplate('Mot de passe modifié', content),
  });
};

module.exports = {
  sendVerificationEmail,
  sendResetPasswordEmail,
  sendPasswordChangedEmail,
};