import type { DirectusInterfaceConfig } from "../types";
import InterfaceComponent from "./interface.vue";

const config: DirectusInterfaceConfig = {
  id: "municipality-local-groups",
  name: "Municipality Local Groups",
  icon: "groups",
  description: "Manage local climate groups by the municipality's saved ARS.",
  component: InterfaceComponent,
  types: ["alias"],
  localTypes: ["presentation"],
  group: "presentation",
  options: null,
};

export default config;
