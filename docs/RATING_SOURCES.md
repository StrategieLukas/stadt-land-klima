# Quarterly rating source review

The CMS command reads approved, applicable, published ratings for complete
published municipality scores in visible catalogues. It extracts web links
from the source field, removes fragments and groups references to each URL
by rating, team, catalogue and measure. Reports may contain sensitive query
parameters. Keep them private and outside the checkout and web root.

## Preview and check

Run the inventory from the repository root with a local development stack.
This mode only contacts Directus.

```sh
umask 077
./bin/slk stack compose --env development -- exec -T directus /directus/cli/node_modules/.bin/tsx /directus/cli/checkRatingSources.ts > "$HOME/rating-inventory.json"
```

Adding `--check` makes outbound HTTP requests. Supply `--previous -` and pipe
in the last successful JSON report to compare response hashes, or pass a
path inside the container. Always write to a separate file. The command
leaves ratings and their source text unchanged.

Each request uses a public address checked during socket lookup. Redirects
are rechecked, with at most three hops and ten seconds per link. The checker
restricts ports to HTTP and HTTPS defaults, refuses credentials, literal IPs,
private destinations and HTTPS downgrades, and sends no CMS credentials.
The inventory limit is 10,000 URLs. Checks run sequentially with a pause
between URLs. Apply outbound network restrictions on the host as well.

## Schedule

The [service](../podman/slk-rating-sources.service.example) and
[timer](../podman/slk-rating-sources.timer.example) are opt-in examples for
the rootless stack owner. Review the project name, checkout path and Node 24
executable. Once the updated CMS image is running and the schedule is approved,
install both under `~/.config/systemd/user/` without the `.example` suffix,
reload the user manager and enable `slk-rating-sources.timer`. It runs in
January, April, July and October, with missed runs caught up on activation.

The service writes `latest.json` in the user's `slk-rating-sources` state
directory (normally `~/.local/state/slk-rating-sources`). A complete run
replaces the private file atomically. Failed jobs leave the baseline intact.

## Review with local teams

| Signal                         | Action                                                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| dead                           | HTTP 404 or 410. Confirm the original URL and look for the authoritative replacement.                                                                        |
| changed                        | A complete HTTP 200 response of at most 2 MB has a different SHA-256 digest. Check the cited evidence manually. Dynamic page elements can change the digest. |
| blocked, review or unreachable | Inspect restrictions, redirects or temporary failures before drawing a conclusion.                                                                           |
| changed is null                | There are no comparable snapshots yet. The last usable hash is retained through transient failures.                                                          |

Prepare the review list for one local team with its UUID in `TEAM_ID`.

```sh
jq --arg team "$TEAM_ID" '
  .sources[] | select(.state == "dead" or .changed == true) |
  . as $source | .references[] | select(.team == $team) |
  {measure, catalog, rating, url: $source.url, state: $source.state, changed: $source.changed}
' latest.json
```

Verify the team and review links before sharing its findings. Notifications
and changes to citations are manual. The job sends no messages and stores
no page bodies.
