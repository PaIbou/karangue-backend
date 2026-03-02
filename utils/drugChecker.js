// utils/drugChecker.js - VÉRIFICATEUR D'INTERACTIONS MÉDICAMENTEUSES
const axios = require('axios');

class DrugChecker {
  constructor() {
    this.interactionLevels = {
      critical: { color: '#DC2626', emoji: '⚠️', priority: 1 },
      high: { color: '#EF4444', emoji: '⚠️', priority: 2 },
      moderate: { color: '#F59E0B', emoji: '🔸', priority: 3 },
      low: { color: '#3B82F6', emoji: 'ℹ️', priority: 4 },
      none: { color: '#10B981', emoji: '✅', priority: 5 }
    };
  }

  /**
   * Vérifie les interactions entre une liste de médicaments
   * @param {Array} medications - Liste des médicaments à vérifier
   * @param {Object} patientInfo - Informations du patient (allergies, conditions, etc.)
   * @returns {Object} - Résultat de la vérification
   */
  async checkInteractions(medications, patientInfo = {}) {
    try {
      const results = {
        safe: true,
        interactions: [],
        warnings: [],
        recommendations: [],
        summary: {
          totalMedications: medications.length,
          criticalInteractions: 0,
          moderateInteractions: 0,
          minorInteractions: 0
        }
      };

      // Vérifications de base
      this.checkBasicIssues(medications, patientInfo, results);
      
      // Vérifier les doublons
      this.checkDuplicates(medications, results);
      
      // Vérifier les interactions connues
      await this.checkKnownInteractions(medications, results);
      
      // Vérifier les contre-indications
      this.checkContraindications(medications, patientInfo, results);
      
      // Vérifier les doses
      this.checkDosages(medications, patientInfo, results);
      
      // Générer le résumé
      this.generateSummary(results);
      
      return results;
      
    } catch (error) {
      console.error('❌ Erreur vérification médicaments:', error);
      throw new Error('Échec de la vérification des interactions');
    }
  }

  /**
   * Vérifications de base (allergies, grossesse, etc.)
   */
  checkBasicIssues(medications, patientInfo, results) {
    const { allergies = [], conditions = [], isPregnant = false, isBreastfeeding = false } = patientInfo;
    
    // Vérifier les allergies
    medications.forEach(med => {
      allergies.forEach(allergy => {
        if (this.matchesAllergy(med.name, allergy)) {
          results.interactions.push({
            type: 'ALLERGY',
            level: 'critical',
            message: `${this.interactionLevels.critical.emoji} ALLERGIE CONNUE`,
            details: `Le patient est allergique à ${allergy} et ${med.name} peut contenir des substances similaires`,
            drugs: [med.name],
            recommendation: 'CHOISIR UNE ALTERNATIVE'
          });
          results.safe = false;
        }
      });
    });
    
    // Vérifier la grossesse
    if (isPregnant) {
      const pregnancyUnsafe = medications.filter(med => 
        this.isPregnancyUnsafe(med.name)
      );
      
      if (pregnancyUnsafe.length > 0) {
        pregnancyUnsafe.forEach(med => {
          results.warnings.push({
            type: 'PREGNANCY',
            level: 'high',
            message: 'RISQUE PENDANT LA GROSSESSE',
            details: `${med.name} n'est généralement pas recommandé pendant la grossesse`,
            recommendation: 'Consulter un gynécologue ou pharmacologue'
          });
        });
      }
    }
    
    // Vérifier l'allaitement
    if (isBreastfeeding) {
      const breastfeedingUnsafe = medications.filter(med => 
        this.isBreastfeedingUnsafe(med.name)
      );
      
      if (breastfeedingUnsafe.length > 0) {
        breastfeedingUnsafe.forEach(med => {
          results.warnings.push({
            type: 'BREASTFEEDING',
            level: 'moderate',
            message: 'PRÉCAUTION PENDANT L\'ALLAITEMENT',
            details: `${med.name} peut passer dans le lait maternel`,
            recommendation: 'Surveiller le nourrisson ou éviter l\'allaitement pendant le traitement'
          });
        });
      }
    }
  }

  /**
   * Vérifier les doublons de médicaments
   */
  checkDuplicates(medications, results) {
    const seen = new Set();
    const duplicates = [];
    
    medications.forEach(med => {
      const key = med.name.toLowerCase() + med.dosage + med.frequency;
      if (seen.has(key)) {
        duplicates.push(med.name);
      } else {
        seen.add(key);
      }
    });
    
    if (duplicates.length > 0) {
      results.warnings.push({
        type: 'DUPLICATE',
        level: 'moderate',
        message: 'DOUBLONS DÉTECTÉS',
        details: `Mêmes médicaments prescrits plusieurs fois: ${duplicates.join(', ')}`,
        recommendation: 'Vérifier la nécessité de chaque prescription'
      });
    }
  }

