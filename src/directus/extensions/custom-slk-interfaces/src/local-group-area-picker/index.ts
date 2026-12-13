import type { DirectusInterfaceConfig } from "../types";
import InterfaceComponent from "./interface.vue";

const config: DirectusInterfaceConfig = {
  id: "local-group-area-picker",
  name: "Local Group Area Picker",
  icon: "place",
  description: "Search the Stadt.Land.Zahl place directory and select its ARS.",
  component: InterfaceComponent,
  types: ["string"],
  group: "selection",
  options: null,
};

export default config;
