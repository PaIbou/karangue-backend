// utils/medicalSafetyChecker.js - VERSION AMÉLIORÉE
const MedicationDB = require('../models/MedicationDB');
const DrugInteraction = require('../models/DrugInteraction');
const MedicalRecord = require('../models/MedicalRecord');

class MedicalSafetyChecker {
  constructor(patientId) {
    this.patientId = patientId;
  }

  async getPatientData() {
    return await MedicalRecord.findOne({ patient: this.patientId });
  }

  // Nouvelle méthode complète
  async comprehensiveSafetyCheck(newMedications) {
    const patientData = await this.getPatientData();
    const results = {
      safe: true,
      warnings: [],
      criticalAlerts: [],
      recommendations: []
    };

    // Vérifications pour chaque médicament
    for (const med of newMedications) {
      const medCheck = await this.checkSingleMedication(med, patientData);
      
      if (!medCheck.safe) {
        results.safe = false;
      }
      
      results.warnings.push(...medCheck.warnings);
      results.criticalAlerts.push(...medCheck.criticalAlerts);
    }

    // Vérifier interactions entre tous les médicaments
    const allMeds = [
      ...newMedications.map(m => m.name),
      ...(patientData?.currentTreatments?.map(t => t.medication) || [])
    ];
    
    const interactions = await this.checkMultipleInteractions(allMeds);
    results.warnings.push(...interactions);

    return results;
  }

  async checkSingleMedication(medication, patientData) {
    const result = {
      safe: true,
      warnings: [],
      criticalAlerts: []
    };

    // Rechercher le médicament dans la base
    const medInfo = await MedicationDB.findOne({
      $or: [
        { commercialName: new RegExp(medication.name, 'i') },
        { dci: new RegExp(medication.name, 'i') }
      ]
    });

    if (!medInfo) {
      result.warnings.push({
        type: 'UNKNOWN_MEDICATION',
        message: `Médicament "${medication.name}" non trouvé dans la base de données`,
        severity: 'MEDIUM'
      });
      return result;
    }

    // Vérifier allergies
    if (patientData?.allergies) {
      const allergyCheck = await this.checkAllergies(medication.name, patientData.allergies);
      if (!allergyCheck.safe) {
        result.safe = false;
        result.criticalAlerts.push(...allergyCheck.warnings);
      }
    }

    // Vérifier contre-indications
    const patientConditions = patientData?.medicalHistory?.chronicDiseases?.map(d => d.name) || [];
    const contraindications = await this.checkContraindications(medication.name, patientConditions);
    if (contraindications.length > 0) {
      result.safe = false;
      result.criticalAlerts.push(...contraindications);
    }

    // Vérifier posologie
    if (medication.dosage) {
      const dosageCheck = this.checkDosage(medication, medInfo);
      if (dosageCheck) {
        result.warnings.push(dosageCheck);
      }
    }

    return result;
  }

  checkDosage(prescribedMed, medInfo) {
    // Logique simplifiée de vérification de dosage
    const adultDosage = medInfo.standardDosage?.adult;
    if (!adultDosage) return null;

    // Extraction numérique du dosage (ex: "500mg" -> 500)
    const prescribedNum = parseInt(prescribedMed.dosage);
    if (isNaN(prescribedNum)) return null;

    // Vérification basique
    if (prescribedNum > 1000 && medInfo.dci.toLowerCase().includes('paracétamol')) {
      return {
        type: 'DOSAGE_WARNING',
        message: `Dosage élevé de ${prescribedMed.dosage} pour ${medInfo.dci}. Maximum recommandé: 1000mg par prise`,
        severity: 'MEDIUM'
      };
    }

    return null;
  }

  async checkMultipleInteractions(medications) {
    const warnings = [];
    
    for (let i = 0; i < medications.length; i++) {
      for (let j = i + 1; j < medications.length; j++) {
        const interaction = await DrugInteraction.checkInteraction(
          medications[i],
          medications[j]
        );
        
        if (interaction) {
          warnings.push({
            type: 'DRUG_INTERACTION',
            medications: [medications[i], medications[j]],
            severity: interaction.severity,
            message: `${interaction.severity}: ${interaction.description}`,
            recommendation: interaction.recommendation
          });
        }
      }
    }

    return warnings;
  }
}

module.exports = MedicalSafetyChecker;