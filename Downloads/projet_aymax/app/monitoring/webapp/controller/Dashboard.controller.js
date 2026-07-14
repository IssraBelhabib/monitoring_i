sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/ui/core/UIComponent",
  "sap/ui/model/json/JSONModel",
  "sap/m/MessageToast",
  "sap/m/MessageBox",
  "po/monitoring/model/formatter",
  "po/monitoring/model/exportHelper"
], (Controller, UIComponent, JSONModel, MessageToast, MessageBox, formatter, exportHelper) => {
  "use strict";

  return Controller.extend("po.monitoring.controller.Dashboard", {

    formatter,

    onInit() {
      this._oDashModel = new JSONModel(this._emptyDashData());
      this.getView().setModel(this._oDashModel, "dash");

      const oRouter = UIComponent.getRouterFor(this);
      oRouter.getRoute("dashboard").attachPatternMatched(this._onRouteMatched, this);
      this.getOwnerComponent().getEventBus().subscribe("po", "syncComplete", this._refresh, this);
    },

    onExit() {
      this.getOwnerComponent().getEventBus().unsubscribe("po", "syncComplete", this._refresh, this);
    },

    _emptyDashData() {
      return {
        errorMessage: "",
        interfaces: "—",
        messages: "—",
        errors: "—",
        certificatesAtRisk: "—",
        openIncidents: "—",
        unreadNotifications: "—",
        successRate: 0,
        globalErrorRate: 0,
        avgLatencyMs: 0,
        activeChannels: 0,
        errorChannels: 0,
        orbs: [],
        messagesByStatus: [],
        channelsByState: [],
        incidentsBySeverity: [],
        topErrorInterfaces: [],
        metrics: [],
        recentErrors: [],
        expiringCerts: [],
        activeRules: []
      };
    },

    _onRouteMatched() {
      this._refresh();
    },

    async _refresh() {
      this._oDashModel.setProperty("/errorMessage", "");
      try {
        await Promise.all([
          this._loadKpis(),
          this._loadStats(),
          this._loadMetrics(),
          this._loadRecentErrors(),
          this._loadExpiringCerts(),
          this._loadActiveRules()
        ]);
      } catch (oError) {
        console.error("Dashboard refresh:", oError);
        this._oDashModel.setProperty("/errorMessage", oError.message || "Erreur chargement tableau de bord");
      }
    },

    _buildOrbs(oStats) {
      const orbs = [
        { label: "Succès", pct: oStats.successRate, display: `${oStats.successRate || 0}%`, color: "#2ecc71" },
        { label: "Erreurs", pct: oStats.globalErrorRate, display: `${oStats.globalErrorRate || 0}%`, color: "#e74c3c" },
        { label: "Canaux actifs", pct: this._ratio(oStats.activeChannels, oStats.activeChannels + oStats.errorChannels + (oStats.stoppedChannels || 0)), display: String(oStats.activeChannels || 0), color: "#3498db" },
        { label: "Incidents", pct: Math.min(100, (oStats.openIncidents || 0) * 25), display: String(oStats.openIncidents || 0), color: "#f39c12" }
      ];
      return orbs.map(o => ({
        label: o.label,
        display: o.display,
        html: `<div class="poOrbRing" style="${this._orbStyle(o.pct, o.color)}"><span class="poOrbValue">${o.display}</span></div>`
      }));
    },

    _ratio(part, total) {
      return total ? Math.round((part / total) * 100) : 0;
    },

    _orbStyle(pct, color) {
      const p = Math.min(100, Math.max(0, Number(pct) || 0));
      return `background: radial-gradient(closest-side, #1a2332 78%, transparent 79%), conic-gradient(${color} ${p}%, #2a3441 ${p}%);`;
    },

    async _loadKpis() {
      const oModel = this.getView().getModel();
      const aCounts = await Promise.all([
        this._count(oModel, "/Interfaces"),
        this._count(oModel, "/Messages"),
        this._count(oModel, "/Messages", "status eq 'ERROR'"),
        this._count(oModel, "/Certificates", "status eq 'EXPIRING_SOON' or status eq 'EXPIRED'"),
        this._count(oModel, "/Incidents", "status eq 'OPEN' or status eq 'IN_PROGRESS'"),
        this._countNotifications(oModel)
      ]);

      this._oDashModel.setProperty("/interfaces", aCounts[0]);
      this._oDashModel.setProperty("/messages", aCounts[1]);
      this._oDashModel.setProperty("/errors", aCounts[2]);
      this._oDashModel.setProperty("/certificatesAtRisk", aCounts[3]);
      this._oDashModel.setProperty("/openIncidents", aCounts[4]);
      this._oDashModel.setProperty("/unreadNotifications", aCounts[5]);
    },

    async _loadStats() {
      const oModel = this.getView().getModel();
      const oBinding = oModel.bindContext("/getDashboardStats(...)");
      await oBinding.execute();
      const oStats = oBinding.getBoundContext().getObject();

      this._oDashModel.setProperty("/successRate", oStats.successRate || 0);
      this._oDashModel.setProperty("/globalErrorRate", oStats.globalErrorRate || 0);
      this._oDashModel.setProperty("/avgLatencyMs", oStats.avgLatencyMs || 0);
      this._oDashModel.setProperty("/activeChannels", oStats.activeChannels || 0);
      this._oDashModel.setProperty("/errorChannels", oStats.errorChannels || 0);
      this._oDashModel.setProperty("/messagesByStatus", oStats.messagesByStatus || []);
      this._oDashModel.setProperty("/channelsByState", oStats.channelsByState || []);
      this._oDashModel.setProperty("/incidentsBySeverity", oStats.incidentsBySeverity || []);
      this._oDashModel.setProperty("/topErrorInterfaces", oStats.topErrorInterfaces || []);
      this._oDashModel.setProperty("/orbs", this._buildOrbs(oStats));
    },

    async _loadMetrics() {
      const oModel = this.getView().getModel();
      const oBinding = oModel.bindList("/DashboardMetrics", null, null, null, {
        $expand: "interface",
        $orderby: "interface_ID,metricType"
      });
      const aContexts = await oBinding.requestContexts(0, 50);
      this._oDashModel.setProperty("/metrics", aContexts.map((oCtx) => {
        const oRow = oCtx.getObject();
        return {
          interfaceId: oRow.interface_ID,
          interfaceName: oRow.interface?.name || "—",
          metricLabel: formatter.formatMetricType(oRow.metricType),
          metricValue: formatter.formatMetricValue(oRow.value, oRow.metricType),
          count: oRow.count
        };
      }));
    },

    async _loadRecentErrors() {
      const oModel = this.getView().getModel();
      const oBinding = oModel.bindList("/Messages", null, null, null, {
        $filter: "status eq 'ERROR'",
        $orderby: "startedAt desc"
      });
      const aContexts = await oBinding.requestContexts(0, 5);
      this._oDashModel.setProperty("/recentErrors", aContexts.map(c => {
        const oMsg = c.getObject();
        return {
          ID: oMsg.ID,
          messageId: oMsg.messageId,
          errorText: oMsg.errorText,
          startedAt: oMsg.startedAt
        };
      }));
    },

    async _loadExpiringCerts() {
      const oModel = this.getView().getModel();
      const oBinding = oModel.bindList("/Certificates", null, null, null, {
        $filter: "status eq 'EXPIRING_SOON' or status eq 'EXPIRED'",
        $orderby: "daysUntilExpiry"
      });
      const aContexts = await oBinding.requestContexts(0, 10);
      this._oDashModel.setProperty("/expiringCerts", aContexts.map(c => c.getObject()));
    },

    async _loadActiveRules() {
      const oModel = this.getView().getModel();
      const oBinding = oModel.bindList("/NotificationRules", null, null, null, {
        $filter: "active eq true"
      });
      const aContexts = await oBinding.requestContexts(0, 20);
      this._oDashModel.setProperty("/activeRules", aContexts.map(c => c.getObject()));
    },

    async _countNotifications(oModel) {
      const oBinding = oModel.bindList("/Notifications", null, null, null, {
        $filter: "read eq false"
      });
      const aContexts = await oBinding.requestContexts(0, 100);
      return aContexts.length;
    },

    async _count(oModel, sPath, sFilter) {
      const oListBinding = oModel.bindList(sPath, null, null, null, {
        $count: true,
        ...(sFilter && { $filter: sFilter })
      });
      const oCtx = oListBinding.getHeaderContext();
      await oCtx.requestObject("$count");
      return oCtx.getProperty("$count");
    },

    onMessagePress(oEvent) {
      const sId = oEvent.getSource().getBindingContext("dash")?.getProperty("ID");
      if (sId) {
        UIComponent.getRouterFor(this).navTo("messageDetail", { id: sId });
      }
    },

    onTopInterfacePress(oEvent) {
      const sId = oEvent.getSource().getBindingContext("dash")?.getProperty("interfaceId");
      if (sId) {
        UIComponent.getRouterFor(this).navTo("interfaceDetail", { id: sId });
      }
    },

    onCertificatePress(oEvent) {
      const sId = oEvent.getSource().getBindingContext("dash")?.getProperty("ID");
      if (sId) {
        UIComponent.getRouterFor(this).navTo("certificateDetail", { id: sId });
      }
    },

    async onExportReport(oEvent) {
      const sKey = oEvent.getParameter("item").getKey();
      const oBundle = this.getView().getModel("i18n").getResourceBundle();
      const oModel = this.getView().getModel();

      try {
        let nCount = 0;
        if (sKey === "errors") {
          nCount = await exportHelper.exportErrors(oModel);
        } else if (sKey === "incidents") {
          nCount = await exportHelper.exportIncidents(
            oModel,
            "status eq 'OPEN' or status eq 'IN_PROGRESS'"
          );
        } else if (sKey === "certificates") {
          nCount = await exportHelper.exportCertificatesAtRisk(oModel);
        }
        MessageToast.show(nCount > 0
          ? oBundle.getText("exportSuccess", [nCount])
          : oBundle.getText("exportEmpty"));
      } catch (oError) {
        console.error("Export rapport:", oError);
        MessageBox.error(oBundle.getText("exportError"));
      }
    }
  });
});
