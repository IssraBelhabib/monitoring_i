sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/ui/core/UIComponent",
  "po/monitoring/model/formatter",
  "po/monitoring/model/searchHelper"
], (Controller, UIComponent, formatter, searchHelper) => {
  "use strict";

  return Controller.extend("po.monitoring.controller.Channels", {

    formatter,

    onSearch(oEvent) {
      const sQuery = (oEvent.getParameter("query") || oEvent.getParameter("newValue") || "").trim();
      const oBinding = this.byId("channelsTable").getBinding("items");
      const sFilter = searchHelper.buildContainsFilter(
        ["channelId", "component", "adapterType", "lastError"],
        sQuery
      );
      oBinding.changeParameters({ $filter: sFilter || undefined });
    },

    onChannelPress(oEvent) {
      const oItem = oEvent.getParameter("listItem") || oEvent.getSource();
      const sId = oItem.getBindingContext()?.getProperty("ID");
      if (sId) {
        UIComponent.getRouterFor(this).navTo("channelDetail", { id: sId });
      }
    }
  });
});
