// ===== 1. FRONTEND: utils/validation.js =====

/**
 * Utilitaires de validation côté client
 */

// Configuration des domaines suspects (emails temporaires)
const SUSPICIOUS_DOMAINS = [
  '10minutemail.com',
  'tempmail.org',
  'guerrillamail.com',
  'mailinator.com',
  'temp-mail.org',
  'throwaway.email',
  'getnada.com'
];

// Spécialités médicales autorisées
const VALID_SPECIALITIES = [
  'Cardiologie',
  'Dermatologie', 
  'Pédiatrie',
  'Généraliste',
  'Neurologie',
  'Ophtalmologie',
  'Psychiatrie',
  'Radiologie',
  'Urologie',
  'Gynécologie',
  'Orthopédie',
  'Autre'
];

/**
 * Validation de l'email
 * @param {string} email - L'adresse email à valider
 * @param {object} options - Options de validation
 * @returns {object} - Résultat de la validation
 */
export const validateEmail = (email, options = {}) => {
  const { 
    checkSuspiciousDomains = false,
    maxLength = 254 
  } = options;

  // Vérification de base
  if (!email || typeof email !== 'string') {
    return { 
      isValid: false, 
      message: 'L\'adresse email est requise',
      field: 'email'
    };
  }

  const cleanEmail = email.trim();

  // Vérification longueur
  if (cleanEmail.length === 0) {
    return { 
      isValid: false, 
      message: 'L\'adresse email est requise',
      field: 'email'
    };
  }

  if (cleanEmail.length > maxLength) {
    return { 
      isValid: false, 
      message: `L'adresse email est trop longue (max ${maxLength} caractères)`,
      field: 'email'
    };
  }

  // Regex stricte pour validation email (RFC 5322)
  const emailRegex = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
  
  if (!emailRegex.test(cleanEmail)) {
    return { 
      isValid: false, 
      message: 'Format d\'email invalide',
      field: 'email'
    };
  }

  // Vérifications supplémentaires
  const parts = cleanEmail.split('@');
  if (parts.length !== 2 || parts[1].length === 0) {
    return { 
      isValid: false, 
      message: 'Domaine email invalide',
      field: 'email'
    };
  }

  // Vérifier les points consécutifs
  if (cleanEmail.includes('..')) {
    return { 
      isValid: false, 
      message: 'L\'email ne peut pas contenir de points consécutifs',
      field: 'email'
    };
  }

  // Vérifier que l'email ne commence/finit pas par un point
  if (cleanEmail.startsWith('.') || cleanEmail.endsWith('.')) {
    return { 
      isValid: false, 
      message: 'L\'email ne peut pas commencer ou finir par un point',
      field: 'email'
    };
  }

  // Vérification des domaines suspects si activée
  if (checkSuspiciousDomains) {
    const domain = parts[1].toLowerCase();
    if (SUSPICIOUS_DOMAINS.includes(domain)) {
      return { 
        isValid: false, 
        message: 'Veuillez utiliser une adresse email permanente',
        field: 'email'
      };
    }
  }

  return { 
    isValid: true, 
    message: 'Email valide',
    cleanEmail: cleanEmail.toLowerCase(),
    field: 'email'
  };
};

/**
 * Validation du mot de passe
 * @param {string} password - Le mot de passe à valider
 * @param {object} options - Options de validation
 * @returns {object} - Résultat de la validation
 */
export const validatePassword = (password, options = {}) => {
  const { 
    minLength = 6, 
    maxLength = 128,
    requireNumbers = false,
    requireSymbols = false,
    requireUppercase = false 
  } = options;

  if (!password || typeof password !== 'string') {
    return { 
      isValid: false, 
      message: 'Le mot de passe est requis',
      field: 'password'
    };
  }

  if (password.length < minLength) {
    return { 
      isValid: false, 
      message: `Le mot de passe doit contenir au moins ${minLength} caractères`,
      field: 'password'
    };
  }

  if (password.length > maxLength) {
    return { 
      isValid: false, 
      message: `Le mot de passe ne peut pas dépasser ${maxLength} caractères`,
      field: 'password'
    };
  }

  // Vérifications optionnelles selon la politique de sécurité
  if (requireNumbers && !/\d/.test(password)) {
    return { 
      isValid: false, 
      message: 'Le mot de passe doit contenir au moins un chiffre',
      field: 'password'
    };
  }

  if (requireUppercase && !/[A-Z]/.test(password)) {
    return { 
      isValid: false, 
      message: 'Le mot de passe doit contenir au moins une majuscule',
      field: 'password'
    };
  }

  if (requireSymbols && !/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)) {
    return { 
      isValid: false, 
      message: 'Le mot de passe doit contenir au moins un symbole',
      field: 'password'
    };
  }

  return { 
    isValid: true, 
    message: 'Mot de passe valide',
    field: 'password'
  };
};

