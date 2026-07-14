sap.ui.define([], () => {
  "use strict";

  async function createIncident(oModel, oData) {
    const oListBinding = oModel.bindList("/Incidents");
    const oCtx = oListBinding.create({
      title: oData.title,
      description: oData.description || "",
      severity: oData.severity || "MEDIUM",
      status: "OPEN",
      source: "MANUAL",
      createdBy: oData.createdBy || "EXPLOITANT",
      message_ID: oData.message_ID || null,
      certificate_ID: oData.certificate_ID || null,
      channel_ID: oData.channel_ID || null,
      interface_ID: oData.interface_ID || null
    });

    await oModel.submitBatch("$auto");
    return oCtx.getProperty("ID");
  }

  return { createIncident };
});
