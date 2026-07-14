sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/ui/core/UIComponent",
  "po/monitoring/model/formatter",
  "po/monitoring/model/searchHelper"
], (Controller, UIComponent, formatter, searchHelper) => {
  "use strict";

  return Controller.extend("po.monitoring.controller.Interfaces", {

    formatter,

    onSearch(oEvent) {
      const sQuery = (oEvent.getParameter("query") || oEvent.getParameter("newValue") || "").trim();
      const oBinding = this.byId("interfacesTable").getBinding("items");
      const sFilter = searchHelper.buildContainsFilter(
        ["name", "senderComponent", "receiverComponent", "namespace"],
        sQuery
      );
      oBinding.changeParameters({ $filter: sFilter || undefined });
    },

    onInterfacePress(oEvent) {
      const sId = oEvent.getParameter("listItem").getBindingContext().getProperty("ID");
      UIComponent.getRouterFor(this).navTo("interfaceDetail", { id: sId });
    }
  });
});
