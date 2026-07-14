sap.ui.define([], () => {
  "use strict";

  const ENTITY_ICONS = {
    INTERFACE: "sap-icon://connected",
    MESSAGE: "sap-icon://email",
    CHANNEL: "sap-icon://it-host",
    INCIDENT: "sap-icon://alert",
    CERTIFICATE: "sap-icon://key"
  };

  function escapeOData(sValue) {
    return String(sValue || "").replace(/'/g, "''");
  }

  function buildContainsFilter(aFields, sQuery) {
    const sEscaped = escapeOData(sQuery);
    if (!sEscaped) return undefined;
    return aFields.map(f => `contains(${f},'${sEscaped}')`).join(" or ");
  }

  function getEntityIcon(sType) {
    return ENTITY_ICONS[sType] || "sap-icon://search";
  }

  return {
    ENTITY_ICONS,
    escapeOData,
    buildContainsFilter,
    getEntityIcon
  };
});
