sap.ui.define([
  "sap/ui/model/json/JSONModel",
  "sap/ui/Device"
], (JSONModel, Device) => {
  "use strict";

  return {
    createDeviceModel() {
      const oModel = new JSONModel(Device);
      oModel.setDefaultBindingMode("OneWay");
      return oModel;
    },

    createNavModel() {
      return new JSONModel({
        selectedKey: "dashboard",
        items: [
          { key: "dashboard",    title: "Tableau de bord", icon: "sap-icon://bbyd-dashboard" },
          { key: "interfaces",   title: "Interfaces",      icon: "sap-icon://connected" },
          { key: "channels",     title: "Canaux",          icon: "sap-icon://it-host" },
          { key: "messages",     title: "Messages",        icon: "sap-icon://email" },
          { key: "certificates", title: "Certificats",     icon: "sap-icon://key" },
          { key: "incidents",    title: "Incidents",       icon: "sap-icon://alert" }
        ]
      });
    }
  };
});
