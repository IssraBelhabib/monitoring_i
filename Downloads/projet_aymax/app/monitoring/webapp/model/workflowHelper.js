sap.ui.define([], () => {
  "use strict";

  function uuid() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) {
      return crypto.randomUUID();
    }
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = Math.random() * 16 | 0;
      const v = c === "x" ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }

  async function patchIncident(oModel, sId, oProps) {
    const oCtx = oModel.bindContext(`/Incidents(${sId})`);
    await oCtx.requestObject();
    const oBound = oCtx.getBoundContext();
    Object.keys(oProps).forEach((k) => oBound.setProperty(k, oProps[k]));
    await oModel.submitBatch("$auto");
  }

  async function createActivity(oModel, oEntry) {
    const oList = oModel.bindList("/IncidentActivities");
    oList.create({
      activityType: oEntry.activityType || "COMMENT",
      text: oEntry.text || "",
      author: oEntry.author || "EXPLOITANT",
      incident_ID: oEntry.incident_ID
    });
    await oModel.submitBatch("$auto");
  }

  async function takeOwnership(oModel, sIncidentId, sAssignee = "EXPLOITANT") {
    const now = new Date().toISOString();
    await patchIncident(oModel, sIncidentId, {
      assignedTo: sAssignee,
      assignedAt: now,
      status: "IN_PROGRESS"
    });
    await createActivity(oModel, {
      activityType: "TAKE_OWNERSHIP",
      text: `Prise en charge par ${sAssignee}`,
      author: sAssignee,
      incident_ID: sIncidentId
    });
    return { assignedTo: sAssignee, status: "IN_PROGRESS" };
  }

  async function addComment(oModel, sIncidentId, sText, sAuthor = "EXPLOITANT") {
    const sTrimmed = (sText || "").trim();
    if (!sTrimmed) {
      throw new Error("Le commentaire ne peut pas être vide");
    }
    const activityId = await createActivity(oModel, {
      activityType: "COMMENT",
      text: sTrimmed,
      author: sAuthor,
      incident_ID: sIncidentId
    });
    return { activityId };
  }

  async function resolve(oModel, sIncidentId, sComment, sAuthor = "EXPLOITANT") {
    const now = new Date().toISOString();
    const oCtx = oModel.bindContext(`/Incidents(${sIncidentId})`);
    await oCtx.requestObject();
    const oBound = oCtx.getBoundContext();
    const sAssigned = oBound.getProperty("assignedTo");

    oBound.setProperty("status", "RESOLVED");
    oBound.setProperty("resolvedAt", now);
    if (!sAssigned) {
      oBound.setProperty("assignedTo", sAuthor);
      oBound.setProperty("assignedAt", now);
    }
    await oModel.submitBatch("$auto");

    await createActivity(oModel, {
      activityType: "RESOLVE",
      text: (sComment || "").trim() || `Incident résolu par ${sAuthor}`,
      author: sAuthor,
      incident_ID: sIncidentId
    });
    return { status: "RESOLVED", resolvedAt: now };
  }

  async function reopen(oModel, sIncidentId, sComment, sAuthor = "EXPLOITANT") {
    await patchIncident(oModel, sIncidentId, {
      status: "IN_PROGRESS",
      resolvedAt: null
    });
    await createActivity(oModel, {
      activityType: "REOPEN",
      text: (sComment || "").trim() || `Incident rouvert par ${sAuthor}`,
      author: sAuthor,
      incident_ID: sIncidentId
    });
    return { status: "IN_PROGRESS" };
  }

  return { takeOwnership, addComment, resolve, reopen, createActivity, patchIncident };
});
