// middleware/authMiddleware.js
const jwt = require('jsonwebtoken');

// Vérifie que l'utilisateur est connecté (via JWT)
function authMiddleware(req, res, next) {
  // Récupère le token dans le header Authorization
  const token = req.header('Authorization')?.split(' ')[1];

  if (!token) {
    return res.status(401).json({ msg: 'Pas de token, accès refusé ❌' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded.user; // contient { id, userType }
    next();
  } catch (err) {
    res.status(401).json({ msg: 'Token invalide ❌' });
  }
}

// Vérifie que l'utilisateur est un admin
function isAdmin(req, res, next) {
  if (req.user.userType !== 'admin') {
    return res.status(403).json({ msg: 'Accès interdit : réservé aux admins 🚫' });
  }
  next();
}

module.exports = { authMiddleware, isAdmin };
