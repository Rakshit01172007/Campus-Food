# Campus Food

Campus Food is a pilot marketplace for Graphic Era (Deemed to be University), Dehradun. The five outlets, their menus, delivery activity, and the proposed Campus Culinary Cafe partnership are illustrative.

## Run locally

Use Node.js 22.13 or newer, install dependencies with `npm ci`, and copy `.env.example` to `.env.local`. Start with `npm run dev`. Campus Food opens at [localhost:3000](http://localhost:3000).

Use `CAMPUS_DEMO_ENABLED=true` in local development to try the demo accounts. Set it to `false` to use registered accounts. Production builds ignore the demo flag and require verified Supabase accounts for protected actions. The demo starts with simulated payments unless `CAMPUS_PAYMENT_MODE=razorpay_test` is set.

Local demo records are stored in `campus-v1.sqlite` under `CAMPUS_DATA_DIR`. The hosted app stores its shared workspace in the existing Supabase project. Apply [migration 005](supabase/migrations/005_campus_portal_storage.sql) and configure `SUPABASE_SECRET_KEY` as a server-only environment secret before deploying. The storage functions are available only to the service role. Back up an existing SQLite workspace before moving environments.

## Supabase Auth and verification email

1. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for Supabase Auth. The hosted workspace and staff provisioning also use the server-only secret described above.
2. In Supabase Auth, enable email signups and require email confirmation. Set **Site URL** to the app origin, for example `http://localhost:3000` during local testing, and update it to the HTTPS origin for deployment.
3. Enable [custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp). Use `smtp-relay.brevo.com`, port 587, the SMTP login from Brevo's SMTP settings, its SMTP key as the password, and your verified sender as the From address.
4. In Auth → Sign In / Providers → Email, keep email confirmation enabled and set Email OTP length to 6 and expiration to 600 seconds. In Auth → Email Templates, set the Confirm signup subject to **Your CampusFood verification code** and use [confirm-signup.html](supabase/email/confirm-signup.html) for its body. The template's 10-minute expiry must match the provider setting. Keep the provider's per-address mail cooldown at 60 seconds or longer.
5. Use [reset-password.html](supabase/email/reset-password.html) for Reset password, with the production Site URL in Auth → URL Configuration. Disable Brevo link tracking if it rewrites the reset link.

## Staff access

From the sign-in screen, use the staff email and temporary password. The app will require a replacement password of at least 20 characters before granting dashboard access. After setting it, sign in again. Administrators open Campus administration, outlet owners open their assigned outlet, and approved HM interns open My internship.

Provisioning is run from a trusted terminal with the Supabase secret in the ignored `.env.local`. After verifying control of the approved Gmail inbox, run `node --env-file=.env.local scripts/provision-staff.mjs --base-email <authorized-gmail> --credentials <private-path>/DEMO_CREDENTIALS.local.txt --confirm-inbox`. Keep the file outside shared or synced folders. The command restricts the file to the current Windows operator and preserves existing credentials when it is rerun. A conflicting Auth identity is reported without assigning it privileges. The app reads managed staff permissions from Supabase-controlled app metadata and enforces outlet scope on the server.

Administrators can refresh the verified account directory from **Accounts** after a storage migration. New users appear after their first app login. Students can contact campus support through Profile. Outlet owners receive feedback associated with completed orders for their outlet.

## Razorpay and operational email

Use matching `rzp_test_…` values in `RAZORPAY_KEY_ID` and `NEXT_PUBLIC_RAZORPAY_KEY_ID`. The test secret belongs in `RAZORPAY_KEY_SECRET`. Checkout verifies the provider order ID, signature, amount, currency and captured status before recording an order or starting a fixed-term membership. Membership purchases use one-time payments.

Set `BREVO_SMTP_USER`, `BREVO_SMTP_PASSWORD` and `BREVO_SMTP_FROM` on the app server for welcome, order, membership, internship, reward, and account notifications. Configure a scheduler to POST to `/api/mail` with `Authorization: Bearer <CAMPUS_MAIL_JOB_TOKEN>`. Choose a random token of at least 32 characters. The job queues eligible membership expiry and reward messages and sends at most 10 queued messages per call. Campus events and delivery state are stored separately from order success. A failed or uncertain SMTP attempt is held for operator investigation to prevent automatic duplicate sends.

## Maps and competition MCP

Manual pin selection, browser GPS, saved addresses, OpenStreetMap and straight-line serviceability work without Google. To enable Google explicitly, set both `CAMPUS_GOOGLE_MAPS_ENABLED=true` and `NEXT_PUBLIC_GOOGLE_MAPS_ENABLED=true`. Configure `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` for Maps Embed with origin restrictions, `GOOGLE_MAPS_SERVER_API_KEY` for Geocoding, and `GOOGLE_MAPS_ROUTES_API_KEY` for driving estimates. Use restricted keys and set quotas in Google Cloud before enabling requests. Estimates supplement the campus delivery boundary.

The [Food for Thought 2.0 brief](https://www.foodforthoughtchallenge.in/) evaluates applicable Swiggy MCP usage. An authorized competition connector and tool documentation are needed before wiring it to discovery or ordering.

## Verification

Run `npm run lint`, `npm run typecheck`, `npm run build`, and `npm test`. The Playwright suite runs against an isolated local workspace with simulated payments. Provider smoke checks and integration gaps are recorded in [TEST_REPORT.md](TEST_REPORT.md).