/**
 * Validation du nom/prénom
 * @param {string} name - Le nom à valider
 * @param {string} fieldName - Nom du champ (pour les messages d'erreur)
 * @param {object} options - Options de validation
 * @returns {object} - Résultat de la validation
 */
export const validateName = (name, fieldName = 'nom', options = {}) => {
  const { minLength = 2, maxLength = 50 } = options;

  if (!name || typeof name !== 'string') {
    return { 
      isValid: false, 
      message: `Le ${fieldName} est requis`,
      field: fieldName.toLowerCase()
    };
  }

  const cleanName = name.trim();

  if (cleanName.length === 0) {
    return { 
      isValid: false, 
      message: `Le ${fieldName} est requis`,
      field: fieldName.toLowerCase()
    };
  }

  if (cleanName.length < minLength) {
    return { 
      isValid: false, 
      message: `Le ${fieldName} doit contenir au moins ${minLength} caractères`,
      field: fieldName.toLowerCase()
    };
  }

  if (cleanName.length > maxLength) {
    return { 
      isValid: false, 
      message: `Le ${fieldName} ne peut pas dépasser ${maxLength} caractères`,
      field: fieldName.toLowerCase()
    };
  }

  // Vérifier que le nom ne contient que des lettres, espaces, tirets et apostrophes
  const nameRegex = /^[a-zA-ZÀ-ÿ\s\-']+$/;
  if (!nameRegex.test(cleanName)) {
    return { 
      isValid: false, 
      message: `Le ${fieldName} ne peut contenir que des lettres, espaces, tirets et apostrophes`,
      field: fieldName.toLowerCase()
    };
  }

  return { 
    isValid: true, 
    message: `${fieldName} valide`,
    cleanName: cleanName,
    field: fieldName.toLowerCase()
  };
};

/**
 * Validation de la spécialité médicale
 * @param {string} speciality - La spécialité à valider
 * @param {boolean} isRequired - Si la spécialité est requise
 * @returns {object} - Résultat de la validation
 */
export const validateSpeciality = (speciality, isRequired = false) => {
  if (!isRequired && (!speciality || speciality.trim() === '')) {
    return { 
      isValid: true, 
      message: 'Spécialité optionnelle',
      field: 'speciality'
    };
  }

  if (isRequired && (!speciality || speciality.trim() === '')) {
    return { 
      isValid: false, 
      message: 'La spécialité est requise pour les médecins',
      field: 'speciality'
    };
  }

  const cleanSpeciality = speciality.trim();

  if (!VALID_SPECIALITIES.includes(cleanSpeciality)) {
    return { 
      isValid: false, 
      message: 'Spécialité non reconnue',
      field: 'speciality'
    };
  }

  return { 
    isValid: true, 
    message: 'Spécialité valide',
    cleanSpeciality: cleanSpeciality,
    field: 'speciality'
  };
};

/**
 * Validation complète du formulaire d'inscription
 * @param {object} formData - Les données du formulaire
 * @param {string} userType - Type d'utilisateur (patient/doctor)
 * @returns {object} - Résultat de la validation
 */
export const validateRegistrationForm = (formData, userType) => {
  const errors = {};
  const cleanData = {};

  // Validation prénom
  const firstnameValidation = validateName(formData.firstname, 'prénom');
  if (!firstnameValidation.isValid) {
    errors.firstname = firstnameValidation.message;
  } else {
    cleanData.firstname = firstnameValidation.cleanName;
  }

  // Validation nom
  const lastnameValidation = validateName(formData.lastname, 'nom');
  if (!lastnameValidation.isValid) {
    errors.lastname = lastnameValidation.message;
  } else {
    cleanData.lastname = lastnameValidation.cleanName;
  }

  // Validation email
  const emailValidation = validateEmail(formData.email, { 
    checkSuspiciousDomains: true 
  });
  if (!emailValidation.isValid) {
    errors.email = emailValidation.message;
  } else {
    cleanData.email = emailValidation.cleanEmail;
  }

  // Validation mot de passe
  const passwordValidation = validatePassword(formData.password);
  if (!passwordValidation.isValid) {
    errors.password = passwordValidation.message;
  }

  // Validation confirmation mot de passe
  if (formData.password !== formData.confirmPassword) {
    errors.confirmPassword = 'Les mots de passe ne correspondent pas';
  }

  // Validation spécialité pour les médecins
  if (userType === 'doctor') {
    const specialityValidation = validateSpeciality(formData.speciality, true);
    if (!specialityValidation.isValid) {
      errors.speciality = specialityValidation.message;
    } else {
      cleanData.speciality = specialityValidation.cleanSpeciality;
    }
  }

  // Validation type d'utilisateur
  if (!['patient', 'doctor'].includes(userType)) {
    errors.userType = 'Type d\'utilisateur invalide';
  } else {
    cleanData.userType = userType === 'doctor' ? 'medecin' : 'patient';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
    cleanData,
    hasErrors: Object.keys(errors).length > 0
  };
};

// Export des constantes utiles
export { VALID_SPECIALITIES, SUSPICIOUS_DOMAINS };

// ===== 2. BACKEND: utils/validators.js =====

const validator = require('validator');

// Configuration
const SUSPICIOUS_DOMAINS = [
  '10minutemail.com',
  'tempmail.org', 
  'guerrillamail.com',
  'mailinator.com',
  'temp-mail.org',
  'throwaway.email',
  'getnada.com'
];

const VALID_SPECIALITIES = [
  'Cardiologie',
  'Dermatologie',
  'Pédiatrie', 
  'Généraliste',
  'Neurologie',
  'Ophtalmologie',
  'Psychiatrie',
  'Radiologie',
  'Urologie',
  'Gynécologie',
  'Orthopédie',
  'Autre'
];

/**
 * Validation email côté serveur
 * @param {string} email - Email à valider
 * @param {object} options - Options de validation
 * @returns {object} - Résultat de validation
 */
const validateEmailServer = (email, options = {}) => {
  const { checkSuspiciousDomains = false } = options;

  if (!email || typeof email !== 'string') {
    return { 
      isValid: false, 
      message: 'Email requis',
      code: 'EMAIL_REQUIRED'
    };
  }

  const cleanEmail = email.trim().toLowerCase();

  if (cleanEmail.length > 254) {
    return { 
      isValid: false, 
      message: 'Email trop long (max 254 caractères)',
      code: 'EMAIL_TOO_LONG'
    };
  }

  if (!validator.isEmail(cleanEmail)) {
    return { 
      isValid: false, 
      message: 'Format email invalide',
      code: 'EMAIL_INVALID_FORMAT'
    };
  }

  // Vérifications supplémentaires
  if (cleanEmail.includes('..') || cleanEmail.startsWith('.') || cleanEmail.endsWith('.')) {
    return { 
      isValid: false, 
      message: 'Format email invalide',
      code: 'EMAIL_INVALID_FORMAT'
    };
  }

  // Vérification domaines suspects
  if (checkSuspiciousDomains) {
    const domain = cleanEmail.split('@')[1];
    if (SUSPICIOUS_DOMAINS.includes(domain)) {
      return { 
        isValid: false, 
        message: 'Domaine email non autorisé',
        code: 'EMAIL_DOMAIN_NOT_ALLOWED'
      };
    }
  }

  return { 
    isValid: true, 
    cleanEmail,
    code: 'EMAIL_VALID'
  };
};

/**
 * Validation complète des données d'inscription côté serveur
 * @param {object} data - Données à valider
 * @returns {object} - Résultat de validation
 */
const validateRegistrationData = (data) => {
  const { firstname, lastname, email, password, userType, speciality } = data;
  const errors = {};
  const cleanData = {};

  // Validation prénom
  if (!firstname || typeof firstname !== 'string' || firstname.trim().length < 2) {
    errors.firstname = 'Prénom invalide (min 2 caractères)';
  } else if (firstname.trim().length > 50) {
    errors.firstname = 'Prénom trop long (max 50 caractères)';
  } else {
    cleanData.firstname = firstname.trim();
  }

  // Validation nom
  if (!lastname || typeof lastname !== 'string' || lastname.trim().length < 2) {
    errors.lastname = 'Nom invalide (min 2 caractères)';
  } else if (lastname.trim().length > 50) {
    errors.lastname = 'Nom trop long (max 50 caractères)';
  } else {
    cleanData.lastname = lastname.trim();
  }

  // Validation email
  const emailValidation = validateEmailServer(email, { checkSuspiciousDomains: true });
  if (!emailValidation.isValid) {
    errors.email = emailValidation.message;
  } else {
    cleanData.email = emailValidation.cleanEmail;
  }

  // Validation mot de passe
  if (!password || typeof password !== 'string' || password.length < 6) {
    errors.password = 'Mot de passe invalide (min 6 caractères)';
  } else if (password.length > 128) {
    errors.password = 'Mot de passe trop long (max 128 caractères)';
  }

  // Validation type utilisateur
  if (!['patient', 'medecin'].includes(userType)) {
    errors.userType = 'Type utilisateur invalide';
  } else {
    cleanData.userType = userType;
  }

  // Validation spécialité
  if (userType === 'medecin') {
    if (!speciality || !VALID_SPECIALITIES.includes(speciality.trim())) {
      errors.speciality = 'Spécialité invalide';
    } else {
      cleanData.speciality = speciality.trim();
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
    cleanData
  };
};

module.exports = {
  validateEmailServer,
  validateRegistrationData,
  VALID_SPECIALITIES,
  SUSPICIOUS_DOMAINS
};

// ===== 3. UTILISATION DANS RegisterPage.js =====

import { 
  validateEmail, 
  validatePassword, 
  validateName,
  validateRegistrationForm,
  VALID_SPECIALITIES 
} from '../utils/validation';

// Dans votre composant RegisterPage, remplacez la validation par :

const handleSubmit = async (e) => {
  e.preventDefault();
  setMessage('');
  setIsLoading(true);

  // Validation complète du formulaire
  const validation = validateRegistrationForm(formData, userType);
  
  if (!validation.isValid) {
    const firstError = Object.values(validation.errors)[0];
    setMessage(`❌ ${firstError}`);
    setIsLoading(false);
    return;
  }

  try {
    const config = {
      headers: {
        'Content-Type': 'application/json',
      },
    };

    // Utiliser les données nettoyées
    const body = {
      ...validation.cleanData,
      password: formData.password, // Le mot de passe n'est pas nettoyé côté client
    };

    console.log('Données envoyées au backend:', body);

    const res = await axios.post('http://localhost:5000/api/auth/register', body, config);
    
    console.log('Inscription réussie:', res.data);
    setMessage('✅ Inscription réussie ! Redirection vers la connexion...');

    setTimeout(() => {
      navigate('/login');
    }, 2000);

  } catch (err) {
    console.error('Erreur complète:', err);
    
    if (err.response?.data?.msg) {
      setMessage(`❌ ${err.response.data.msg}`);
    } else if (err.request) {
      setMessage('❌ Impossible de contacter le serveur');
    } else {
      setMessage(`❌ Erreur: ${err.message}`);
    }
  } finally {
    setIsLoading(false);
  }
};

// Validation en temps réel pour l'email
const handleEmailBlur = (e) => {
  const emailValidation = validateEmail(e.target.value);
  if (!emailValidation.isValid) {
    setEmailError(emailValidation.message);
  } else {
    setEmailError('');
  }
};

// ===== 4. UTILISATION DANS auth.js (BACKEND) =====

const { validateRegistrationData } = require('../utils/validators');

router.post('/register', async (req, res) => {
  try {
    // Validation des données
    const validation = validateRegistrationData(req.body);
    
    if (!validation.isValid) {
      const firstError = Object.values(validation.errors)[0];
      return res.status(400).json({ msg: firstError });
    }

    const { firstname, lastname, email, userType, speciality } = validation.cleanData;
    const { password } = req.body; // Le mot de passe n'est pas dans cleanData

    // Vérifier si l'utilisateur existe déjà
    let user = await User.findOne({ email });
    if (user) {
      return res.status(400).json({ msg: 'Un utilisateur avec cet email existe déjà' });
    }

    // Créer le nouvel utilisateur avec les données nettoyées
    user = new User({
      firstname,
      lastname, 
      email,
      password,
      userType,
      speciality: userType === 'medecin' ? speciality : undefined,
    });

    // Hashage du mot de passe
    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(password, salt);

    await user.save();

    // Génération du token
    const payload = {
      user: {
        id: user.id,
        userType: user.userType,
      },
    };

    jwt.sign(
      payload,
      process.env.JWT_SECRET,
      { expiresIn: '1h' },
      (err, token) => {
        if (err) throw err;
        res.json({ token, userType: user.userType });
      }
    );

  } catch (err) {
    console.error(err.message);
    res.status(500).send('Erreur serveur');
  }
});