# Homepage analytics

The site calls `POST /visit` once when the published homepage becomes visible.
It sends a random browser UUID as plain text. The Worker stores a keyed hash in
D1 with the date and the time of the last counted view. IPs are used by Cloudflare's
rate limiter. The tables contain no raw IPs, user agents or browser UUIDs.

`GET /stats` is read-only. `today` and `total` count accepted page views.
`todayUV` and `totalUV` count distinct browsers. A new browser profile or cleared
storage creates a new estimate. If persistent storage is unavailable, the site
tries session storage, then a per-load ID. Refreshes within 30 seconds of a
counted view are ignored for the same browser and calendar day.

## Admin

Open `https://stats.yliu-cs.fun/admin`. The password is a Worker secret.
The signed HTTPS-only session lasts eight hours. Sign out to clear its cookie.
Reports use an inclusive date interval of up to 366 days. Weeks start on Monday.
CSV exports contain only aggregate values for the selected interval and grouping.
Each weekly, monthly or selected-period visitor count deduplicates browser hashes
across its dates. The per-browser daily rows are retained to support these queries.
Deleting them also affects all-time deduplication.

## Maintenance

Run tests with `node --test _analytics/counts.test.mjs` from the project root.
Use Wrangler 4 in this directory. Copy `wrangler.jsonc` to `wrangler.local.jsonc`
and replace `DATABASE_ID` with the ID of the existing `yliu-visitor-db` database
from `npx wrangler d1 list`. Keep the local configuration and all secrets out of Git.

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
