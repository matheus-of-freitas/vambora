#!/usr/bin/env bash
# Enforces the web layering (see docs: architecture/overview):
#   app/       -> thin Next.js route files; may import features/ and shared/
#   features/  -> one folder per feature; may import shared/, never app/ or another feature
#   shared/    -> reusable api/components/hooks/lib/storage; never imports app/ or features/
set -euo pipefail
cd "$(dirname "$0")/.."

EXIT=0
fail() { echo "lint:boundaries — $1"; echo "$2"; EXIT=1; }

hits=$(grep -REn --include='*.ts' --include='*.tsx' -e 'from "@/(app|features)/' src/shared || true)
[ -n "$hits" ] && fail "shared/ must not import app/ or features/:" "$hits"

hits=$(grep -REn --include='*.ts' --include='*.tsx' -e 'from "@/app/' src/features || true)
[ -n "$hits" ] && fail "features/ must not import app/:" "$hits"

for dir in src/features/*/; do
  feature=$(basename "$dir")
  hits=$(grep -REn --include='*.ts' --include='*.tsx' -e 'from "@/features/' "$dir" \
    | grep -v "from \"@/features/${feature}/" || true)
  [ -n "$hits" ] && fail "features/${feature} must not import another feature:" "$hits"
done

# Only the typed client talks to the backend: no raw fetch() outside shared/api.
hits=$(grep -REn --include='*.ts' --include='*.tsx' -e '\bfetch\(' src \
  | grep -v '^src/shared/api/' | grep -v 'service-worker\|sw\.' || true)
[ -n "$hits" ] && fail "call the backend through shared/api (typed client), not fetch():" "$hits"

if [ "$EXIT" -eq 0 ]; then echo "lint:boundaries — OK"; fi
exit "$EXIT"
