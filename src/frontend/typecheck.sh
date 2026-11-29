#!/bin/bash
# Every maintained Nuxt context and Vue template must compile without exemptions.
set -euo pipefail
cd "$(dirname "$0")"

prepare() { npm exec --no -- nuxt prepare; }
contexts() { npm exec --no -- vue-tsc -b --noEmit --pretty false; }
templates() { npm exec --no -- vue-tsc --noEmit -p tsconfig.components.json --pretty false; }

if [ "$#" -eq 0 ]; then
  prepare
  contexts
  templates
elif [ "$#" -eq 1 ] && [[ "$1" == prepare || "$1" == contexts || "$1" == templates ]]; then
  "$1"
else
  echo 'Usage: typecheck.sh [prepare|contexts|templates]' >&2
  exit 64
fi