  /**
   * Vérifier les interactions connues (API externe ou base interne)
   */
  async checkKnownInteractions(medications, results) {
    try {
      // Pour chaque paire de médicaments
      for (let i = 0; i < medications.length; i++) {
        for (let j = i + 1; j < medications.length; j++) {
          const interaction = await this.getInteraction(
            medications[i].name,
            medications[j].name
          );
          
          if (interaction) {
            results.interactions.push({
              type: 'DRUG_INTERACTION',
              level: interaction.severity,
              message: `${this.getEmoji(interaction.severity)} INTERACTION MÉDICAMENTEUSE`,
              details: interaction.description,
              drugs: [medications[i].name, medications[j].name],
              recommendation: interaction.recommendation
            });
            
            if (interaction.severity === 'critical' || interaction.severity === 'high') {
              results.safe = false;
            }
          }
        }
      }
    } catch (error) {
      console.warn('⚠️ Impossible de vérifier certaines interactions:', error.message);
      // Continuer sans échouer
    }
  }

  /**
   * Vérifier les contre-indications selon les conditions du patient
   */
  checkContraindications(medications, patientInfo, results) {
    const { conditions = [], age, renalFunction, hepaticFunction } = patientInfo;
    
    medications.forEach(med => {
      // Vérifier l'âge
      if (age && age < 18 && this.isAdultOnly(med.name)) {
        results.warnings.push({
          type: 'AGE_RESTRICTION',
          level: 'high',
          message: 'RESTRICTION D\'ÂGE',
          details: `${med.name} n'est généralement pas recommandé chez les moins de 18 ans`,
          recommendation: 'Considérer une alternative pédiatrique'
        });
      }
      
      // Vérifier la fonction rénale
      if (renalFunction && renalFunction < 30 && this.requiresRenalAdjustment(med.name)) {
        results.recommendations.push({
          type: 'RENAL_ADJUSTMENT',
          level: 'moderate',
          message: 'AJUSTEMENT RÉNAL REQUIS',
          details: `${med.name} nécessite un ajustement posologique en cas d'insuffisance rénale`,
          recommendation: `Réduire la dose de ${med.name} ou augmenter l'intervalle`
        });
      }
      
      // Vérifier la fonction hépatique
      if (hepaticFunction && hepaticFunction === 'severe' && this.requiresHepaticAdjustment(med.name)) {
        results.recommendations.push({
          type: 'HEPATIC_ADJUSTMENT',
          level: 'moderate',
          message: 'PRÉCAUTION HÉPATIQUE',
          details: `${med.name} nécessite une prudence en cas d'insuffisance hépatique`,
          recommendation: 'Surveiller les enzymes hépatiques'
        });
      }
      
      // Vérifier les conditions spécifiques
      conditions.forEach(condition => {
        if (this.isContraindicated(med.name, condition)) {
          results.interactions.push({
            type: 'CONTRANDICATION',
            level: 'high',
            message: 'CONTRE-INDICATION',
            details: `${med.name} est contre-indiqué en cas de ${condition}`,
            drugs: [med.name],
            recommendation: 'CHOISIR UNE ALTERNATIVE'
          });
          results.safe = false;
        }
      });
    });
  }

  /**
   * Vérifier les doses prescrites
   */
  checkDosages(medications, patientInfo, results) {
    const { weight, age } = patientInfo;
    
    medications.forEach(med => {
      // Vérifier la dose maximale quotidienne
      if (med.dosage && med.frequency) {
        const dailyDose = this.calculateDailyDose(med.dosage, med.frequency);
        const maxDose = this.getMaxDailyDose(med.name, age, weight);
        
        if (maxDose && dailyDose > maxDose) {
          results.interactions.push({
            type: 'OVERDOSE',
            level: 'critical',
            message: '⚠️ DOSE EXCESSIVE DÉTECTÉE',
            details: `Dose quotidienne de ${dailyDose} dépasse la limite de ${maxDose} pour ${med.name}`,
            drugs: [med.name],
            recommendation: 'RÉDUIRE LA DOSE IMMÉDIATEMENT'
          });
          results.safe = false;
        }
      }
      
      // Vérifier la durée de traitement
      if (med.duration && this.hasMaxDuration(med.name)) {
        const maxDuration = this.getMaxDuration(med.name);
        if (med.duration > maxDuration) {
          results.warnings.push({
            type: 'DURATION',
            level: 'moderate',
            message: 'DURATION EXCESSIVE',
            details: `${med.name} ne doit généralement pas être pris plus de ${maxDuration} jours`,
            recommendation: 'Réévaluer la nécessité du traitement'
          });
        }
      }
    });
  }

