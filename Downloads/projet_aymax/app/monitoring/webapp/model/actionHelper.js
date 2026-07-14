sap.ui.define([], () => {
  "use strict";

  function getServiceBaseUrl(oModel) {
    // Toujours ancrer sur /monitoring/ (évite les URL relatives sous /webapp/)
    let sBase = "/monitoring/";
    try {
      const sFromModel = oModel.getServiceUrl();
      if (sFromModel && sFromModel.startsWith("/")) {
        sBase = sFromModel;
      }
    } catch (e) {
      // keep default
    }
    if (!sBase.endsWith("/")) sBase += "/";
    // Si le modèle pointe vers un chemin relatif webapp → forcer
    if (sBase.includes("webapp")) {
      sBase = "/monitoring/";
    }
    return sBase;
  }

  /**
   * Appelle une action CAP unbound via POST JSON.
   * Plus fiable que bindContext quand le métamodel UI5 est obsolète
   * (Unknown operation: /action(...)).
   */
  async function invoke(oModel, sAction, oParams = {}) {
    const sUrl = `${getServiceBaseUrl(oModel)}${sAction}`;
    const oResponse = await fetch(sUrl, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "OData-Version": "4.0"
      },
      body: JSON.stringify(oParams)
    });

    let oBody = null;
    try {
      oBody = await oResponse.json();
    } catch (e) {
      oBody = null;
    }

    if (!oResponse.ok) {
      const sMsg = oBody?.error?.message
        || oBody?.message
        || `Erreur HTTP ${oResponse.status}`;
      const oError = new Error(sMsg);
      oError.status = oResponse.status;
      oError.body = oBody;
      throw oError;
    }

    return oBody || {};
  }

  return { invoke, getServiceBaseUrl };
});
