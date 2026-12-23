# Homepage analytics

The site calls `POST /visit` when the published homepage becomes visible.
It sends a browser UUID and a new page-load UUID separated by a dot as plain
text. Old clients can still send just the browser UUID. The Worker stores a keyed hash in
D1 with the date and the time of the last counted view. IPs are used by Cloudflare's
rate limiter. The tables contain no raw IPs, user agents or browser UUIDs.

`GET /stats` is read-only. `today` and `total` count accepted page views.
`todayUV` and `totalUV` count distinct browsers. A new browser profile or cleared
storage creates a new estimate. If persistent storage is unavailable, the site
tries session storage, then a per-load ID. Refreshes within 30 seconds of a
counted view are ignored for the same browser and calendar day.

### Slow connections and retries

The footer first renders the newest valid local cache or Pages snapshot. A
clock and the time in the popover indicate saved data. After midnight in
the reporting time zone, yesterday's daily counts are replaced by a dash.
The live response replaces the numbers and map in place.

Network failures, timeouts, server errors and invalid responses can retry
after 3 and 10 seconds. The first attempt has an 8-second timeout and retries
allow 12 seconds each. Rate limiting delays retries by a minute. An online
event can restart a failed request. After an hour the tab uses a read-only
refresh. Filtered visits and other permanent client errors stop retries.

Retries reuse both IDs. In the same D1 batch as the counters, the Worker
records a keyed hash for each page load, even one ignored by the 30-second
filter. Replays return current data without changing PV, UV, cities or the
last counted time. Each new request cleans up to 32 receipts older than a day.
Unreachable clients may see a snapshot even when no visit could be recorded.

### Publishing

`.github/workflows/pages.yml` publishes changes to `main` through GitHub
Pages. It also checks the public `GET /stats` endpoint at minute 23 of
each hour. A scheduled run skips deployment if only the timestamp changes.
The build reuses the last published snapshot if live data is unavailable,
and stops before publishing if neither source is usable. Manual runs are
available through GitHub Actions.

The generated `_site/content/visitor-snapshot.json` contains only public
fields. The build embeds a copy in `content/interface.json`, then inlines
the files listed in the homepage's `page-content` manifest into the published
HTML. Source previews still read the individual Markdown and JSON files.
The workflow publishes a static artifact and does not
write snapshot commits to the repository. Only the homepage, public assets,
styles and content go into the artifact.

Run `npm ci --prefix _analytics --ignore-scripts` and `npm run build --prefix _analytics`
to build the release locally. A build only reads public aggregate data.

## Local preview

Run `node _analytics/preview.mjs` from the repository root with Node 22.13+
and open [the expanded card](http://127.0.0.1:4173/#visitors),
[the collapsed footer](http://127.0.0.1:4173/#footer) or
[the demo dashboard](http://127.0.0.1:4173/admin).
The loopback server uses generated data in memory. It uses no production
credentials. Only this demo serves the simulated dashboard without a login.
The normal homepage continues to ignore visits to local copies.

## City map

The footer shows unique browsers today and all time. Hover, focus or tap to
see page views and the map. The arrow keys explore individual cities. Select
a clustered bubble again to cycle through its members. Escape dismisses the card.

The Worker takes the approximate city from Cloudflare request metadata. It rounds
coordinates to the nearest half degree. Missing locations still count toward the
normal totals. A browser contributes once to its first known city, even after
moving. A returning browser with no prior city may be assigned one on its next
eligible visit. A city qualifies with its first distinct browser. The public
response includes up to 120 leading cities in bands starting at 1, 3, 10,
50, 200 and 1,000. The 1–2 band can reveal a single visitor's approximate
city. A city with views but no attributed visitors stays off the public map.
The production script includes the map code. The first hover draws the
map without loading a separate script or sending another analytics request.

The dotted outline in `assets/visitor-map.js` is simplified from the public-domain
[Natural Earth 1:110m land polygons](https://www.naturalearthdata.com/downloads/110m-physical-vectors/110m-land/).
Both views use the same equirectangular projection, cropped south of 64°S.

## Admin

Open `https://stats.yliu-cs.fun/admin`. The password is a Worker secret.
The signed HTTPS-only session lasts eight hours. Sign out to clear its cookie.
Reports use an inclusive date interval of up to 366 days. Weeks start on Monday.
CSV exports contain only aggregate values for the selected interval and grouping.
Each weekly, monthly or selected-period visitor count deduplicates browser hashes
across its dates. The per-browser daily rows are retained to support these queries.
Deleting them also affects all-time deduplication.

The authenticated locations panel and city CSV support the selected date range
and all time. Each page view uses its own location. A browser contributes to
its first known city within the selected dates. For this calculation the
database retains a daily link between the hashed browser ID and its first known
city. The dashboard reports unknowns separately, including pre-map history.
Choosing a country narrows the city ranking and map. The city CSV covers the
whole selected time period, with both metrics and an unknown row when applicable.

## Maintenance

Run tests with `npm test --prefix _analytics` from the project root.
Use Wrangler 4 in this directory. Copy `wrangler.jsonc` to `wrangler.local.jsonc`
and replace `DATABASE_ID` with the ID of the existing `yliu-visitor-db` database
from `npx wrangler d1 list`. Keep the local configuration and all secrets out of Git.
Apply the additive schema before deploying the map Worker. Refresh the local
config from the template so Wrangler imports the shared map as text for the
dashboard. Existing counts are preserved.

```sh
npx wrangler d1 execute yliu-visitor-db --config wrangler.local.jsonc --remote --file=schema.sql
npx wrangler deploy --dry-run --config wrangler.local.jsonc
npx wrangler deploy --config wrangler.local.jsonc --keep-vars
```

The production Worker already has both secrets. For a new deployment, generate
two independent random secrets of at least 32 characters. Set `ADMIN_KEY` and
`VISITOR_KEY` using Wrangler secrets or the Cloudflare dashboard. Changing
`ADMIN_KEY` invalidates old sessions. Keep `VISITOR_KEY` stable to preserve visitor
identity. Set `TIME_ZONE` to an IANA zone in the configuration before deploying.
Existing calendar dates are preserved if the zone changes.

The public endpoint and UI text are in `content/interface.json`. The homepage
allowlist and admin origin are in `worker.js`. Update the hostnames together
if the site moves. The public and login request limits are configured per edge
location in `wrangler.jsonc`. Check D1 usage before increasing them.
