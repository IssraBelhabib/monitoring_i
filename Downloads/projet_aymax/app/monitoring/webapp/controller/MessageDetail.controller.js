sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/ui/core/UIComponent",
  "sap/ui/model/json/JSONModel",
  "sap/m/MessageBox",
  "sap/m/MessageToast",
  "po/monitoring/model/formatter",
  "po/monitoring/model/incidentHelper"
], (Controller, UIComponent, JSONModel, MessageBox, MessageToast, formatter, incidentHelper) => {
  "use strict";

  return Controller.extend("po.monitoring.controller.MessageDetail", {

    formatter,

    onInit() {
      this.getView().setModel(new JSONModel({
        busy: false,
        aiLoading: false,
        canRequestAI: false,
        canReportIncident: false,
        showAI: false,
        ai: {}
      }), "view");
      UIComponent.getRouterFor(this)
        .getRoute("messageDetail")
        .attachPatternMatched(this._onMatched, this);
    },

    async _onMatched(oEvent) {
      const sId = oEvent.getParameter("arguments").id;
      const oView = this.getView();
      const oViewModel = oView.getModel("view");

      oViewModel.setProperty("/busy", true);
      oViewModel.setProperty("/canRequestAI", false);
      oViewModel.setProperty("/showAI", false);
      oViewModel.setProperty("/ai", {});
      this._sMessageId = sId;

      try {
        await oView.bindElement({
          path: `/Messages(${sId})`,
          parameters: { $expand: "logs,incident" }
        }).getBindingContext()?.requestObject();

        await this._loadExistingSuggestion(sId);
        this._updateActions();
      } finally {
        oViewModel.setProperty("/busy", false);
      }
    },

    _updateActions() {
      const oViewModel = this.getView().getModel("view");
      const oCtx = this.getView().getBindingContext();
      const sStatus = oCtx?.getProperty("status");
      const bHasIncident = !!oCtx?.getProperty("incident/ID");
      const bShowAI = oViewModel.getProperty("/showAI");

      oViewModel.setProperty("/canRequestAI", sStatus === "ERROR" && !bShowAI);
      oViewModel.setProperty("/canReportIncident", sStatus === "ERROR" && !bHasIncident);
    },

    async _loadExistingSuggestion(sMessageId) {
      const oModel = this.getView().getModel();
      const oBinding = oModel.bindList("/AISuggestions", null, null, null, {
        $filter: `incident/message_ID eq ${sMessageId}`,
        $orderby: "createdAt desc",
        $expand: "incident"
      });

      try {
        const aContexts = await oBinding.requestContexts(0, 1);
        if (aContexts.length) {
          this._displaySuggestion(aContexts[0].getObject());
          return;
        }
      } catch (e) {
        // fallback via incident
      }

      const oIncBinding = oModel.bindList("/Incidents", null, null, null, {
        $filter: `message_ID eq ${sMessageId}`
      });
      const aInc = await oIncBinding.requestContexts(0, 1);
      if (!aInc.length) return;

      const sIncId = aInc[0].getProperty("ID");
      const oSuggBinding = oModel.bindList("/AISuggestions", null, null, null, {
        $filter: `incident_ID eq ${sIncId}`,
        $orderby: "createdAt desc"
      });
      const aSugg = await oSuggBinding.requestContexts(0, 1);
      if (aSugg.length) {
        const oSugg = aSugg[0].getObject();
        oSugg.incident_ID = sIncId;
        this._displaySuggestion(oSugg);
      }
    },

    _displaySuggestion(oSugg) {
      const oBundle = this.getView().getModel("i18n").getResourceBundle();
      const oViewModel = this.getView().getModel("view");
      oViewModel.setProperty("/showAI", true);
      oViewModel.setProperty("/ai", {
        suggestionId: oSugg.ID,
        incidentId: oSugg.incident_ID,
        solution: oSugg.suggestedSolution,
        confidence: this.formatter.formatConfidence(oSugg.confidence),
        model: oSugg.model,
        similarFound: !!oSugg.similarIncident_ID,
        similarLabel: oSugg.similarIncident_ID ? oBundle.getText("similarCaseFound") : "",
        accepted: oSugg.acceptedByUser
      });
      this._updateActions();
    },

    async onRequestAI() {
      const oViewModel = this.getView().getModel("view");
      const oModel = this.getView().getModel();
      const oBundle = this.getView().getModel("i18n").getResourceBundle();

      oViewModel.setProperty("/aiLoading", true);

      try {
        const oBinding = oModel.bindContext("/suggestSolution(...)");
        oBinding.setParameter("messageId", this._sMessageId);
        await oBinding.execute();
        const oResult = oBinding.getBoundContext().getObject();

        oViewModel.setProperty("/showAI", true);
        oViewModel.setProperty("/ai", {
          suggestionId: oResult.suggestionId,
          incidentId: oResult.incidentId,
          solution: oResult.suggestedSolution,
          confidence: this.formatter.formatConfidence(oResult.confidence),
          model: oResult.model,
          similarFound: oResult.similarFound,
          similarLabel: oResult.similarFound ? oBundle.getText("similarCaseFound") : "",
          accepted: false
        });
        this._updateActions();

        MessageToast.show(oResult.cached
          ? oBundle.getText("aiSuggestionCached")
          : oBundle.getText("aiSuggestionReady"));
      } catch (oError) {
        const sMsg = oError.message || oBundle.getText("aiSuggestionError");
        MessageBox.error(sMsg);
        console.error("suggestSolution:", oError);
      } finally {
        oViewModel.setProperty("/aiLoading", false);
      }
    },

    async onReportIncident() {
      const oCtx = this.getView().getBindingContext();
      const oBundle = this.getView().getModel("i18n").getResourceBundle();

      try {
        const sId = await incidentHelper.createIncident(this.getView().getModel(), {
          title: `Erreur message ${oCtx.getProperty("messageId")}`,
          description: oCtx.getProperty("errorText") || "",
          severity: "HIGH",
          message_ID: this._sMessageId,
          interface_ID: oCtx.getProperty("interface_ID") || null,
          channel_ID: oCtx.getProperty("senderChannel_ID") || null
        });

        await this.getView().getElementBinding()?.requestObject();
        MessageToast.show(oBundle.getText("createIncidentSuccess"));
        UIComponent.getRouterFor(this).navTo("incidentDetail", { id: sId });
      } catch (oError) {
        MessageBox.error(oBundle.getText("createIncidentError"));
        console.error("Report incident:", oError);
      }
    },

    async onAcceptAI() {
      const oAi = this.getView().getModel("view").getProperty("/ai");
      const oModel = this.getView().getModel();
      const oBundle = this.getView().getModel("i18n").getResourceBundle();

      try {
        const oCtx = oModel.bindContext(`/AISuggestions(${oAi.suggestionId})`);
        await oCtx.requestObject();
        oCtx.getBoundContext().setProperty("acceptedByUser", true);
        await oModel.submitBatch("$auto");
        this.getView().getModel("view").setProperty("/ai/accepted", true);
        MessageToast.show(oBundle.getText("suggestionAccepted"));
      } catch (oError) {
        console.error("Accept AI:", oError);
      }
    },

    onNavBack() {
      UIComponent.getRouterFor(this).navTo("messages");
    },

    onGoToIncident() {
      const sId = this.getView().getModel("view").getProperty("/ai/incidentId")
        || this.getView().getBindingContext()?.getProperty("incident/ID");
      if (sId) {
        UIComponent.getRouterFor(this).navTo("incidentDetail", { id: sId });
      }
    }
  });
});
