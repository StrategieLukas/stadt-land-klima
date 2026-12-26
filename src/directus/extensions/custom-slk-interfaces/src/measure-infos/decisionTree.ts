import packagingTax from "./packagingTax.json";
import administration from "./trees/administration.json";
import agriculture from "./trees/agriculture.json";
import buildings from "./trees/buildings.json";
import energy from "./trees/energy.json";
import industry from "./trees/industry.json";
import transport from "./trees/transport.json";

import energyAdvice from "../../../../../frontend/shared/energyAdvice.json";
import type { Tree } from "../../../../../frontend/shared/assessmentTree.ts";
export {
  choicesFor,
  colours,
  evaluate,
  parseNumberInput,
  type Answers,
  type Facts,
  type Rating,
  type Step,
  type Tree,
} from "../../../../../frontend/shared/assessmentTree.ts";

// Static data bundled with the extension. All node types and transitions are
// exercised in the catalogue tests, including the missing-data branches.
export const trees = [
  ...administration,
  ...agriculture,
  ...buildings,
  ...energy,
  energyAdvice,
  ...industry,
  ...transport,
  packagingTax,
] as Tree[];
export function treeFor(measure: unknown, catalogue: unknown) {
  return trees.find((tree) => tree.measure === measure && tree.catalogue === catalogue);
}
