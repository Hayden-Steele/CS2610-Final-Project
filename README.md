# Outfit Planner

Plans your daily outfit from your own wardrobe, the National Weather Service forecast, and rules you build in a node editor. It also tracks wears and tells you when to do laundry.

**Stack:** React + TypeScript (Vite, Tailwind CSS v4, React Router, React Flow) · Express 5 + TypeScript · PostgreSQL 17 · Docker Compose

```
client/   React SPA (Vite). Served by nginx in production.
server/   Express JSON API, rule engine, migrations, unit tests.
docker-compose.yml       db + server + client (production builds)
docker-compose.dev.yml   override with hot reload for server and client
```

## Running with Docker (recommended)

Requires Docker with Compose.

```bash
cp .env.example .env    # then set JWT_SECRET, e.g. to the output of `openssl rand -hex 32`
docker compose up -d --build
```

Open **http://localhost:8080** (or the `PORT` you set) and register an account; the first account becomes the admin. Migrations run automatically when the API starts.

`.env` holds the only two settings:

| Variable | Meaning |
|----------|---------|
| `JWT_SECRET` | Signs login tokens. **Required**: the API refuses to start in production without a random value of 32+ characters. |
| `PORT` | Host port the app is served on (default 8080). |

Only that one port is published. Everything else stays inside the compose network:

| Container | What it is | Host port |
|-----------|-----------|-----------|
| `db`      | PostgreSQL 17 (files in `data/postgres`) | — |
| `server`  | Express API (photos in `data/uploads`). Reached only through nginx, so logged IPs can't be forged. | — |
| `client`  | nginx serving the built SPA, proxying `/api` and `/uploads` to `server` | `PORT` |

The stack serves plain HTTP; put HTTPS in front of `PORT` with your own reverse proxy.

**Development with hot reload:**

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

Open **http://localhost:5173**. Source folders are mounted into the containers, so edits reload automatically. The dev setup also publishes the API on port 3000 and PostgreSQL on port 5432, and uses a development `JWT_SECRET` if `.env` doesn't set one.

Stop with `docker compose down`.

**Where data lives:** the database and photos are stored in plain folders in the project, not Docker volumes, so they survive rebuilds, `docker compose down -v` and Docker resets:

```
data/postgres/   PostgreSQL data files
data/uploads/    clothing photos
data/backups/    database dumps from npm run db:backup
```

`data/` is git-ignored. To delete everything, stop the stack and remove the folder.

**Back up and restore:**

```bash
npm run db:backup   # writes data/backups/outfit-<timestamp>.dump (stack must be running)

# restore a dump into an empty database (stop the server first so it doesn't recreate tables):
docker compose stop server && rm -rf data/postgres && docker compose up -d db
docker compose exec -T db pg_restore -U outfit -d outfit --no-owner < data/backups/<file>.dump
docker compose up -d
```

**Reset the database** (deletes every table and uploaded photo, then re-runs the migrations; the next account created becomes the admin):

```bash
npm run docker:reset   # while the Docker stack is running
npm run db:reset       # without Docker; asks you to type "reset" (add -- --yes to skip)
```

## Running without Docker

You need Node 22+ and a PostgreSQL database.

**PostgreSQL setup.** The easiest way is to run only the database container with `npm run db`. Or, with a local PostgreSQL install:

```sql
CREATE USER outfit WITH PASSWORD 'outfit';
CREATE DATABASE outfit OWNER outfit;
```

If your database URL is different, copy `server/.env.example` to `server/.env` and edit `DATABASE_URL`.

Then, from the project root:

```bash
npm install          # installs server and client dependencies
npm run migrate      # creates the tables
npm run server-dev   # API on http://localhost:3000
npm run client-dev   # app on http://localhost:5173 (in a second terminal)
```

Other scripts: `npm test` runs the rule-engine, planner, laundry, color and weather unit tests (Vitest). `npm run typecheck` and `npm run build` cover both apps.

## How it works

### Daily outfit
1. Enabled rules run in priority order (top of the Rules page first). Each rule only sees **clean** items (worn fewer times than its "wears between washes").
2. Every **Wear This** node that gets an item puts it in that item's slot (shirt, hoodie, pants, jacket or coat). **The first rule to fill a slot wins.**
3. Shirt and pants slots that are still empty get a random clean item. Hoodies, jackets and coats come only from rules.
4. The result is saved as today's outfit. You can ask for a new suggestion, pick the outfit yourself, and mark it worn. Marking it worn adds a wear to each item, and you can undo that.

Randomness is seeded by user and date, so the dashboard and the calendar agree until you ask for a new suggestion.