  /**
   * Générer un résumé des résultats
   */
  generateSummary(results) {
    results.summary.criticalInteractions = results.interactions
      .filter(i => i.level === 'critical').length;
    
    results.summary.moderateInteractions = results.interactions
      .filter(i => i.level === 'high' || i.level === 'moderate').length;
    
    results.summary.minorInteractions = results.interactions
      .filter(i => i.level === 'low').length + results.warnings.length;
    
    // Déterminer le niveau de risque global
    if (results.summary.criticalInteractions > 0) {
      results.overallRisk = 'CRITICAL';
      results.overallColor = '#DC2626';
    } else if (results.summary.moderateInteractions > 0) {
      results.overallRisk = 'MODERATE';
      results.overallColor = '#F59E0B';
    } else if (results.summary.minorInteractions > 0) {
      results.overallRisk = 'LOW';
      results.overallColor = '#3B82F6';
    } else {
      results.overallRisk = 'NONE';
      results.overallColor = '#10B981';
    }
  }

  // ============================================
  // MÉTHODES AUXILIAIRES (à adapter à votre base)
  // ============================================

  matchesAllergy(medication, allergy) {
    // Logique simplifiée de correspondance d'allergie
    const allergyMap = {
      'pénicilline': ['amoxicilline', 'ampicilline', 'pénicilline'],
      'aspirine': ['aspirine', 'acide acétylsalicylique'],
      'iode': ['produits iodés', 'contraste iodé']
    };
    
    const medicationLower = medication.toLowerCase();
    const allergyLower = allergy.toLowerCase();
    
    // Vérifier les correspondances directes
    if (allergyMap[allergyLower]) {
      return allergyMap[allergyLower].some(drug => 
        medicationLower.includes(drug)
      );
    }
    
    // Vérifier les sous-chaînes
    return medicationLower.includes(allergyLower) || 
           allergyLower.includes(medicationLower);
  }

  isPregnancyUnsafe(medication) {
    const unsafeInPregnancy = [
      'isotrétinoïne', 'valproate', 'warfarine', 'méthotrexate',
      'ribavirine', 'tératogène', 'category x', 'catégorie x'
    ];
    
    const medLower = medication.toLowerCase();
    return unsafeInPregnancy.some(drug => medLower.includes(drug));
  }

  isBreastfeedingUnsafe(medication) {
    const unsafeInBreastfeeding = [
      'cytarabine', 'doxorubicine', 'méthotrexate', 'cyclophosphamide',
      'lithium', 'clozapine', 'cocaïne', 'héroïne'
    ];
    
    const medLower = medication.toLowerCase();
    return unsafeInBreastfeeding.some(drug => medLower.includes(drug));
  }

  async getInteraction(drug1, drug2) {
    // Implémentez cette méthode pour appeler une API réelle
    // ou utilisez une base de données locale
    
    // Exemple de base simplifiée
    const interactionDB = [
      {
        drugs: ['warfarine', 'paracétamol'],
        severity: 'moderate',
        description: 'Risque d\'augmentation de l\'INR',
        recommendation: 'Surveiller l\'INR plus fréquemment'
      },
      {
        drugs: ['clarithromycine', 'simvastatine'],
        severity: 'high',
        description: 'Risque de rhabdomyolyse',
        recommendation: 'Éviter l\'association ou réduire la dose de simvastatine'
      },
      {
        drugs: ['fluconazole', 'terfénadine'],
        severity: 'critical',
        description: 'Risque d\'arythmie cardiaque',
        recommendation: 'CONTRE-INDIQUÉ - Choisir une alternative'
      }
    ];
    
    const interaction = interactionDB.find(int => 
      (int.drugs.includes(drug1.toLowerCase()) && int.drugs.includes(drug2.toLowerCase()))
    );
    
    return interaction;
  }

  getEmoji(level) {
    return this.interactionLevels[level]?.emoji || 'ℹ️';
  }

  calculateDailyDose(dosage, frequency) {
    // Logique simplifiée - à adapter
    const doseMatch = dosage.match(/\d+/);
    const freqMatch = frequency.match(/\d+/);
    
    if (doseMatch && freqMatch) {
      return parseInt(doseMatch[0]) * parseInt(freqMatch[0]);
    }
    
    return 0;
  }

  getMaxDailyDose(medication, age, weight) {
    // Retourne la dose maximale quotidienne selon l'âge et le poids
    // À implémenter avec une vraie base de données
    
    const maxDoses = {
      'paracétamol': age < 12 ? (weight * 15) : 4000,
      'ibuprofène': age < 12 ? (weight * 30) : 2400,
      'amoxicilline': age < 12 ? (weight * 50) : 3000
    };
    
    const medLower = medication.toLowerCase();
    for (const [key, value] of Object.entries(maxDoses)) {
      if (medLower.includes(key)) {
        return value;
      }
    }
    
    return null;
  }

  // Autres méthodes auxiliaires...
  isAdultOnly() { return false; }
  requiresRenalAdjustment() { return false; }
  requiresHepaticAdjustment() { return false; }
  isContraindicated() { return false; }
  hasMaxDuration() { return false; }
  getMaxDuration() { return 30; }
}

module.exports = new DrugChecker();