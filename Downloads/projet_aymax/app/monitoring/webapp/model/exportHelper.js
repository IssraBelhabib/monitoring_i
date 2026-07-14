sap.ui.define([], () => {
  "use strict";

  const EXPORT_LIMIT = 500;

  const COLUMNS = {
    errors: [
      { key: "messageId", header: "Message ID" },
      { key: "status", header: "Statut" },
      { key: "senderComponent", header: "Émetteur" },
      { key: "receiverComponent", header: "Récepteur" },
      { key: "startedAt", header: "Début" },
      { key: "endedAt", header: "Fin" },
      { key: "durationMs", header: "Durée (ms)" },
      { key: "errorCategory", header: "Catégorie erreur" },
      { key: "errorText", header: "Texte erreur" },
      { key: "qualityOfService", header: "QoS" }
    ],
    messages: [
      { key: "messageId", header: "Message ID" },
      { key: "status", header: "Statut" },
      { key: "senderComponent", header: "Émetteur" },
      { key: "receiverComponent", header: "Récepteur" },
      { key: "startedAt", header: "Début" },
      { key: "durationMs", header: "Durée (ms)" },
      { key: "errorText", header: "Erreur" }
    ],
    incidents: [
      { key: "title", header: "Titre" },
      { key: "description", header: "Description" },
      { key: "severity", header: "Sévérité" },
      { key: "status", header: "Statut" },
      { key: "source", header: "Source" },
      { key: "createdAt", header: "Créé le" },
      { key: "resolvedAt", header: "Résolu le" },
      { key: "createdBy", header: "Créé par" },
      { key: "message_ID", header: "Message ID" },
      { key: "channel_ID", header: "Canal ID" },
      { key: "certificate_ID", header: "Certificat ID" },
      { key: "interface_ID", header: "Interface ID" }
    ],
    certificates: [
      { key: "alias", header: "Alias" },
      { key: "subjectDN", header: "Sujet" },
      { key: "issuerDN", header: "Émetteur" },
      { key: "validFrom", header: "Valide du" },
      { key: "validTo", header: "Expire le" },
      { key: "daysUntilExpiry", header: "Jours restants" },
      { key: "status", header: "Statut" },
      { key: "keystoreView", header: "Keystore" }
    ]
  };

  function escapeCsv(value) {
    if (value == null) return "";
    const s = String(value).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    if (/[;"\n]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  }

  function formatCell(value) {
    if (value == null) return "";
    if (value instanceof Date) return value.toISOString();
    return value;
  }

  function toCsv(aRows, aColumns) {
    const aLines = [aColumns.map(c => escapeCsv(c.header)).join(";")];
    for (const oRow of aRows) {
      aLines.push(aColumns.map(c => escapeCsv(formatCell(oRow[c.key]))).join(";"));
    }
    return aLines.join("\r\n");
  }

  function downloadCsv(sCsv, sFilename) {
    const sBom = "\uFEFF";
    const oBlob = new Blob([sBom + sCsv], { type: "text/csv;charset=utf-8;" });
    const sUrl = URL.createObjectURL(oBlob);
    const oLink = document.createElement("a");
    oLink.href = sUrl;
    oLink.download = sFilename;
    document.body.appendChild(oLink);
    oLink.click();
    document.body.removeChild(oLink);
    URL.revokeObjectURL(sUrl);
  }

  function timestampSuffix() {
    const d = new Date();
    const pad = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
  }

  async function fetchEntities(oModel, sPath, oParams) {
    const oBinding = oModel.bindList(sPath, null, null, null, oParams || {});
    const aCtx = await oBinding.requestContexts(0, EXPORT_LIMIT);
    return aCtx.map(c => c.getObject());
  }

  async function exportErrors(oModel) {
    const aRows = await fetchEntities(oModel, "/Messages", {
      $filter: "status eq 'ERROR'",
      $orderby: "startedAt desc"
    });
    if (!aRows.length) return 0;
    downloadCsv(toCsv(aRows, COLUMNS.errors), `po_erreurs_${timestampSuffix()}.csv`);
    return aRows.length;
  }

  async function exportMessages(oModel, sFilter) {
    const oParams = { $orderby: "startedAt desc" };
    if (sFilter) oParams.$filter = sFilter;
    const aRows = await fetchEntities(oModel, "/Messages", oParams);
    if (!aRows.length) return 0;
    const aCols = sFilter && sFilter.includes("ERROR") ? COLUMNS.errors : COLUMNS.messages;
    const sPrefix = sFilter && sFilter.includes("ERROR") ? "po_erreurs" : "po_messages";
    downloadCsv(toCsv(aRows, aCols), `${sPrefix}_${timestampSuffix()}.csv`);
    return aRows.length;
  }

  async function exportIncidents(oModel, sFilter) {
    const oParams = { $orderby: "createdAt desc" };
    if (sFilter) oParams.$filter = sFilter;
    const aRows = await fetchEntities(oModel, "/Incidents", oParams);
    if (!aRows.length) return 0;
    downloadCsv(toCsv(aRows, COLUMNS.incidents), `po_incidents_${timestampSuffix()}.csv`);
    return aRows.length;
  }

  async function exportCertificatesAtRisk(oModel) {
    const aRows = await fetchEntities(oModel, "/Certificates", {
      $filter: "status eq 'EXPIRING_SOON' or status eq 'EXPIRED'",
      $orderby: "daysUntilExpiry"
    });
    if (!aRows.length) return 0;
    downloadCsv(toCsv(aRows, COLUMNS.certificates), `po_certificats_risque_${timestampSuffix()}.csv`);
    return aRows.length;
  }

  return {
    EXPORT_LIMIT,
    exportErrors,
    exportMessages,
    exportIncidents,
    exportCertificatesAtRisk,
    toCsv,
    downloadCsv
  };
});