### Tags and schedule
There is one set of tags (e.g. *Work*, *Gym*). A tag can label clothing, mark days, or both:
- **Clothing:** manage tags in the Wardrobe (**Tags** button, or **+ New tag** while editing an item). Items can have any number of tags, and the wardrobe can be filtered by tag.
- **Days:** on the **Schedule** page, a tag can repeat on weekdays (S M T W T F S toggles). Pick a tag above the month grid, then click or drag across days to add or remove it on those dates. Removing a repeating tag for one date shows it struck through.
- **Rules:** tag lists have their own socket type (violet).

| Node | |
|------|-|
| **Day Tags** | The tags on the day being planned |
| **Tag** | One chosen tag |
| **Item Tags** | An item's tags |
| **Has Tag** | True if a tag list contains a tag (or any tag of a wired list) |
| **Day Has Tag** | Shortcut for Day Tags → Has Tag |
| **Filter by Tags** | Keep items with *any*, *all* or *none* of the tags (wired list, or a tag picked on the node) |

For example, **Day Tags → Filter by Tags → Pick Random → Wear This** dresses you in clothes tagged to match the day: Work clothes on Work days, Gym clothes on Gym days.

### Calendar predictions
The calendar runs the same engine over each forecast day (about 7 days from NWS hourly data). It simulates wearing each predicted outfit, with no washing, so you can see when you'll run out of clean clothes. Nothing is saved. The Laundry page uses the same simulation to list items that will need washing soon.

### Rule editor nodes
Sockets are color-coded by data type, and only matching types can be wired together. **If / Else** accepts any type. Number inputs that aren't wired show an inline value instead.

| Category | Nodes |
|----------|-------|
| Inputs | Clothing Search, Weather (high/low/precip), Date (day of week, month, day, weekend), Day Tags, Day Has Tag, Tag, Color, Number, Current Item, Selected Items |
| Lists | Filter (warmth / wears left / times worn), Filter by Tags, Item Tags, Item Info, Filter by Color, Matches Color, Merge Lists, Sort, Sort by Value, Filter by Condition, Pick Random, Pick Index, Count |
| Color | Color Distance (CIEDE2000), Color Info (hue / saturation / lightness) |
| Logic | Math, Compare, AND, OR, NOT, Has Tag, If / Else |
| Output | Wear This (optional "Only if" condition) |

**Custom sorting and filtering (per-item inputs).** **Sort by Value** and **Filter by Condition** have a diamond input (Key / Condition). It is evaluated once for every item in the list. Inside it, **Current Item** stands for the item being scored, as with fields in Blender's geometry nodes. Only the nodes downstream of Current Item are re-run per item; everything else is computed once. Current Item must reach a diamond input, or the rule won't save.

**Selected Items** outputs what higher-priority rules have already put in the outfit (all of it as a list, plus one output per slot), so later rules can react to earlier picks. Random shirt/pants fill-ins happen after all rules, so they aren't included.

Example: *wear the jacket closest in color to the selected shirt*

```
Selected Items.Shirt → Item Info.Color ───────────────┐
Current Item → Item Info.Color → Color Distance (A, B) → Sort by Value [Key ◆, Lowest first] → Pick Index 0 → Wear This
Clothing Search (Jackets) ──────────────────────────────→ Sort by Value [Items]
```

**Color Distance** uses CIEDE2000, the standard measure of how different two colors look: 0 is identical, about 1 is barely noticeable, 10+ is clearly different, and about 100 is black vs white. It is tested against the published reference data.

The editor follows Blender's node editor:

| Action | |
|--------|-|
| Shift+A or double-click empty canvas | Search and add a node at the cursor |
| Drag a wire from a socket into empty space | Search nodes with a compatible socket; the new node is wired up |
| Drag from an input that already has a wire | Picks the wire up: drop it on another input to move it, or on empty space to disconnect |
| Search box in the node list | Filter nodes; Enter adds the first match |
| Shift+D · X / Delete · Home | Duplicate selection · delete · frame all |
| Middle/right drag · wheel · left drag | Pan · zoom · box select |

Graphs are checked when you save: known node types, valid sockets, matching types, one wire per input, no loops, tag fields pointing at your own tags, and at least one wired Wear This node. Problems are listed in the editor. The **Test** panel runs the unsaved rule against weather and day tags you choose, and also shows the full outfit with all your enabled rules.

