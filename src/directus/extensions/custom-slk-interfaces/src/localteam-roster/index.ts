import type { DirectusInterfaceConfig } from "../types";
import InterfaceComponent from "./interface.vue";

const config: DirectusInterfaceConfig = {
  id: "localteam-roster",
  name: "Local team members",
  icon: "groups",
  description: "Read-only membership, contact and verification details.",
  component: InterfaceComponent,
  types: ["alias"],
  localTypes: ["presentation"],
  group: "presentation",
  options: null,
};
export default config;
