sap.ui.define([], () => {
  "use strict";

  const STATUS_STATE = {
    ERROR: "Error",
    EXPIRED: "Error",
    EXPIRING_SOON: "Warning",
    OPEN: "Warning",
    IN_PROGRESS: "Information",
    SUCCESSFUL: "Success",
    ACTIVE: "Success",
    VALID: "Success",
    STARTED: "Success",
    STOPPED: "None",
    SCHEDULED: "Information",
    RESOLVED: "Success",
    CLOSED: "None",
    INFO: "Information",
    WARNING: "Warning"
  };

  const STATUS_LABELS = {
    ACTIVE: "Actif",
    INACTIVE: "Inactif",
    ERROR: "Erreur",
    SUCCESSFUL: "Succès",
    SCHEDULED: "Planifié",
    PENDING: "En attente",
    CANCELED: "Annulé",
    VALID: "Valide",
    EXPIRING_SOON: "Expire bientôt",
    EXPIRED: "Expiré",
    OPEN: "Ouvert",
    IN_PROGRESS: "En cours",
    RESOLVED: "Résolu",
    CLOSED: "Fermé",
    STARTED: "Démarré",
    STOPPED: "Arrêté",
    INFO: "Info",
    WARNING: "Avertissement",
    LOW: "Faible",
    MEDIUM: "Moyen",
    HIGH: "Élevé",
    CRITICAL: "Critique"
  };

  const METRIC_LABELS = {
    ERROR_RATE: "Taux d'erreur",
    VOLUME: "Volume",
    LATENCY: "Latence moy."
  };

  const ENTITY_LABELS = {
    INTERFACE: "Interface",
    MESSAGE: "Message",
    CHANNEL: "Canal",
    INCIDENT: "Incident",
    CERTIFICATE: "Certificat"
  };

  const ENTITY_ICONS = {
    INTERFACE: "sap-icon://connected",
    MESSAGE: "sap-icon://email",
    CHANNEL: "sap-icon://it-host",
    INCIDENT: "sap-icon://alert",
    CERTIFICATE: "sap-icon://key"
  };

  const ACTIVITY_LABELS = {
    CREATE: "Création",
    COMMENT: "Commentaire",
    TAKE_OWNERSHIP: "Prise en charge",
    ASSIGN: "Assignation",
    RESOLVE: "Résolution",
    REOPEN: "Réouverture",
    STATUS_CHANGE: "Changement de statut"
  };

  const ACTIVITY_ICONS = {
    CREATE: "sap-icon://add",
    COMMENT: "sap-icon://comment",
    TAKE_OWNERSHIP: "sap-icon://employee",
    ASSIGN: "sap-icon://customer",
    RESOLVE: "sap-icon://accept",
    REOPEN: "sap-icon://restart",
    STATUS_CHANGE: "sap-icon://status-in-process"
  };

  const ACTIVITY_STATE = {
    CREATE: "Information",
    COMMENT: "None",
    TAKE_OWNERSHIP: "Information",
    ASSIGN: "Information",
    RESOLVE: "Success",
    REOPEN: "Warning",
    STATUS_CHANGE: "Information"
  };

  const SEVERITY_STATE = {
    LOW: "Success",
    MEDIUM: "Warning",
    HIGH: "Error",
    CRITICAL: "Error"
  };

  return {
    statusState(sStatus) {
      return STATUS_STATE[sStatus] || "None";
    },

    severityState(sSeverity) {
      return SEVERITY_STATE[sSeverity] || "None";
    },

    formatStatusLabel(sKey) {
      return STATUS_LABELS[sKey] || sKey || "—";
    },

    formatSource(sSource) {
      const m = { AUTO: "Automatique", MANUAL: "Manuel" };
      return m[sSource] || sSource || "—";
    },

    formatActivityType(sType) {
      return ACTIVITY_LABELS[sType] || sType || "—";
    },

    activityIcon(sType) {
      return ACTIVITY_ICONS[sType] || "sap-icon://activity-items";
    },

    activityState(sType) {
      return ACTIVITY_STATE[sType] || "None";
    },

    formatDirection(sDirection) {
      const m = { SENDER: "Émetteur", RECEIVER: "Récepteur" };
      return m[sDirection] || sDirection || "—";
    },

    formatMetricType(sType) {
      return METRIC_LABELS[sType] || sType || "—";
    },

    formatMetricValue(nValue, sMetricType) {
      if (nValue == null) return "—";
      if (sMetricType === "ERROR_RATE") return `${nValue} %`;
      if (sMetricType === "LATENCY") return `${nValue} ms`;
      return String(nValue);
    },

    formatPercent(nValue) {
      return nValue != null ? `${nValue} %` : "—";
    },

    formatLatencyMs(nValue) {
      return nValue != null ? `${nValue} ms` : "—";
    },

    errorRateState(nRate) {
      const n = Number(nRate) || 0;
      if (n > 5) return "Error";
      if (n > 1) return "Warning";
      return "Success";
    },

    formatEntityType(sType) {
      return ENTITY_LABELS[sType] || sType || "—";
    },

    searchEntityIcon(sType) {
      return ENTITY_ICONS[sType] || "sap-icon://search";
    },

    formatSearchSubtitle(iTotal, sQuery) {
      if (!iTotal) return `Aucun résultat pour « ${sQuery || ""} »`;
      return iTotal === 1
        ? `1 résultat pour « ${sQuery} »`
        : `${iTotal} résultats pour « ${sQuery} »`;
    },

    formatActiveChannels(iCount) {
      return `${iCount || 0} canaux actifs`;
    },

    formatErrorChannels(iCount) {
      return `${iCount || 0} canaux en erreur`;
    },

    formatStatLine(iCount, nPercent) {
      return `${iCount || 0} · ${nPercent != null ? `${nPercent} %` : "—"}`;
    },

    formatCountLabel(iCount) {
      return iCount === 1 ? "1 incident" : `${iCount || 0} incidents`;
    },

    formatInterfaceRank(nErrorRate, iVolume) {
      return `Erreurs ${nErrorRate != null ? `${nErrorRate} %` : "—"} · Volume ${iVolume || 0}`;
    },

    formatMetricLine(sLabel, sValue) {
      return `${sLabel || "—"} : ${sValue || "—"}`;
    },

    formatDaysLeft(iDays) {
      if (iDays == null) return "—";
      return iDays < 0 ? "Expiré" : `${iDays} j`;
    },

    formatVolumeLabel(iVolume) {
      return `Volume 24h : ${iVolume || 0}`;
    },

    barState(sKey) {
      const m = {
        ERROR: "Error",
        EXPIRED: "Error",
        CRITICAL: "Error",
        HIGH: "Error",
        SUCCESSFUL: "Success",
        STARTED: "Success",
        VALID: "Success",
        EXPIRING_SOON: "Warning",
        WARNING: "Warning",
        MEDIUM: "Warning",
        SCHEDULED: "Information",
        STOPPED: "None",
        PENDING: "Information",
        IN_PROGRESS: "Information"
      };
      return m[sKey] || "None";
    },

    formatConfidence(nValue) {
      return nValue != null ? `${Math.round(nValue * 100)} % confiance` : "—";
    },

    formatDate(sDate) {
      if (!sDate) return "—";
      return new Date(sDate).toLocaleString("fr-FR");
    },

    formatRelativeTime(sDate) {
      if (!sDate) return "";
      const iDiff = Date.now() - new Date(sDate).getTime();
      const iMin = Math.floor(iDiff / 60000);
      if (iMin < 1) return "À l'instant";
      if (iMin < 60) return `Il y a ${iMin} min`;
      const iH = Math.floor(iMin / 60);
      if (iH < 24) return `Il y a ${iH} h`;
      return new Date(sDate).toLocaleDateString("fr-FR");
    },

    formatLastSync(sDate, bBusy, bAutoPoll, nIntervalSec) {
      if (bBusy) return "Synchro en cours…";
      if (!sDate) return "Jamais synchronisé";
      const iDiff = Date.now() - new Date(sDate).getTime();
      const iMin = Math.floor(iDiff / 60000);
      let sRel = "à l'instant";
      if (iMin >= 1 && iMin < 60) sRel = `il y a ${iMin} min`;
      else if (iMin >= 60) {
        const iH = Math.floor(iMin / 60);
        sRel = iH < 24 ? `il y a ${iH} h` : new Date(sDate).toLocaleDateString("fr-FR");
      }
      if (bAutoPoll && nIntervalSec) {
        return `Dernière synchro : ${sRel} · auto ${nIntervalSec}s`;
      }
      return `Dernière synchro : ${sRel}`;
    },

    formatNotifSubtitle(iCount) {
      if (!iCount) return "Aucune alerte non lue";
      return iCount === 1 ? "1 alerte non lue" : `${iCount} alertes non lues`;
    },

    notifIcon(sSeverity) {
      const m = {
        CRITICAL: "sap-icon://error",
        HIGH: "sap-icon://alert",
        MEDIUM: "sap-icon://warning",
        LOW: "sap-icon://information"
      };
      return m[sSeverity] || "sap-icon://bell";
    },

    notifIconColor(sSeverity) {
      const m = {
        CRITICAL: "#bb0000",
        HIGH: "#e9730c",
        MEDIUM: "#f0ab00",
        LOW: "#0a6ed1"
      };
      return m[sSeverity] || "#0a6ed1";
    }
  };
});