New accounts start with two example rules, turned off: "Cold day: warm shirt" (the proposal's example) and "Rain: wear a jacket".

### Weather
Forecasts come from `api.weather.gov` (US only) and are cached in `weather_cache` for an hour. If NWS is down, the last cached forecast is used. If there's no forecast at all, outfits are still planned, and weather conditions simply count as false. City search in Settings uses the free Open-Meteo geocoding API. You can also use your browser's location or type coordinates.

### Admin panel and activity logging
- **The first account created becomes the admin.** Sign-ups are serialized with a Postgres advisory lock, so only one account can be first. On an existing database, migration 003 makes the oldest account the admin. Admins can promote or demote others, but can't demote or delete themselves.
- **Admin → Users** lists every user with item, rule, outfit and log counts and storage used (database rows, photos, logs). Open a user to see their account details, a usage breakdown, and their full activity history. From there you can **reset their password** (generate a temporary one or set one) or **delete the user**. A reset bumps `token_version`, which signs the user out on every device. Deleting removes all their rows (cascade) and photo files.
- **Admin → Logs** shows the activity log with filters for user, action (`item.` matches every item action), method, status class, IP, free-text search over path and details, and a time range. Click a row for details and user agent; click an action or IP to filter by it. Pages of 100, with "Load more".
- **What is logged:** every `/api` request except the health check. Each entry records time, user id and email, client IP, method, path, status, duration and user agent. Changes get a named action with details, such as `item.update` with before→after values, `rule.update`, `outfit.worn`, `laundry.washed`, `settings.update`, `tag.*`, `daytag.*`, `auth.login_failed` (with the email tried), and `admin.*`. Other requests are named from their route (`GET /api/items/:id`). There are also system events: `system.start`, `system.stop`, `system.weather_fallback`, `system.logs_pruned`. Password and token fields are always redacted.
- **How:** `requestLogger` middleware queues one entry per request when the response finishes. `services/activityLog.ts` writes the queue in batched multi-row inserts every second, so requests never wait on logging, and flushes on shutdown. Logs have no foreign key to `users`, so a deleted user's history stays searchable by their id and email.

## API

All endpoints return JSON. Everything except `/api/auth` requires the login cookie.

| Endpoint | |
|----------|-|
| `POST /api/auth/register`, `/login`, `/logout`, `GET /api/auth/me` | Accounts (bcrypt hashes, JWT in an httpOnly cookie) |
| `GET/POST /api/items`, `GET/PUT/DELETE /api/items/:id` | Wardrobe CRUD; `multipart/form-data` with optional `image` |
| `GET/POST /api/rules`, `GET/PUT/DELETE /api/rules/:id` | Rule CRUD (graph validated on save) |
| `PUT /api/rules/order` · `POST /api/rules/test` · `GET /api/rules/node-types` | Priority order, dry-run, node definitions |
| `GET /api/outfits/today` · `PUT /api/outfits/today` · `POST /api/outfits/today/regenerate` | Today's outfit, manual override, re-roll |
| `POST/DELETE /api/outfits/today/worn` · `GET /api/outfits/calendar?from&to` | Mark worn / undo, calendar history and predictions |
| `GET /api/laundry` · `POST /api/laundry/washed` · `GET /api/laundry/history` | Due list, mark washed, wash log |
| `GET /api/weather` · `GET/PUT /api/settings` · `GET /api/settings/geocode?q=` | Forecast, profile and location, city search |
| `GET/POST /api/tags`, `PUT/DELETE /api/tags/:id` | Tags, with repeating `weekdays` (items take `tagIds` as a JSON array field) |
| `GET /api/tags/calendar?from&to` · `PUT /api/tags/:id/dates/:date` | Tags in effect per date · set a date to `on`, `off` or `default` |
| `GET /api/admin/users[?q]` · `GET/DELETE /api/admin/users/:id` | Admin: users with usage · one user · delete user and data |
| `POST /api/admin/users/:id/reset-password` · `PUT /api/admin/users/:id/admin` | Admin: reset password (body `password` optional; omit to generate) · grant or remove admin |
| `GET /api/admin/logs?userId&user&action&method&status&ip&q&from&to&before&limit` · `GET /api/admin/logs/actions` | Admin: search logs (keyset paging by `before`) · distinct action names |

## Database

`server/migrations/001_init.sql`:

- `users`: login, display name, location (lat/lon and NWS place name), time zone
- `items`: type, color, warmth 1–5, image path, wear limit, wear count (wears since last wash)
- `rules`: name, priority, enabled, node graph as `JSONB`
- `outfits`: one per user per date, with worn flag, override flag and warnings
- `outfit_items`: links outfits and items (many-to-many) and records why each item was picked
- `wash_events`: one row per item per wash
- `weather_cache`: last good forecast per location

`server/migrations/002_tags.sql`:

- `tags` and `item_tags`: clothing tags, many-to-many with items
- `day_tags`, `day_tag_dates`: separate day tags (merged into `tags` by migration 005)

`server/migrations/003_admin_logging.sql`:

- `users.is_admin`, `users.token_version` (for revoking sessions), `users.last_login_at`; `items.image_bytes`
- `activity_logs`: the request and event log, indexed by time, user, action and IP

`server/migrations/004_hoodie.sql` adds the hoodie type. `server/migrations/005_unified_tags.sql` merges day tags into `tags`:
- `tags.weekdays`: the weekdays a tag repeats on
- `tag_dates`: per-date exceptions (`applied` true adds the tag, false removes it)
- Day tags with the same name as an existing tag are merged into it, and saved rules are rewritten to use the merged tag ids.
