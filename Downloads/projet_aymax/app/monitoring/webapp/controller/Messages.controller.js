sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/ui/core/UIComponent",
  "sap/ui/model/json/JSONModel",
  "sap/m/MessageToast",
  "sap/m/MessageBox",
  "po/monitoring/model/formatter",
  "po/monitoring/model/searchHelper",
  "po/monitoring/model/exportHelper"
], (Controller, UIComponent, JSONModel, MessageToast, MessageBox, formatter, searchHelper, exportHelper) => {
  "use strict";

  return Controller.extend("po.monitoring.controller.Messages", {

    formatter,

    onInit() {
      this.getView().setModel(new JSONModel({ filter: "all", query: "" }), "view");
    },

    _buildFilter() {
      const oViewModel = this.getView().getModel("view");
      const sFilter = oViewModel.getProperty("/filter");
      const sQuery = (oViewModel.getProperty("/query") || "").trim();
      const aParts = [];

      if (sFilter === "errors") {
        aParts.push("status eq 'ERROR'");
      }
      const sSearch = searchHelper.buildContainsFilter(
        ["messageId", "senderComponent", "receiverComponent", "errorText", "errorCategory"],
        sQuery
      );
      if (sSearch) aParts.push(`(${sSearch})`);
      return aParts.length ? aParts.join(" and ") : undefined;
    },

    _applyFilters() {
      const oBinding = this.byId("messagesTable").getBinding("items");
      oBinding.changeParameters({ $filter: this._buildFilter() });
    },

    onSearch(oEvent) {
      const sQuery = oEvent.getParameter("query") || oEvent.getParameter("newValue") || "";
      this.getView().getModel("view").setProperty("/query", sQuery);
      this._applyFilters();
    },

    onFilterChange(oEvent) {
      const sKey = oEvent.getParameter("item").getKey();
      this.getView().getModel("view").setProperty("/filter", sKey);
      this._applyFilters();
    },

    async onExport() {
      const oBundle = this.getView().getModel("i18n").getResourceBundle();
      const sFilterKey = this.getView().getModel("view").getProperty("/filter");

      try {
        let nCount;
        if (sFilterKey === "errors") {
          nCount = await exportHelper.exportErrors(this.getView().getModel());
        } else {
          nCount = await exportHelper.exportMessages(this.getView().getModel(), this._buildFilter());
        }
        MessageToast.show(nCount > 0
          ? oBundle.getText("exportSuccess", [nCount])
          : oBundle.getText("exportEmpty"));
      } catch (oError) {
        console.error("Export messages:", oError);
        MessageBox.error(oBundle.getText("exportError"));
      }
    },

    onMessagePress(oEvent) {
      const sId = oEvent.getParameter("listItem").getBindingContext().getProperty("ID");
      UIComponent.getRouterFor(this).navTo("messageDetail", { id: sId });
    }
  });
});
