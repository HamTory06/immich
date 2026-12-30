#!/usr/bin/env bash
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")" && pwd)
owner=${1:?Supply the Immich owner UUID}
[[ $owner =~ ^[0-9a-f-]{36}$ ]] || exit 2
state=${IMMICH_PORTRAIT_STATE:-"$HOME/.immich-portraits"}
mkdir -p "$state"
mutex="$state/processing"
mkdir "$mutex" || exit 3
trap 'rmdir "$mutex"' EXIT
work=$(mktemp -d "$state/run-XXXXXXXX")
cd "$work"
cp "$root"/{crops.py,score.py,choose.py,send.py} .
if [[ ${APPLY:-0} == 1 ]]; then
  trap 'python3 "$root/cleanup.py" "$work"; rmdir "$mutex"' EXIT
fi
docker exec -i immich_postgres sh -c 'psql -XqAt -v ON_ERROR_STOP=1 -v owner="$1" -U "$POSTGRES_USER" -d "$POSTGRES_DB"' sh "$owner" <"$root/candidates.sql" >candidates.jsonl
if [[ ! -s candidates.jsonl ]]; then
  echo 'No eligible portraits'
  exit 0
fi
volume=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' immich_server)
[[ -n $volume ]] || exit 4
image=$(docker inspect -f '{{.Image}}' immich_machine_learning)
for stage in crops score choose; do
  docker run --rm --network none --cpus=2 --memory=1600m \
    --volume "$volume:/data:ro" --volumes-from immich_machine_learning:ro \
    --volume "$work:/work" -e PYTHONPATH=/usr/src -w /work --entrypoint python "$image" "$stage.py"
done
if [[ ${APPLY:-0} == 1 ]]; then
  python3 send.py 1000000 | docker exec -i -w /usr/src/app/server immich_server \
    node --input-type=module -e "$(cat "$root/publish.mjs")" >applied-changes.jsonl
fi
echo "$work"
