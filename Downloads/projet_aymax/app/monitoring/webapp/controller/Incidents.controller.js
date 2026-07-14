sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/ui/core/UIComponent",
  "sap/ui/core/Fragment",
  "sap/ui/model/json/JSONModel",
  "sap/m/MessageToast",
  "sap/m/MessageBox",
  "po/monitoring/model/formatter",
  "po/monitoring/model/searchHelper",
  "po/monitoring/model/incidentHelper",
  "po/monitoring/model/exportHelper"
], (Controller, UIComponent, Fragment, JSONModel, MessageToast, MessageBox, formatter, searchHelper, incidentHelper, exportHelper) => {
  "use strict";

  return Controller.extend("po.monitoring.controller.Incidents", {

    formatter,

    onInit() {
      this.getView().setModel(new JSONModel({ filter: "open" }), "view");
      UIComponent.getRouterFor(this)
        .getRoute("incidents")
        .attachPatternMatched(this._onRouteMatched, this);
    },

    _onRouteMatched() {
      this._applyFiltersWhenReady();
    },

    _applyFiltersWhenReady(nRetries = 10) {
      const oBinding = this.byId("incidentsTable")?.getBinding("items");
      if (oBinding) {
        this._applyFilters();
        return;
      }
      if (nRetries > 0) {
        setTimeout(() => this._applyFiltersWhenReady(nRetries - 1), 50);
      }
    },

    onSearch(oEvent) {
      this._sSearchQuery = (oEvent.getParameter("query") || oEvent.getParameter("newValue") || "").trim();
      this._applyFilters();
    },

    onFilterChange(oEvent) {
      this.getView().getModel("view").setProperty("/filter", oEvent.getParameter("item").getKey());
      this._applyFilters();
    },

    _buildFilter() {
      const sSearch = (this._sSearchQuery || "").trim();
      const sFilterKey = this.getView().getModel("view").getProperty("/filter");
      const aParts = [];

      if (sFilterKey === "open") {
        aParts.push("status eq 'OPEN' or status eq 'IN_PROGRESS'");
      } else if (sFilterKey === "resolved") {
        aParts.push("status eq 'RESOLVED'");
      }

      const sSearchFilter = searchHelper.buildContainsFilter(["title", "description"], sSearch);
      if (sSearchFilter) aParts.push(`(${sSearchFilter})`);

      return aParts.length ? aParts.join(" and ") : undefined;
    },

    _applyFilters() {
      const oTable = this.byId("incidentsTable");
      if (!oTable) return;

      const oBinding = oTable.getBinding("items");
      if (!oBinding) return;

      oBinding.changeParameters({ $filter: this._buildFilter() });
    },

    async onExport() {
      const oBundle = this.getView().getModel("i18n").getResourceBundle();

      try {
        const nCount = await exportHelper.exportIncidents(this.getView().getModel(), this._buildFilter());
        MessageToast.show(nCount > 0
          ? oBundle.getText("exportSuccess", [nCount])
          : oBundle.getText("exportEmpty"));
      } catch (oError) {
        console.error("Export incidents:", oError);
        MessageBox.error(oBundle.getText("exportError"));
      }
    },

    onIncidentPress(oEvent) {
      const oItem = oEvent.getParameter("listItem") || oEvent.getSource();
      const sId = oItem.getBindingContext()?.getProperty("ID");
      if (sId) {
        UIComponent.getRouterFor(this).navTo("incidentDetail", { id: sId });
      }
    },

    async onOpenCreateIncident() {
      await this._openCreateDialog({});
    },

    async _openCreateDialog(oPrefill = {}) {
      if (!this._pCreateDialog) {
        this._pCreateDialog = Fragment.load({
          id: this.getView().getId(),
          name: "po.monitoring.fragment.CreateIncident",
          controller: this
        }).then((oDialog) => {
          this.getView().addDependent(oDialog);
          return oDialog;
        });
      }

      const oDialog = await this._pCreateDialog;
      if (!this._oCreateModel) {
        this._oCreateModel = new JSONModel({});
        oDialog.setModel(this._oCreateModel, "createInc");
      }

      const [aMessages, aCerts] = await Promise.all([
        this._loadErrorMessages(),
        this._loadAtRiskCertificates()
      ]);

      this._oCreateModel.setData({
        title: oPrefill.title || "",
        description: oPrefill.description || "",
        severity: oPrefill.severity || "HIGH",
        message_ID: oPrefill.message_ID || "",
        certificate_ID: oPrefill.certificate_ID || "",
        channel_ID: oPrefill.channel_ID || "",
        interface_ID: oPrefill.interface_ID || "",
        showMessageLink: !oPrefill.message_ID,
        showCertLink: !oPrefill.certificate_ID,
        messages: aMessages,
        certificates: aCerts
      });

      oDialog.open();
    },

    async _loadErrorMessages() {
      try {
        const oModel = this.getView().getModel();
        const oBinding = oModel.bindList("/Messages", null, null, null, {
          $filter: "status eq 'ERROR'",
          $orderby: "startedAt desc"
        });
        const aCtx = await oBinding.requestContexts(0, 20);
        return aCtx.map(c => {
          const m = c.getObject();
          return { ID: m.ID, label: `${m.messageId} — ${(m.errorText || "").slice(0, 50)}` };
        });
      } catch (e) {
        return [];
      }
    },

    async _loadAtRiskCertificates() {
      try {
        const oModel = this.getView().getModel();
        const oBinding = oModel.bindList("/Certificates", null, null, null, {
          $filter: "status eq 'EXPIRING_SOON' or status eq 'EXPIRED'",
          $orderby: "daysUntilExpiry"
        });
        const aCtx = await oBinding.requestContexts(0, 20);
        return aCtx.map(c => {
          const cert = c.getObject();
          return { ID: cert.ID, label: `${cert.alias} (${cert.daysUntilExpiry} j)` };
        });
      } catch (e) {
        return [];
      }
    },

    async onConfirmCreateIncident() {
      const oData = this._oCreateModel.getData();
      const oBundle = this.getView().getModel("i18n").getResourceBundle();

      if (!oData.title?.trim()) {
        MessageBox.warning(oBundle.getText("createIncidentTitleRequired"));
        return;
      }

      try {
        const sId = await incidentHelper.createIncident(this.getView().getModel(), {
          title: oData.title.trim(),
          description: oData.description,
          severity: oData.severity,
          message_ID: oData.message_ID || null,
          certificate_ID: oData.certificate_ID || null,
          channel_ID: oData.channel_ID || null,
          interface_ID: oData.interface_ID || null
        });

        this.onCancelCreateIncident();
        MessageToast.show(oBundle.getText("createIncidentSuccess"));
        this.byId("incidentsTable").getBinding("items").refresh();
        UIComponent.getRouterFor(this).navTo("incidentDetail", { id: sId });
      } catch (oError) {
        MessageBox.error(oBundle.getText("createIncidentError"));
        console.error("Create incident:", oError);
      }
    },

    onCancelCreateIncident() {
      Fragment.byId(this.getView().getId(), "createIncidentDialog")?.close();
    }
  });
});
