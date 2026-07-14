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

  return Controller.extend("po.monitoring.controller.ChannelDetail", {

    formatter,

    onInit() {
      this.getView().setModel(new JSONModel({}), "detail");
      UIComponent.getRouterFor(this)
        .getRoute("channelDetail")
        .attachPatternMatched(this._onMatched, this);
    },

    async _onMatched(oEvent) {
      this._sChannelId = oEvent.getParameter("arguments").id;
      await this._loadChannel(this._sChannelId);
    },

    async _loadChannel(sId) {
      const oDetailModel = this.getView().getModel("detail");
      oDetailModel.setProperty("/busy", true);

      try {
        const oModel = this.getView().getModel();
        const oCtx = oModel.bindContext(`/Channels(${sId})`);
        await oCtx.requestObject();
        const oChannel = oCtx.getBoundContext().getObject();

        let sInterfaceName = "";
        if (oChannel.interface_ID) {
          const oIfcCtx = oModel.bindContext(`/Interfaces(${oChannel.interface_ID})`);
          await oIfcCtx.requestObject();
          sInterfaceName = oIfcCtx.getBoundContext().getProperty("name") || "";
        }

        const [aMessages, aIncidents, aCertificates] = await Promise.all([
          this._loadMessages(sId),
          this._loadIncidents(sId),
          this._loadCertificates(sId)
        ]);

        const bHasOpenIncident = aIncidents.some(i =>
          i.status === "OPEN" || i.status === "IN_PROGRESS"
        );

        oDetailModel.setData({
          busy: false,
          ID: oChannel.ID,
          channelId: oChannel.channelId,
          adapterType: oChannel.adapterType,
          direction: oChannel.direction,
          directionLabel: formatter.formatDirection(oChannel.direction),
          component: oChannel.component,
          party: oChannel.party,
          state: oChannel.state,
          stateLabel: formatter.formatStatusLabel(oChannel.state),
          lastError: oChannel.lastError,
          lastErrorAt: oChannel.lastErrorAt,
          interface_ID: oChannel.interface_ID,
          interfaceName: sInterfaceName,
          hasInterface: !!oChannel.interface_ID,
          canReportIncident: oChannel.state === "ERROR" && !bHasOpenIncident,
          messages: aMessages,
          incidents: aIncidents.map(i => ({
            ...i,
            severityLabel: formatter.formatStatusLabel(i.severity),
            statusLabel: formatter.formatStatusLabel(i.status)
          })),
          certificates: aCertificates.map(c => ({
            ...c,
            statusLabel: formatter.formatStatusLabel(c.status)
          }))
        });
      } catch (oError) {
        console.error("Chargement canal:", oError);
        oDetailModel.setData({
          busy: false,
          channelId: "—",
          lastError: oError.message || "Canal introuvable",
          messages: [],
          incidents: [],
          certificates: []
        });
      }
    },

    async _loadMessages(sChannelId) {
      const oModel = this.getView().getModel();
      const oBinding = oModel.bindList("/Messages", null, null, null, {
        $filter: `senderChannel_ID eq ${sChannelId} or receiverChannel_ID eq ${sChannelId}`,
        $orderby: "startedAt desc"
      });
      const aCtx = await oBinding.requestContexts(0, 20);
      return aCtx.map(c => c.getObject());
    },

    async _loadIncidents(sChannelId) {
      const oModel = this.getView().getModel();
      const oBinding = oModel.bindList("/Incidents", null, null, null, {
        $filter: `channel_ID eq ${sChannelId}`,
        $orderby: "createdAt desc"
      });
      const aCtx = await oBinding.requestContexts(0, 10);
      return aCtx.map(c => c.getObject());
    },

    async _loadCertificates(sChannelId) {
      const oModel = this.getView().getModel();
      const oBinding = oModel.bindList("/Certificates", null, null, null, {
        $filter: `channel_ID eq ${sChannelId}`,
        $orderby: "daysUntilExpiry"
      });
      const aCtx = await oBinding.requestContexts(0, 10);
      return aCtx.map(c => c.getObject());
    },

    onNavBack() {
      UIComponent.getRouterFor(this).navTo("channels");
    },

    onGoToInterface() {
      const sId = this.getView().getModel("detail").getProperty("/interface_ID");
      if (sId) {
        UIComponent.getRouterFor(this).navTo("interfaceDetail", { id: sId });
      }
    },

    onMessagePress(oEvent) {
      const sId = oEvent.getSource().getBindingContext("detail").getProperty("ID");
      if (sId) {
        UIComponent.getRouterFor(this).navTo("messageDetail", { id: sId });
      }
    },

    onIncidentPress(oEvent) {
      const sId = oEvent.getSource().getBindingContext("detail").getProperty("ID");
      if (sId) {
        UIComponent.getRouterFor(this).navTo("incidentDetail", { id: sId });
      }
    },

    onCertificatePress(oEvent) {
      const sId = oEvent.getSource().getBindingContext("detail").getProperty("ID");
      if (sId) {
        UIComponent.getRouterFor(this).navTo("certificateDetail", { id: sId });
      }
    },

    async onReportIncident() {
      const oDetail = this.getView().getModel("detail");
      const oBundle = this.getView().getModel("i18n").getResourceBundle();

      try {
        const sId = await incidentHelper.createIncident(this.getView().getModel(), {
          title: `Canal en erreur — ${oDetail.getProperty("/channelId")}`,
          description: oDetail.getProperty("/lastError") || "",
          severity: "HIGH",
          channel_ID: this._sChannelId,
          interface_ID: oDetail.getProperty("/interface_ID") || null
        });

        MessageToast.show(oBundle.getText("createIncidentSuccess"));
        UIComponent.getRouterFor(this).navTo("incidentDetail", { id: sId });
      } catch (oError) {
        MessageBox.error(oBundle.getText("createIncidentError"));
        console.error("Report channel incident:", oError);
      }
    }
  });
});
