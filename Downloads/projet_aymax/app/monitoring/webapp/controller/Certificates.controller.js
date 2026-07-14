sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/ui/core/UIComponent",
  "sap/m/MessageToast",
  "sap/m/MessageBox",
  "po/monitoring/model/formatter",
  "po/monitoring/model/searchHelper",
  "po/monitoring/model/exportHelper"
], (Controller, UIComponent, MessageToast, MessageBox, formatter, searchHelper, exportHelper) => {
  "use strict";

  return Controller.extend("po.monitoring.controller.Certificates", {

    formatter,

    onSearch(oEvent) {
      const sQuery = (oEvent.getParameter("query") || oEvent.getParameter("newValue") || "").trim();
      const oBinding = this.byId("certificatesTable").getBinding("items");
      const sFilter = searchHelper.buildContainsFilter(["alias", "subjectDN", "issuerDN"], sQuery);
      oBinding.changeParameters({ $filter: sFilter || undefined });
    },

    onCertificatePress(oEvent) {
      const oItem = oEvent.getParameter("listItem") || oEvent.getSource();
      const sId = oItem.getBindingContext()?.getProperty("ID");
      if (sId) {
        UIComponent.getRouterFor(this).navTo("certificateDetail", { id: sId });
      }
    },

    async onExportAtRisk() {
      const oBundle = this.getView().getModel("i18n").getResourceBundle();

      try {
        const nCount = await exportHelper.exportCertificatesAtRisk(this.getView().getModel());
        MessageToast.show(nCount > 0
          ? oBundle.getText("exportSuccess", [nCount])
          : oBundle.getText("exportEmpty"));
      } catch (oError) {
        console.error("Export certificates:", oError);
        MessageBox.error(oBundle.getText("exportError"));
      }
    }
  });
});
