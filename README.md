# Swiggy Campus

Swiggy Campus is a locally runnable campus food marketplace prototype for Graphic Era (Deemed to be University), Dehradun. It combines independent mess and cafe ordering, regular meal memberships, FitMeals memberships, campus meal polls, order tracking, one-time meal redemption, and student kitchen internships. Demo outlet names, inventory, prices, nutrition and student records are fictional. This is not an official Swiggy product.

## Run locally

1. Install Node.js 22 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env.local` and set the options you need.
4. Run `npm run dev` and open http://localhost:3000.

Core demo flows work without credentials. Demo sessions, orders, votes, memberships and partner operations are stored server-side in `.campus-demo/campus-v1.sqlite` using Node's SQLite support. Keep this directory out of source control and back it up only if you want to retain local demo data. `CAMPUS_DEMO_ENABLED=false` disables the demo API. On Vercel, explicitly set `CAMPUS_DEMO_ENABLED=true` to enable this local/demo adapter; the durable production deployment should use Supabase.

## Main paths

- Home and nearby discovery: `/#home`
- Provider directory: `/#messes`
- FitMeals: `/#fitmeals`
- Polls and weekly menus: `/#polls`
- Student food program and cafe: `/#program`
- Regular and FitMeals plans: `/#plans`
- Student, owner, intern and admin profile/demo tools: `/#profile`
- Partner operations: `/#partner`
- Order tracking: `/#orders`

Owner meal menus are scoped to Breakfast, Lunch or Dinner. Each pilot outlet has its own seven-day seed schedule and tomorrow polls. Mess and FitMeals polls require an active verified membership covering that meal. Cafe polls accept verified campus students. Poll totals refresh from the shared demo database every 15 seconds while the page is open.

Choose a delivery point from the location control. Geolocation is requested only after the student presses Use current location. The default school is Graphic Era in Dehradun; the selected delivery point is independent. Delivery is checked against the configured 3 km pilot radius and the outlet service area. The map uses OpenStreetMap tiles with attribution and provides a local schematic fallback if the tile service is unavailable. Coordinates and distance are straight-line estimates, not road-route estimates.

## Payments and integrations

With no Razorpay keys configured, checkout is explicitly simulated and does not charge a payment method. Optional Razorpay Test Mode is enabled by server-only `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`; the browser key ID may be exposed as `NEXT_PUBLIC_RAZORPAY_KEY_ID`. Do not use live credentials for this prototype. The payment adapter verifies the checkout signature and capture status on the server.

Google Maps/Places/Geocoding/Routes variables are documented placeholders only; those APIs are not wired into this prototype. Enabling them requires an authorized, billing-enabled Google project and restricted keys, which were not supplied or activated. The working map uses OpenStreetMap tiles with attribution; set `NEXT_PUBLIC_MAP_PROVIDER=schematic` to use its local fallback. Distance checks use straight-line coordinates. Swiggy MCP credentials/connectors are not included in this workspace, so Swiggy network data or operational systems are not accessed.

## Supabase setup

The SQL schema and migrations describe the production data model; the prototype currently uses the local SQLite demo adapter and does not connect to Supabase Auth or a hosted database. In a Supabase project, apply `supabase/schema.sql` first, then migrations `003_campus_marketplace.sql` and `004_meal_specific_cafe_polls.sql` in order. Review the policies for the project's auth configuration and test them before enabling real users. Set the Supabase URL and public anon key for the application adapter, and keep the service-role key on the server only. Applying SQL locally or connecting a project requires database credentials, which are not present here.

Brevo variables are listed for Supabase Auth SMTP configuration. Email verification is not sent by the local demo adapter; demo student and owner roles are pre-seeded.

## Validation

Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build`. See `TEST_REPORT.md` for the latest recorded results, and `KNOWN_LIMITATIONS.md` for demo boundaries and service dependencies. Playwright responsive screenshots cover the six requested viewport widths and representative discovery, membership and student-program screens.
