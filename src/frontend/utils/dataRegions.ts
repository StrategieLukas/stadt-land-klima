import states from "~/assets/germany-states-lookup.json";
import { singleRouteValue } from "~/shared/routeValues";

// Overview scopes use the complete stored state ARS. Never pad a district or municipality.
export function dataState(id: string) {
  return states.find((state) => id === state.slug || id === state.ars || id === state.ars.padEnd(12, "0"));
}

export function stateScope(id: string) {
  return dataState(id)?.ars.padEnd(12, "0");
}

export function overviewScope(scope: unknown, legacyState: unknown) {
  const requested = singleRouteValue(scope);
  // Old links can include scope=DE added by the previous dashboard during normalization.
  if (!requested || requested === "DE") return stateScope(singleRouteValue(legacyState) ?? "") ?? "DE";
  return stateScope(requested) ?? requested;
}
