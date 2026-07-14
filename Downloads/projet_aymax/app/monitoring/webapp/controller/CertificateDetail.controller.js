sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/ui/core/UIComponent",
  "sap/ui/model/json/JSONModel",
  "sap/m/MessageToast",
  "sap/m/MessageBox",
  "po/monitoring/model/formatter",
  "po/monitoring/model/incidentHelper"
], (Controller, UIComponent, JSONModel, MessageToast, MessageBox, formatter, incidentHelper) => {
  "use strict";

  return Controller.extend("po.monitoring.controller.CertificateDetail", {

    formatter,

    onInit() {
      this.getView().setModel(new JSONModel({}), "detail");
      UIComponent.getRouterFor(this)
        .getRoute("certificateDetail")
        .attachPatternMatched(this._onMatched, this);
    },

    async _onMatched(oEvent) {
      this._sCertId = oEvent.getParameter("arguments").id;
      await this._loadCertificate(this._sCertId);
    },

    async _loadCertificate(sId) {
      const oDetailModel = this.getView().getModel("detail");
      oDetailModel.setProperty("/busy", true);

      try {
        const oModel = this.getView().getModel();
        const oCtx = oModel.bindContext(`/Certificates(${sId})`);
        await oCtx.requestObject();
        const oCert = oCtx.getBoundContext().getObject();

        let sChannelName = "";
        if (oCert.channel_ID) {
          const oChCtx = oModel.bindContext(`/Channels(${oCert.channel_ID})`);
          await oChCtx.requestObject();
          sChannelName = oChCtx.getBoundContext().getProperty("channelId") || "";
        }

        const aIncidents = await this._loadIncidents(sId);
        const bHasOpenIncident = aIncidents.some(i =>
          i.status === "OPEN" || i.status === "IN_PROGRESS"
        );
        const bAtRisk = oCert.status === "EXPIRING_SOON" || oCert.status === "EXPIRED";

        oDetailModel.setData({
          busy: false,
          ID: oCert.ID,
          alias: oCert.alias,
          subjectDN: oCert.subjectDN,
          issuerDN: oCert.issuerDN,
          validFrom: oCert.validFrom,
          validTo: oCert.validTo,
          status: oCert.status,
          statusLabel: formatter.formatStatusLabel(oCert.status),
          daysUntilExpiry: oCert.daysUntilExpiry,
          keystoreView: oCert.keystoreView,
          channel_ID: oCert.channel_ID,
          channelName: sChannelName,
          hasChannel: !!oCert.channel_ID,
          canReportIncident: bAtRisk && !bHasOpenIncident,
          incidents: aIncidents.map(i => ({
            ...i,
            severityLabel: formatter.formatStatusLabel(i.severity),
            statusLabel: formatter.formatStatusLabel(i.status)
          }))
        });
      } catch (oError) {
        console.error("Chargement certificat:", oError);
        oDetailModel.setData({
          busy: false,
          alias: "—",
          subjectDN: oError.message || "Certificat introuvable",
          incidents: []
        });
      }
    },

    async _loadIncidents(sCertId) {
      const oModel = this.getView().getModel();
      const oBinding = oModel.bindList("/Incidents", null, null, null, {
        $filter: `certificate_ID eq ${sCertId}`,
        $orderby: "createdAt desc"
      });
      const aCtx = await oBinding.requestContexts(0, 10);
      return aCtx.map(c => c.getObject());
    },

    onNavBack() {
      UIComponent.getRouterFor(this).navTo("certificates");
    },

    onGoToChannel() {
      const sId = this.getView().getModel("detail").getProperty("/channel_ID");
      if (sId) {
        UIComponent.getRouterFor(this).navTo("channelDetail", { id: sId });
      }
    },

    onIncidentPress(oEvent) {
      const sId = oEvent.getSource().getBindingContext("detail").getProperty("ID");
      if (sId) {
        UIComponent.getRouterFor(this).navTo("incidentDetail", { id: sId });
      }
    },

    async onReportIncident() {
      const oDetail = this.getView().getModel("detail");
      const oBundle = this.getView().getModel("i18n").getResourceBundle();
      const nDays = oDetail.getProperty("/daysUntilExpiry");
      const sAlias = oDetail.getProperty("/alias");
      const sStatus = oDetail.getProperty("/status");

      const sTitle = sStatus === "EXPIRED"
        ? `Certificat ${sAlias} expiré`
        : `Certificat ${sAlias} expire dans ${nDays} jours`;

      try {
        const sId = await incidentHelper.createIncident(this.getView().getModel(), {
          title: sTitle,
          description: oDetail.getProperty("/subjectDN") || "",
          severity: sStatus === "EXPIRED" ? "HIGH" : "MEDIUM",
          certificate_ID: this._sCertId,
          channel_ID: oDetail.getProperty("/channel_ID") || null
        });

        MessageToast.show(oBundle.getText("createIncidentSuccess"));
        UIComponent.getRouterFor(this).navTo("incidentDetail", { id: sId });
      } catch (oError) {
        MessageBox.error(oBundle.getText("createIncidentError"));
        console.error("Report certificate incident:", oError);
      }
    }
  });
});
