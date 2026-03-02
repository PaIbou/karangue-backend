// socketServer.js
const socketIO = require('socket.io');

const initializeSocket = (server) => {
  const io = socketIO(server, {
    cors: {
      origin: "http://localhost:3000",
      methods: ["GET", "POST"],
      credentials: true
    }
  });

  // Stocker les informations des salles
  const rooms = new Map();

  io.on('connection', (socket) => {
    console.log('✅ Nouvelle connexion Socket.IO:', socket.id);

    // Rejoindre une salle (rendez-vous)
    socket.on('join-room', (roomId) => {
      try {
        socket.join(roomId);
        
        if (!rooms.has(roomId)) {
          rooms.set(roomId, new Set());
        }
        
        const roomUsers = rooms.get(roomId);
        roomUsers.add(socket.id);
        
        console.log(`👤 ${socket.id} a rejoint la salle ${roomId}`);
        console.log(`📊 Participants dans ${roomId}:`, roomUsers.size);

        // Notifier les autres participants
        socket.to(roomId).emit('user-connected', { userId: socket.id });
        
        // Envoyer la liste des utilisateurs déjà connectés
        const otherUsers = Array.from(roomUsers).filter(id => id !== socket.id);
        if (otherUsers.length > 0) {
          socket.emit('users-in-room', { users: otherUsers });
        }
        
      } catch (error) {
        console.error('Erreur join-room:', error);
        socket.emit('error', { message: 'Erreur lors de la connexion à la salle' });
      }
    });

    // Transmettre l'offre WebRTC
    socket.on('offer', (data) => {
      try {
        const { offer, room } = data;
        console.log(`📤 Offre WebRTC de ${socket.id} vers la salle ${room}`);
        socket.to(room).emit('offer', { 
          offer, 
          from: socket.id 
        });
      } catch (error) {
        console.error('Erreur transmission offre:', error);
      }
    });

    // Transmettre la réponse WebRTC
    socket.on('answer', (data) => {
      try {
        const { answer, room } = data;
        console.log(`📥 Réponse WebRTC de ${socket.id} vers la salle ${room}`);
        socket.to(room).emit('answer', { 
          answer, 
          from: socket.id 
        });
      } catch (error) {
        console.error('Erreur transmission réponse:', error);
      }
    });

    // Transmettre les candidats ICE
    socket.on('ice-candidate', (data) => {
      try {
        const { candidate, room } = data;
        socket.to(room).emit('ice-candidate', { 
          candidate, 
          from: socket.id 
        });
      } catch (error) {
        console.error('Erreur transmission ICE candidate:', error);
      }
    });

    // Message de chat pendant l'appel
    socket.on('call-message', (data) => {
      try {
        const { message, room } = data;
        socket.to(room).emit('call-message', {
          message,
          from: socket.id,
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        console.error('Erreur transmission message:', error);
      }
    });

    // Fin d'appel
    socket.on('end-call', (roomId) => {
      try {
        console.log(`📞 ${socket.id} a terminé l'appel dans la salle ${roomId}`);
        socket.to(roomId).emit('call-ended', { from: socket.id });
        
        // Nettoyer la salle
        cleanupRoom(roomId, socket.id);
      } catch (error) {
        console.error('Erreur fin d\'appel:', error);
      }
    });

    // Déconnexion
    socket.on('disconnect', (reason) => {
      console.log(`❌ Déconnexion: ${socket.id} - Raison: ${reason}`);
      
      // Retirer l'utilisateur de toutes les salles
      rooms.forEach((users, roomId) => {
        if (users.has(socket.id)) {
          users.delete(socket.id);
          socket.to(roomId).emit('user-disconnected', { userId: socket.id });
          
          // Notifier que l'utilisateur s'est déconnecté
          console.log(`🚪 ${socket.id} a quitté la salle ${roomId}`);
          
          if (users.size === 0) {
            rooms.delete(roomId);
            console.log(`🗑️ Salle ${roomId} supprimée (plus d'utilisateurs)`);
          }
        }
      });
    });

    // Gestion des erreurs
    socket.on('error', (error) => {
      console.error(`❌ Erreur Socket.IO ${socket.id}:`, error);
    });
  });

  // Fonction pour nettoyer les salles
  const cleanupRoom = (roomId, socketId) => {
    if (rooms.has(roomId)) {
      const roomUsers = rooms.get(roomId);
      roomUsers.delete(socketId);
      
      if (roomUsers.size === 0) {
        rooms.delete(roomId);
        console.log(`🧹 Salle ${roomId} nettoyée`);
      }
    }
  };

  // Nettoyage périodique des salles vides (optionnel)
  setInterval(() => {
    let cleanedCount = 0;
    rooms.forEach((users, roomId) => {
      if (users.size === 0) {
        rooms.delete(roomId);
        cleanedCount++;
      }
    });
    if (cleanedCount > 0) {
      console.log(`🧽 Nettoyage automatique: ${cleanedCount} salles vides supprimées`);
    }
  }, 300000); // Toutes les 5 minutes

  return io;
};

module.exports = initializeSocket;