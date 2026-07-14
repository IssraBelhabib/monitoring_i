sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/ui/core/UIComponent",
  "sap/ui/model/json/JSONModel",
  "po/monitoring/model/formatter"
], (Controller, UIComponent, JSONModel, formatter) => {
  "use strict";

  return Controller.extend("po.monitoring.controller.InterfaceDetail", {

    formatter,

    onInit() {
      this.getView().setModel(new JSONModel({ busy: false, title: "" }), "view");
      UIComponent.getRouterFor(this)
        .getRoute("interfaceDetail")
        .attachPatternMatched(this._onMatched, this);
    },

    async _onMatched(oEvent) {
      const sId = oEvent.getParameter("arguments").id;
      const oView = this.getView();
      oView.getModel("view").setProperty("/busy", true);

      try {
        const oCtx = oView.bindElement({
          path: `/Interfaces(${sId})`,
          parameters: { $expand: "channels,messages" },
          events: {
            change: () => {
              const sName = oView.getBindingContext()?.getProperty("name") || "";
              oView.getModel("view").setProperty("/title", sName);
              oView.getModel("view").setProperty("/busy", false);
            }
          }
        });
        await oCtx.getBindingContext()?.requestObject();
      } finally {
        oView.getModel("view").setProperty("/busy", false);
      }
    },

    onNavBack() {
      UIComponent.getRouterFor(this).navTo("interfaces");
    },

    onMessagePress(oEvent) {
      const sId = oEvent.getSource().getBindingContext().getProperty("ID");
      UIComponent.getRouterFor(this).navTo("messageDetail", { id: sId });
    },

    onChannelPress(oEvent) {
      const sId = oEvent.getSource().getBindingContext().getProperty("ID");
      if (sId) {
        UIComponent.getRouterFor(this).navTo("channelDetail", { id: sId });
      }
    }
  });
});
