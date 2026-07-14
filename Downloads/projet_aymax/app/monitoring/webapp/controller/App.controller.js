sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/ui/core/UIComponent",
  "sap/ui/core/Fragment",
  "sap/ui/model/json/JSONModel",
  "sap/m/MessageBox",
  "sap/m/MessageToast",
  "po/monitoring/model/models",
  "po/monitoring/model/formatter"
], (Controller, UIComponent, Fragment, JSONModel, MessageBox, MessageToast, models, formatter) => {
  "use strict";

  const NOTIF_POLL_MS = 30000;
  const SYNC_STATUS_POLL_MS = 15000;
  const SEARCH_DEBOUNCE_MS = 350;

  return Controller.extend("po.monitoring.controller.App", {

    formatter,

    onInit() {
      this._oNavModel = models.createNavModel();
      this.getView().setModel(this._oNavModel, "nav");
      this._oNotifModel = new JSONModel({ count: 0, items: [] });
      this.getView().setModel(this._oNotifModel, "notif");
      this._oSearchModel = new JSONModel({ suggestions: [], results: [], total: 0, query: "" });
      this.getView().setModel(this._oSearchModel, "search");
      this._oSyncModel = new JSONModel({
        lastSyncAt: null,
        busy: false,
        autoPollEnabled: true,
        autoPollIntervalSec: 120,
        lastError: null,
        mode: "local"
      });
      this.getView().setModel(this._oSyncModel, "sync");
      this._iPreviousCount = 0;
      this._iSearchTimer = null;
      this._sLastKnownSyncAt = null;

      const oRouter = UIComponent.getRouterFor(this);
      oRouter.attachRouteMatched(this._onRouteMatched, this);

      this._loadNotifications();
      this._refreshSyncStatus();
      this._iNotifTimer = setInterval(() => this._loadNotifications({ silent: true }), NOTIF_POLL_MS);
      this._iSyncStatusTimer = setInterval(() => this._refreshSyncStatus({ detectAuto: true }), SYNC_STATUS_POLL_MS);
    },

    onExit() {
      if (this._iNotifTimer) clearInterval(this._iNotifTimer);
      if (this._iSyncStatusTimer) clearInterval(this._iSyncStatusTimer);
      if (this._iSearchTimer) clearTimeout(this._iSearchTimer);
    },

    _getNotificationsUrl() {
      const oModel = this.getView().getModel();
      let sBase = "";
      try {
        sBase = oModel.getServiceUrl() || "/monitoring/";
      } catch (e) {
        sBase = "/monitoring/";
      }
      if (!sBase.endsWith("/")) sBase += "/";
      return `${sBase}Notifications?$orderby=createdAt%20desc&$top=50`;
    },

    async _fetchNotifications() {
      const oResponse = await fetch(this._getNotificationsUrl(), {
        headers: { Accept: "application/json" }
      });
      if (!oResponse.ok) {
        throw new Error(`Notifications HTTP ${oResponse.status}`);
      }
      const oData = await oResponse.json();
      return (oData.value || []).filter(n => n && n.read === false);
    },

    _onRouteMatched(oEvent) {
      const sRoute = oEvent.getParameter("name");
      const mKeys = {
        dashboard: "dashboard",
        interfaces: "interfaces",
        interfaceDetail: "interfaces",
        channels: "channels",
        channelDetail: "channels",
        messages: "messages",
        messageDetail: "messages",
        certificates: "certificates",
        certificateDetail: "certificates",
        incidents: "incidents",
        incidentDetail: "incidents"
      };
      this._oNavModel.setProperty("/selectedKey", mKeys[sRoute] || "dashboard");
    },

    onMenuButtonPressed() {
      const oToolPage = this.byId("toolPage");
      oToolPage.setSideExpanded(!oToolPage.getSideExpanded());
    },

    onNavItemSelect(oEvent) {
      const sKey = oEvent.getParameter("item").getKey();
      const oRouter = UIComponent.getRouterFor(this);
      const mRoutes = {
        dashboard: "dashboard",
        interfaces: "interfaces",
        channels: "channels",
        messages: "messages",
        certificates: "certificates",
        incidents: "incidents"
      };
      oRouter.navTo(mRoutes[sKey] || "dashboard");
    },

    onGlobalSearchSuggest(oEvent) {
      const sQuery = oEvent.getParameter("newValue") || "";
      if (this._iSearchTimer) {
        clearTimeout(this._iSearchTimer);
      }
      if (sQuery.trim().length < 2) {
        this._oSearchModel.setProperty("/suggestions", []);
        return;
      }
      this._iSearchTimer = setTimeout(() => this._fetchSearchSuggestions(sQuery), SEARCH_DEBOUNCE_MS);
    },

    async onGlobalSearch(oEvent) {
      const sQuery = oEvent.getParameter("query") || oEvent.getParameter("newValue") || "";
      if (!sQuery.trim()) return;
      await this._runSearch(sQuery.trim());
    },

    async _fetchSearchSuggestions(sQuery) {
      try {
        const oData = await this._executeSearch(sQuery);
        const aSuggestions = (oData.results || []).slice(0, 6).map((r, i) => ({
          key: String(i),
          text: r.title,
          description: `${this.formatter.formatEntityType(r.entityType)} · ${r.subtitle}`
        }));
        this._oSearchModel.setProperty("/suggestions", aSuggestions);
      } catch (oError) {
        console.error("Suggestions recherche:", oError);
        this._oSearchModel.setProperty("/suggestions", []);
      }
    },

    async _runSearch(sQuery) {
      try {
        const oData = await this._executeSearch(sQuery);
        this._oSearchModel.setData({
          suggestions: [],
          results: oData.results || [],
          total: oData.total || 0,
          query: sQuery
        });
        await this._openSearchDialog();
      } catch (oError) {
        console.error("Recherche:", oError);
        MessageBox.error(this.getView().getModel("i18n").getResourceBundle().getText("searchError"));
      }
    },

    async _executeSearch(sQuery) {
      const oModel = this.getView().getModel();
      const oBinding = oModel.bindContext("/search(...)");
      oBinding.setParameter("query", sQuery);
      await oBinding.execute();
      return oBinding.getBoundContext().getObject();
    },

    async _openSearchDialog() {
      if (!this._pSearchDialog) {
        this._pSearchDialog = Fragment.load({
          id: this.getView().getId(),
          name: "po.monitoring.fragment.SearchResults",
          controller: this
        }).then(oDialog => {
          this.getView().addDependent(oDialog);
          return oDialog;
        });
      }
      const oDialog = await this._pSearchDialog;
      oDialog.open();
    },

    onCloseSearch() {
      Fragment.byId(this.getView().getId(), "searchResultsDialog")?.close();
    },

    onSearchResultPress(oEvent) {
      const oItem = oEvent.getParameter("listItem").getBindingContext("search").getObject();
      this.onCloseSearch();
      this._navigateToSearchResult(oItem);
    },

    _navigateToSearchResult(oItem) {
      const oRouter = UIComponent.getRouterFor(this);
      const mRoutes = {
        INTERFACE: () => oRouter.navTo("interfaceDetail", { id: oItem.entityId }),
        MESSAGE: () => oRouter.navTo("messageDetail", { id: oItem.entityId }),
        CHANNEL: () => oRouter.navTo("channelDetail", { id: oItem.entityId }),
        INCIDENT: () => oRouter.navTo("incidentDetail", { id: oItem.entityId }),
        CERTIFICATE: () => oRouter.navTo("certificateDetail", { id: oItem.entityId })
      };
      (mRoutes[oItem.entityType] || mRoutes.INTERFACE)();
    },

    async _loadNotifications(oOptions = {}) {
      const { silent = false, showPanel = false, pulse = false } = oOptions;

      try {
        const aItems = await this._fetchNotifications();
        const iCount = aItems.length;
        const bHasNew = iCount > this._iPreviousCount;

        this._oNotifModel.setData({ count: iCount, items: aItems });
        this._iPreviousCount = iCount;

        if ((showPanel || (!silent && bHasNew)) && iCount > 0) {
          this._openNotificationPanel();
        }
      } catch (oError) {
        console.error("Chargement notifications:", oError);
        this._oNotifModel.setData({ count: 0, items: [] });
      }
    },

    _openNotificationPanel() {
      const oPopover = this.byId("notifPopover");
      const oShellBar = this.byId("shellBar");
      if (oPopover && oShellBar && !oPopover.isOpen()) {
        oPopover.openBy(oShellBar);
      }
    },

    onOpenNotifications() {
      const oPopover = this.byId("notifPopover");
      const oShellBar = this.byId("shellBar");

      this._loadNotifications({ silent: true }).then(() => {
        if (oPopover.isOpen()) {
          oPopover.close();
        } else {
          oPopover.openBy(oShellBar);
        }
      });
    },

    async _markNotificationRead(sId) {
      const oModel = this.getView().getModel();
      const oCtx = oModel.bindContext(`/Notifications(${sId})`);
      await oCtx.requestObject();
      oCtx.getBoundContext().setProperty("read", true);
      await oModel.submitBatch("$auto");
    },

    async onNotificationPress(oEvent) {
      const oItem = oEvent.getSource().getBindingContext("notif").getObject();

      try {
        await this._markNotificationRead(oItem.ID);
      } catch (oError) {
        console.error("Marquage notification:", oError);
      }

      await this._loadNotifications({ silent: true });
      this.byId("notifPopover").close();

      const oRouter = UIComponent.getRouterFor(this);
      if (oItem.incident_ID) {
        oRouter.navTo("incidentDetail", { id: oItem.incident_ID });
      } else if (oItem.message_ID) {
        oRouter.navTo("messageDetail", { id: oItem.message_ID });
      } else if (oItem.interface_ID) {
        oRouter.navTo("interfaceDetail", { id: oItem.interface_ID });
      } else if (oItem.certificate_ID) {
        oRouter.navTo("certificateDetail", { id: oItem.certificate_ID });
      } else if (oItem.channel_ID) {
        oRouter.navTo("channelDetail", { id: oItem.channel_ID });
      }
    },

    async onMarkAllRead() {
      const oModel = this.getView().getModel();

      try {
        const oBinding = oModel.bindContext("/markAllNotificationsRead(...)");
        await oBinding.execute();
        this._iPreviousCount = 0;
        await this._loadNotifications({ silent: true });
      } catch (oError) {
        MessageBox.error(this.getView().getModel("i18n").getResourceBundle().getText("syncError"));
      }
      this.byId("notifPopover").close();
    },

    async onSyncPO() {
      const oBundle = this.getView().getModel("i18n").getResourceBundle();
      const oModel = this.getView().getModel();

      this._oSyncModel.setProperty("/busy", true);

      try {
        const oBinding = oModel.bindContext("/syncFromPO(...)");
        await oBinding.execute();
        const oResult = oBinding.getBoundContext().getObject();

        if (oResult.skipped) {
          MessageToast.show(oBundle.getText("syncSkipped"));
        } else {
          const nAuto = oResult.autoIncidentsCreated || 0;
          MessageToast.show(nAuto > 0
            ? oBundle.getText("syncSuccessWithIncidents", [
              oResult.interfaces,
              oResult.messages,
              oResult.unreadNotifications,
              nAuto
            ])
            : oBundle.getText("syncSuccess", [
              oResult.interfaces,
              oResult.messages,
              oResult.unreadNotifications
            ]));
        }

        await this._refreshSyncStatus();
      } catch (oError) {
        console.error("syncFromPO:", oError);
        MessageBox.error(oBundle.getText("syncError"));
        await this._refreshSyncStatus();
        return;
      } finally {
        this._oSyncModel.setProperty("/busy", false);
      }

      this._iPreviousCount = 0;
      await this._loadNotifications({ showPanel: true });
      this.getOwnerComponent().getEventBus().publish("po", "syncComplete");
    },

    async _refreshSyncStatus(oOptions = {}) {
      const { detectAuto = false } = oOptions;
      try {
        const oModel = this.getView().getModel();
        const oBinding = oModel.bindContext("/getSyncStatus(...)");
        await oBinding.execute();
        const oStatus = oBinding.getBoundContext().getObject();

        const sPrev = this._sLastKnownSyncAt;
        const sNext = oStatus.lastSyncAt || null;

        this._oSyncModel.setData({
          lastSyncAt: sNext,
          busy: !!oStatus.syncing,
          autoPollEnabled: !!oStatus.autoPollEnabled,
          autoPollIntervalSec: oStatus.autoPollIntervalSec || 120,
          lastError: oStatus.lastError || null,
          mode: oStatus.mode || "local"
        });

        if (detectAuto && sNext && sPrev && sNext !== sPrev) {
          this._sLastKnownSyncAt = sNext;
          this._iPreviousCount = 0;
          await this._loadNotifications({ silent: true });
          this.getOwnerComponent().getEventBus().publish("po", "syncComplete");
        } else {
          this._sLastKnownSyncAt = sNext;
        }
      } catch (oError) {
        console.error("getSyncStatus:", oError);
      }
    }
  });
});
