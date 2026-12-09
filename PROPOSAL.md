# CS 2610 Final Project Proposal: Outfit Planner

## Project Overview
A web app that plans daily outfits from the user's own wardrobe, the weather, and custom rules, and says when to wash clothes. **Why:** it removes a daily decision and helps avoid dressing wrong for the weather or running out of clean clothes.

**Target audience:** People who want help dressing for the weather and keeping up with laundry. They will catalog clothes, check or override today's outfit, plan ahead, and track washing.

**Team:** Solo (Hayden), responsible for all design, front end, back end, database, and testing.

## Features and Scope
**Core**
- Accounts and login
- Wardrobe of pants, shirts, jackets, and coats with image, color, warmth (1–5), and wears between washes
- Main dashboard with today's suggested outfit and manual override
- National Weather Service forecasts (US only)
- Node-based rule editor
- Calendar of past worn outfits and future predictions
- Wear tracking, laundry list, and "mark as washed"

**Stretch:** color-matching nodes; testing rules against sample weather

**Scope:** Sized for one person using AI tools: standard CRUD plus two harder parts, the rule engine and predictions. Stretch goals can be dropped.

## Rule Editor and Predictions
The editor works like Blender's geometry nodes or shader editor: users drag blocks around a pannable, zoomable canvas and wire outputs (right side) to inputs (left side). Sockets are color-coded by data type, and the finished graph defines how the server picks clothes.
- **Inputs:** Clothing Search (returns a list of clean items), Weather, Date, Number
- **Lists:** Filter, Sort by condition, Pick Random, Pick Index
- **Logic/output:** Compare, AND/OR/NOT, If/Else, Wear This

*Example: if the low is below 40°F, search shirts with warmth 4+, pick one at random, and wear it.*

Rules run in priority order; the first to fill a slot wins. Unfilled pants and shirt slots get a random clean item. The calendar runs the same engine over forecast days, simulating wears (with no washing) without changing saved data.

## Technical Requirements
**Stack (no substitutions)**
- **React SPA:** client-side routing with no full-page reloads. Views: Login, Dashboard, Wardrobe, Rule Editor (using React Flow), Calendar, Laundry, Settings.
- **Express API:** returns JSON and renders no pages. Endpoints:
  - `/api/auth` (register, login, logout)
  - `/api/items`, `/api/rules` (CRUD)
  - `/api/outfits` (today, override, mark worn, calendar)
  - `/api/laundry` (due, washed)
  - `/api/weather`, `/api/settings` (forecast, location)
- **PostgreSQL tables:**
  - `users` (login, location)
  - `items` (type, color, warmth, image path, wear limit, wear count)
  - `rules` (priority, node graph as JSONB)
  - `outfits` (date, worn flag)
  - `outfit_items`, `wash_events` (wash date)

**Relationships:** A user has many items, rules, and outfits. Outfits and items are many-to-many through `outfit_items`. An item has many wash events.

**Meaningful database use:** Every suggestion depends on stored wardrobe, rules, wear history, and laundry status.

**Building on the course:** Applies React components, state, and routing; REST API design with Express; and relational modeling in PostgreSQL, then extends them with graph evaluation, file uploads, and an external API.

## AI Use
- **Tools and tasks:** Claude Code for scaffolding, migrations, API routes, React components, the rule engine, and tests
- **Verification:** Review diffs, run automated tests on rule and laundry logic, try features by hand, and make sure I can explain all submitted code

## Learning, Risks, and Open Questions
- **To learn:** React Flow, graph evaluation, image uploads, NWS API
- **Risks:** Invalid or looping rule graphs (validate on save); weather outages (use cached forecast); no clean items (warn the user)
- **Open question:** Which nodes give enough flexibility without making the editor confusing?

## Submission
**Zip file**, runnable with `npm install`, `npm run migrate`, `npm run client-dev`, and `npm run server-dev`. The README will explain PostgreSQL setup. All features will be usable after registering an account.
