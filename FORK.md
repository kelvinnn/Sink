# Fork notes

Fork of [miantiao-me/Sink](https://github.com/miantiao-me/Sink) with a few small, opt-in additions. The changes are kept small so upstream merges stay easy (`git fetch upstream && git merge upstream/master`).

| Change | Setting | Files |
|---|---|---|
| Slugs may contain `.`, `_` and `/` (e.g. `shop/sale`, `menu.pdf`); reserved slugs match on the first path segment; `api` is reserved | — | `app/app.config.ts`, `shared/schemas/link.ts`, `server/middleware/1.redirect.ts` |
| GTM tracking page before redirect, skipped for bots, non-GET, and links with skip tags. It pushes `shortlink_view` (slug, tags, destination host) to the dataLayer and fires a synthetic mousedown so the GA4/Ads linker can add `_gl` | `NUXT_GTM_ID`, `NUXT_GTM_SKIP_TAGS`, `NUXT_GTM_MAX_DELAY_MS` | `server/utils/tracking-page.ts`, `server/middleware/1.redirect.ts`, `nuxt.config.ts` |
| Admin gate: hides the dashboard, API and static files until a secret path is visited; `/api` also accepts the site token as bearer | `NUXT_ADMIN_GATE_PATH` | `worker/`, `wrangler.jsonc` (`main`, `assets.run_worker_first`), `package.json` deploy scripts |
| `workers_dev` and `preview_urls` disabled, so the Worker is only reachable on its custom domain | — | `wrangler.jsonc` |
| Fix: import file input was always disabled when `previewMode` is the default empty string (Vue treats `""` as true for `disabled`) | — | `app/components/dashboard/migrate/ImportForm.vue` |
| With `redirectWithQuery`, the destination is only rebuilt when the request has a query string, so stored URLs are not re-encoded | — | `server/middleware/1.redirect.ts` |
| Per-click log in D1 (`clicks` table): raw IP, ASN/network + type (isp/datacenter/relay/corporate-proxy), location, device, in-app browser, referrer, query/source, serve mode, bot flag + reasons, first-party visitor cookie. Daily retention cleanup | `NUXT_CLICK_LOG`, `NUXT_CLICK_LOG_RETENTION_DAYS`, `NUXT_VISITOR_COOKIE(_ENABLED)` | `server/utils/click-log.ts`, `server/utils/click-query.ts`, `server/api/clicks/*`, `server/plugins/click-log-retention.ts`, `shared/schemas/click.ts`, `shared/utils/ip.ts`, `drizzle/0006_*` |
| QR-scan detection: `clicks.trigger` = `qr` when the query has `utm_medium=qr_code` (also `qrcode`, `qr-code`, `qr`) or `qr=1`, else `link`; existing rows backfilled from `clicks.query`. Breakdown dimension, filter (toolbar + API `trigger=`), log badge and CSV column | — | `shared/utils/click-trigger.ts`, `server/utils/click-log.ts`, `server/utils/click-query.ts`, `shared/schemas/click.ts`, `app/components/dashboard/clicks/*`, `drizzle/0008_*` |
| Known IPs (`known_ips` table): label IPs/CIDR ranges, exclude from stats, re-apply to past clicks | — | `server/api/known-ips/*` |
| Dashboard pages: Clicks (filters, summary, weekday×hour heatmap, breakdowns, raw log, CSV export) and Known IPs | — | `app/pages/dashboard/{clicks,known-ips}.vue`, `app/components/dashboard/{clicks,known-ips}/*`, `app/composables/clicks.ts`, `i18n/locales/*/clicks.json` (English text in all locales for now) |
| Links list / detail: "Clicks" menu item opens the click log filtered to that link; Clicks filters, period and toggles are kept in the URL | — | `app/components/dashboard/links/Link.vue`, `app/composables/clicks.ts` |
| README: fork section at the top (between `FORK-README` markers); upstream README kept verbatim below it | — | `README.md` |
| Roles (admin / editor / viewer) for Cloudflare Access users; central route permission map; `users` table and Users page; IPs, visitor ids and CSV export admin-only | `NUXT_ADMIN_EMAILS`, `NUXT_DEFAULT_ROLE`, `NUXT_ALLOWED_EMAIL_DOMAINS` | `server/middleware/2.z-authz.ts`, `server/utils/authz.ts`, `server/api/session.get.ts`, `server/api/users/*`, `shared/schemas/admin.ts`, `app/composables/session.ts`, `app/middleware/session.global.ts`, `app/pages/dashboard/users.vue` |
| Activity log (`activity` table, append-only, before/after link snapshots); soft delete with restore (same link id); revert to any version; created-by / edited-by on link cards; Activity, Deleted links and per-link History views. Hooks live in the four link write functions of `server/utils/link-store.ts` (the only upstream file touched for this) | — | `server/utils/activity.ts`, `server/api/activity/*`, `server/api/link/{restore,revert}.post.ts`, `app/pages/dashboard/{activity,deleted}.vue`, `app/components/dashboard/links/{History,Meta}.vue`, `app/composables/linkMeta.ts`, `drizzle/0007_*` |
| Link locks (`link_locks` table) with optional expiry and reason; editors get HTTP 423 on locked links | — | `server/api/link/{lock,unlock}.post.ts`, `server/api/locks/list.get.ts`, `app/components/dashboard/links/{LockForm,LockModal}.vue` |
| Admin host mode for the gate: dashboard, API and assets only on `NUXT_ADMIN_HOST` (behind Cloudflare Access); public hosts only redirect | `NUXT_ADMIN_HOST`, `NUXT_ADMIN_REQUIRE_ACCESS` | `worker/admin-gate.mjs` |
| Short links shown, copied, QR-encoded and returned by the API use `NUXT_SHORT_LINK_ORIGIN` instead of the dashboard's own hostname | `NUXT_SHORT_LINK_ORIGIN` | `server/utils/link-store.ts` (`buildShortLink`), `server/api/session.get.ts`, `app/composables/session.ts`, `app/components/dashboard/links/{Link,editor/Form}.vue` |
| Settings store (`settings` table, one JSON document per key, cached 30 s per isolate); changes recorded as `settings.update` in the activity log (inline images summarised) | — | `server/utils/settings.ts`, `server/api/settings/*`, `shared/schemas/settings.ts`, `drizzle/0009_*` |
| Branded QR codes: admin-only QR style page with live preview (colours, dot / corner style, error correction, centre logo, scan marker); link QR popover uses the saved style and downloads 2048 px PNG or SVG; upstream look and colour picker until a style is saved | — | `app/pages/dashboard/qr-style.vue`, `app/components/dashboard/branding/QrStyleForm.vue`, `app/components/dashboard/links/QRCode.vue`, `app/composables/qrStyle.ts`, `shared/utils/qr-style.ts`, `i18n/locales/*/branding.json` |
| Destination allow-list: editors / viewers get HTTP 422 (`destination_not_allowed`) for destinations outside the list, admins get `warnings` in the response; unchanged hosts of an existing link are grandfathered. Checked in `createLink` / `updateLink` (so restore, revert and upsert too) and per link in import | `NUXT_ALLOWED_DESTINATION_HOSTS` | `shared/utils/destination-hosts.ts`, `server/utils/destination-policy.ts`, `server/plugins/destination-warnings.ts`, `server/utils/link-store.ts`, `server/api/link/import.post.ts` (one line), `app/components/dashboard/links/editor/Form.vue` |
| Links page ("link in bio"): admin editor with live preview (`settings` key `bio`: published flag, path, title, subtitle, logo, colours, ordered buttons that must be existing slugs; the path must not be a slug). Rendered as static HTML by a middleware that runs before the redirect; on `/` only with `NUXT_BIO_HOME=true` (the admin gate then passes `/` through) | `NUXT_BIO_HOME` | `server/middleware/0.bio.ts`, `server/api/settings/bio.*.ts`, `shared/utils/bio-page.ts`, `shared/schemas/settings.ts`, `app/pages/dashboard/bio.vue`, `app/components/dashboard/branding/BioPageForm.vue`, `worker/admin-gate.mjs` |
| Personal API keys (`api_keys` table, SHA-256 hashed, scopes create/edit/delete, expiry, revoke); keys act as their owner capped by role; MCP tools filtered per key; `via-mcp` / `via-api` tag on created links; activity shows `mcp:<key name>`; API keys page; public-host gate admits only active keys. Small upstream touches: early return in `server/middleware/2.auth.ts`, tool filter in `server/services/mcp/tools.ts`, `api-key` in `shared/types/auth.ts` and `server/api/verify.get.ts` | — | `server/middleware/2.a-api-key.ts`, `server/utils/api-keys.ts`, `server/api/keys/*`, `app/pages/dashboard/api-keys.vue`, `app/components/dashboard/api-keys/*`, `worker/admin-gate.mjs`, `drizzle/0010_*` |
| Public-host hardening: any response that would be the dashboard's app shell (paths outside the slug pattern, e.g. `/.env`) → unknown-link answer | — | `worker/admin-gate.mjs` |
| Several short-link domains on one instance, each with its own links. A link's stored name (`slug`) is the plain slug on the default domain and `@<domain>/<slug>` on any other, so the same slug can be a different link per domain and the `links` table, KV keys, clicks, activity, locks and tombstones need no change (one additive column, `clicks.host`). A request path can never contain `@`, so a link is only reachable on its own domain. Per domain: home page, unknown-link page, tracking container and skip tags, QR style, links page (`settings` keys `qr-style@<domain>`, `bio@<domain>`); nothing is inherited from the default domain. Hosts outside the listed domains serve nothing once the default domain is listed. API: `domain` field on create / upsert / import, `domain` filter on list / search / count / export / clicks / stats / logs, `host` click column, filter and breakdown, MCP tool `list_domains` and a `domain` filter on the analytics tools, `domains` in the session. Dashboard: domain choice when creating, domain filter on Links, Clicks, Analysis and Realtime, links shown, copied and QR-encoded with their own domain, QR style and links page per domain. See "Several domains" below | `NUXT_DOMAINS` | `shared/utils/{link-key,domains}.ts`, `server/utils/domains.ts`, `server/middleware/{0.bio,1.redirect}.ts`, `worker/admin-gate.mjs`, `shared/schemas/{link,click}.ts`, `server/utils/{link-store,link-processing,tracking-page,template,click-log,click-query,analytics-queries}.ts`, `shared/schemas/query.ts`, `app/utils/dashboard-query.ts`, `server/services/link-store/d1.ts`, `server/services/mcp/tools.ts`, `server/api/{link,clicks,settings}/*`, `server/api/session.get.ts`, `app/composables/{domains,qrStyle,session}.ts`, `app/components/dashboard/DomainSelect.vue`, dashboard screens, `drizzle/0011_*` |
| Tests | — | `tests/multi-domain.spec.ts`, `tests/multi-domain-api.spec.ts`, `tests/tracking-page.spec.ts`, `tests/admin-gate.spec.ts`, `tests/click-log.spec.ts`, `tests/admin.spec.ts`, `tests/api-keys.spec.ts`, `tests/branding.spec.ts`, `tests/destination.spec.ts`, `tests/bio.spec.ts` |

Everything is off by default, so behaviour matches upstream until the settings are set.

## Several domains (`NUXT_DOMAINS`)

One JSON object keyed by hostname. With it empty the instance behaves exactly as before.

```json
{
  "example.com": { "default": true },
  "go.example.org": { "home": "https://www.example.org/", "notFound": "https://www.example.org/", "gtmId": "GTM-XXXXXXX" }
}
```

Settings of one domain:

- `default`: marks the default domain. Without a marked entry it is the host of `NUXT_SHORT_LINK_ORIGIN`. Its links keep their plain slugs, and it keeps the instance-wide settings (`NUXT_PUBLIC_HOME_URL`, `NUXT_NOT_FOUND_REDIRECT`, `NUXT_GTM_ID`, `NUXT_GTM_SKIP_TAGS`, `NUXT_BIO_HOME`) unless its entry overrides them.
- `home`: where `/` goes. Missing on an extra domain: `/` answers like an unknown link.
- `notFound`: where unknown links go. Missing on an extra domain: 404.
- `gtmId`: tracking container for that domain's links. Missing on an extra domain: plain redirects.
- `gtmSkipTags`: comma-separated tags that skip the tracking page. Missing: the instance-wide list.
- `bioHome`: serve that domain's links page on `/`.
- `origin`: origin used to show, copy and QR-encode that domain's links. Default `https://<domain>`.

Rules worth knowing:

- A subdomain belongs to its closest listed domain (`www.go.example.org` serves the links of `go.example.org`).
- List the default domain as well. Then a host outside the list serves no links at all (404 behind the admin gate). If the default domain is not listed, unlisted hosts keep serving its links, as a single-domain instance does.
- If the value cannot be read (invalid JSON, unknown setting, bad URL), it is ignored as a whole: only the default domain is served and admins see the reason in the dashboard. A typo can take the extra domains offline but can never send them to the default domain's links.
- Links can only be written to a listed domain. Removing a domain from the list stops serving its links but deletes nothing; listing it again brings them back.
- In API calls a plain slug always means the default domain, whatever host the call was sent to. `@<domain>/<slug>` addresses a link elsewhere. `@<default domain>/<slug>` is accepted and stored as the plain slug.

Adding a domain: set the variable first, check the existing domain still behaves the same, and only then point the new hostname at the Worker (route or custom domain). The other way round, the new hostname would briefly serve the default domain's links.

Way back for the schema change: `drizzle/0011_*` only adds the nullable column `clicks.host`. Older code ignores it, so rolling the Worker back needs no database change; to remove it, `ALTER TABLE clicks DROP COLUMN host`.

The Analysis and Realtime pages read Analytics Engine, where the slug field holds the link's stored name; their domain filter is a prefix test on that field (`like '@<domain>/%'`, or `not like '@%'` for the default domain). Not covered yet: a destination allow-list per domain, and user permissions per domain. In a click-log CSV, the name of a link on another domain starts with `'` (`'@go.example.org/sale`): the existing spreadsheet-formula guard quotes values that begin with `@`.
