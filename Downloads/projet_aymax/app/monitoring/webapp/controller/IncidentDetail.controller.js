sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/ui/core/UIComponent",
  "sap/ui/model/json/JSONModel",
  "sap/m/MessageToast",
  "sap/m/MessageBox",
  "po/monitoring/model/formatter",
  "po/monitoring/model/workflowHelper",
  "po/monitoring/model/actionHelper"
], (Controller, UIComponent, JSONModel, MessageToast, MessageBox, formatter, workflowHelper, actionHelper) => {
  "use strict";

  return Controller.extend("po.monitoring.controller.IncidentDetail", {

    formatter,

    onInit() {
      this.getView().setModel(new JSONModel({ items: [] }), "sugg");
      this.getView().setModel(new JSONModel({ items: [] }), "activity");
      this.getView().setModel(new JSONModel({}), "detail");
      UIComponent.getRouterFor(this)
        .getRoute("incidentDetail")
        .attachPatternMatched(this._onMatched, this);
    },

    async _onMatched(oEvent) {
      const sId = oEvent.getParameter("arguments").id;
      this._sIncidentId = sId;
      await this._loadIncident(sId);
      await Promise.all([
        this._loadSuggestions(sId),
        this._loadActivities(sId)
      ]);
    },

    async _loadIncident(sId) {
      const oDetailModel = this.getView().getModel("detail");
      oDetailModel.setProperty("/busy", true);

      try {
        const oModel = this.getView().getModel();
        const oCtx = oModel.bindContext(`/Incidents(${sId})`);
        await oCtx.requestObject();
        const oIncident = oCtx.getBoundContext().getObject();
        const bOpen = oIncident.status === "OPEN" || oIncident.status === "IN_PROGRESS";
        const bResolved = oIncident.status === "RESOLVED" || oIncident.status === "CLOSED";

        oDetailModel.setData({
          busy: false,
          ID: oIncident.ID,
          title: oIncident.title,
          description: oIncident.description,
          severity: oIncident.severity,
          severityLabel: formatter.formatStatusLabel(oIncident.severity),
          status: oIncident.status,
          statusLabel: formatter.formatStatusLabel(oIncident.status),
          source: oIncident.source,
          createdAt: oIncident.createdAt,
          createdBy: oIncident.createdBy,
          assignedTo: oIncident.assignedTo,
          assignedAt: oIncident.assignedAt,
          message_ID: oIncident.message_ID,
          channel_ID: oIncident.channel_ID,
          interface_ID: oIncident.interface_ID,
          certificate_ID: oIncident.certificate_ID,
          commentDraft: "",
          canRequestAI: bOpen,
          canResolve: bOpen,
          canTakeOwnership: bOpen,
          canReopen: bResolved,
          canComment: bOpen,
          hasMessage: !!oIncident.message_ID,
          hasChannel: !!oIncident.channel_ID,
          hasCertificate: !!oIncident.certificate_ID
        });
      } catch (oError) {
        console.error("Chargement incident:", oError);
        oDetailModel.setData({
          busy: false,
          title: "—",
          description: oError.message || "Incident introuvable",
          canComment: false
        });
      }
    },

    async _loadActivities(sIncidentId) {
      try {
        const oModel = this.getView().getModel();
        const oBinding = oModel.bindList("/IncidentActivities", null, null, null, {
          $filter: `incident_ID eq ${sIncidentId}`,
          $orderby: "createdAt desc"
        });
        const aContexts = await oBinding.requestContexts(0, 50);
        this.getView().getModel("activity").setProperty(
          "/items",
          aContexts.map(c => c.getObject())
        );
      } catch (oError) {
        console.error("Chargement activités:", oError);
        try {
          const oModel = this.getView().getModel();
          const oCtx = oModel.bindContext(`/Incidents(${sIncidentId})`, null, {
            $expand: "activities"
          });
          await oCtx.requestObject();
          const aActs = oCtx.getBoundContext().getObject()?.activities || [];
          aActs.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
          this.getView().getModel("activity").setProperty("/items", aActs);
        } catch (e2) {
          this.getView().getModel("activity").setProperty("/items", []);
        }
      }
    },

    async _loadSuggestions(sIncidentId) {
      try {
        const oModel = this.getView().getModel();
        const oBinding = oModel.bindList("/AISuggestions", null, null, null, {
          $filter: `incident_ID eq ${sIncidentId}`,
          $orderby: "createdAt desc"
        });
        const aContexts = await oBinding.requestContexts(0, 20);
        const aAll = aContexts.map(c => c.getObject());
        const mSeen = new Set();
        const aUnique = [];

        for (const oItem of aAll) {
          const sKey = (oItem.errorSignature || oItem.suggestedSolution || oItem.ID).slice(0, 200);
          if (mSeen.has(sKey)) continue;
          mSeen.add(sKey);
          aUnique.push({
            ...oItem,
            confidenceLabel: formatter.formatConfidence(oItem.confidence)
          });
        }

        this.getView().getModel("sugg").setProperty("/items", aUnique.slice(0, 3));
      } catch (oError) {
        console.error("Chargement suggestions:", oError);
        this.getView().getModel("sugg").setProperty("/items", []);
      }
    },

    async _runAction(sAction, oParams) {
      return actionHelper.invoke(this.getView().getModel(), sAction, oParams);
    },

    async onTakeOwnership() {
      const oBundle = this.getView().getModel("i18n").getResourceBundle();
      try {
        await workflowHelper.takeOwnership(this.getView().getModel(), this._sIncidentId, "EXPLOITANT");
        await this._loadIncident(this._sIncidentId);
        await this._loadActivities(this._sIncidentId);
        MessageToast.show(oBundle.getText("takeOwnershipSuccess"));
      } catch (oError) {
        console.error("takeOwnership:", oError);
        MessageBox.error(oError.message || oBundle.getText("workflowError"));
      }
    },

    async onAddComment() {
      const oDetail = this.getView().getModel("detail");
      const sText = (oDetail.getProperty("/commentDraft") || "").trim();
      const oBundle = this.getView().getModel("i18n").getResourceBundle();

      if (!sText) {
        MessageBox.warning(oBundle.getText("commentRequired"));
        return;
      }

      try {
        await workflowHelper.addComment(this.getView().getModel(), this._sIncidentId, sText);
        oDetail.setProperty("/commentDraft", "");
        await this._loadActivities(this._sIncidentId);
        MessageToast.show(oBundle.getText("commentAdded"));
      } catch (oError) {
        console.error("addComment:", oError);
        MessageBox.error(oError.message || oBundle.getText("workflowError"));
      }
    },

    async onResolve() {
      const oBundle = this.getView().getModel("i18n").getResourceBundle();
      const sDraft = (this.getView().getModel("detail").getProperty("/commentDraft") || "").trim();

      MessageBox.confirm(oBundle.getText("resolveConfirm"), {
        actions: [MessageBox.Action.OK, MessageBox.Action.CANCEL],
        onClose: async (sAction) => {
          if (sAction !== MessageBox.Action.OK) return;
          try {
            await workflowHelper.resolve(this.getView().getModel(), this._sIncidentId, sDraft);
            this.getView().getModel("detail").setProperty("/commentDraft", "");
            await this._loadIncident(this._sIncidentId);
            await this._loadActivities(this._sIncidentId);
            MessageToast.show(oBundle.getText("incidentResolved"));
          } catch (oError) {
            console.error("resolve:", oError);
            MessageBox.error(oError.message || oBundle.getText("workflowError"));
          }
        }
      });
    },

    async onReopen() {
      const oBundle = this.getView().getModel("i18n").getResourceBundle();
      const sDraft = (this.getView().getModel("detail").getProperty("/commentDraft") || "").trim();

      try {
        await workflowHelper.reopen(this.getView().getModel(), this._sIncidentId, sDraft);
        this.getView().getModel("detail").setProperty("/commentDraft", "");
        await this._loadIncident(this._sIncidentId);
        await this._loadActivities(this._sIncidentId);
        MessageToast.show(oBundle.getText("incidentReopened"));
      } catch (oError) {
        console.error("reopen:", oError);
        MessageBox.error(oError.message || oBundle.getText("workflowError"));
      }
    },

    onNavBack() {
      UIComponent.getRouterFor(this).navTo("incidents");
    },

    onGoToMessage() {
      const sMessageId = this.getView().getModel("detail").getProperty("/message_ID");
      if (sMessageId) {
        UIComponent.getRouterFor(this).navTo("messageDetail", { id: sMessageId });
      }
    },

    onGoToCertificate() {
      const sId = this.getView().getModel("detail").getProperty("/certificate_ID");
      if (sId) {
        UIComponent.getRouterFor(this).navTo("certificateDetail", { id: sId });
      } else {
        UIComponent.getRouterFor(this).navTo("certificates");
      }
    },

    onGoToChannel() {
      const sId = this.getView().getModel("detail").getProperty("/channel_ID");
      if (sId) {
        UIComponent.getRouterFor(this).navTo("channelDetail", { id: sId });
      }
    },

    async onRequestAI() {
      const oDetail = this.getView().getModel("detail");
      const sMessageId = oDetail.getProperty("/message_ID");
      const sIncidentId = this._sIncidentId;
      const oBundle = this.getView().getModel("i18n").getResourceBundle();

      try {
        const oResult = sMessageId
          ? await this._runAction("suggestSolution", { messageId: sMessageId })
          : await this._runAction("suggestSolutionForIncident", { incidentId: sIncidentId });
        await this._loadSuggestions(sIncidentId);
        MessageToast.show(oResult.cached
          ? oBundle.getText("aiSuggestionCached")
          : oBundle.getText("aiSuggestionReady"));
      } catch (oError) {
        MessageBox.error(oError.message || oBundle.getText("aiSuggestionError"));
        console.error("onRequestAI:", oError);
      }
    },

    async onAcceptSuggestion(oEvent) {
      const oItem = oEvent.getSource().getBindingContext("sugg").getObject();
      const oModel = this.getView().getModel();

      try {
        const oCtx = oModel.bindContext(`/AISuggestions(${oItem.ID})`);
        await oCtx.requestObject();
        oCtx.getBoundContext().setProperty("acceptedByUser", true);
        await oModel.submitBatch("$auto");
        await this._loadSuggestions(this._sIncidentId);
        MessageToast.show(this.getView().getModel("i18n").getResourceBundle().getText("suggestionAccepted"));
      } catch (oError) {
        console.error("Accept suggestion:", oError);
      }
    }
  });
});
