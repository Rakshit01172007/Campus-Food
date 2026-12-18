# Campus Food

Campus Food is a pilot marketplace for Graphic Era (Deemed to be University), Dehradun. The five outlets, their menus, delivery activity, and the proposed Campus Culinary Cafe partnership are illustrative.

## Run locally

Use Node.js 22.13 or newer, install dependencies with `npm ci`, and copy `.env.example` to `.env.local`. Start with `npm run dev`. Campus Food opens at [localhost:3000](http://localhost:3000).

Use `CAMPUS_DEMO_ENABLED=true` in local development to try the demo accounts. Set it to `false` to use registered accounts. Production builds ignore the demo flag and require verified Supabase accounts for protected actions. The demo starts with simulated payments unless `CAMPUS_PAYMENT_MODE=razorpay_test` is set.

Application records are stored in `campus-v1.sqlite` under `CAMPUS_DATA_DIR`. Use a persistent writable disk and a single app instance on Render. Hosted Supabase Auth manages identity. The SQL schema and migrations are preparation for a separate hosted marketplace data adapter.

## Supabase Auth and verification email

1. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in the server environment. The app does not need the Supabase secret API key or a Postgres password for authentication.
2. In Supabase Auth, enable email signups and require email confirmation. Set **Site URL** to the app origin, for example `http://localhost:3000` during local testing, and update it to the HTTPS origin for deployment.
3. Enable [custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp). Use `smtp-relay.brevo.com`, port 587, the SMTP login from Brevo's SMTP settings, its SMTP key as the password, and your verified sender as the From address.
4. In Auth → Sign In / Providers → Email, keep email confirmation enabled and set Email OTP length to 6 and expiration to 600 seconds. In Auth → Email Templates, set the Confirm signup subject to **Your CampusFood verification code** and use [confirm-signup.html](supabase/email/confirm-signup.html) for its body. The template's 10-minute expiry must match the provider setting. Keep the provider's per-address mail cooldown at 60 seconds or longer.
5. Use [reset-password.html](supabase/email/reset-password.html) for Reset password, with the production Site URL in Auth → URL Configuration. Disable Brevo link tracking if it rewrites the reset link.
5. Sign up and verify the intended admin account first. Copy its Auth user UUID from the dashboard into `CAMPUS_ADMIN_USER_IDS`. Restart the app and sign in. Students request enrollment verification before membership and reward access. Outlet partners create an account and request access from Profile, then an admin approves and assigns the outlet.

## Razorpay and operational email

Use matching `rzp_test_…` values in `RAZORPAY_KEY_ID` and `NEXT_PUBLIC_RAZORPAY_KEY_ID`. The test secret belongs in `RAZORPAY_KEY_SECRET`. Checkout verifies the provider order ID, signature, amount, currency and captured status before recording an order or starting a fixed-term membership. Membership purchases use one-time payments.

Set `BREVO_SMTP_USER`, `BREVO_SMTP_PASSWORD` and `BREVO_SMTP_FROM` on the app server for welcome, order, membership, internship, reward, and account notifications. Configure a scheduler to POST to `/api/mail` with `Authorization: Bearer <CAMPUS_MAIL_JOB_TOKEN>`. Choose a random token of at least 32 characters. The job queues eligible membership expiry and reward messages and sends at most 10 queued messages per call. Campus events and delivery state are stored separately from order success. A failed or uncertain SMTP attempt is held for operator investigation to prevent automatic duplicate sends.

## Maps and competition MCP

Manual pin selection, browser GPS, saved addresses, OpenStreetMap and straight-line serviceability work without Google. To enable Google explicitly, set both `CAMPUS_GOOGLE_MAPS_ENABLED=true` and `NEXT_PUBLIC_GOOGLE_MAPS_ENABLED=true`. Configure `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` for Maps Embed with origin restrictions, `GOOGLE_MAPS_SERVER_API_KEY` for Geocoding, and `GOOGLE_MAPS_ROUTES_API_KEY` for driving estimates. Use restricted keys and set quotas in Google Cloud before enabling requests. Estimates supplement the campus delivery boundary.

The [Food for Thought 2.0 brief](https://www.foodforthoughtchallenge.in/) evaluates applicable Swiggy MCP usage. An authorized competition connector and tool documentation are needed before wiring it to discovery or ordering.

## Verification

Run `npm run lint`, `npm run typecheck`, `npm run build`, and `npm test`. The Playwright suite runs against an isolated local workspace with simulated payments. Provider smoke checks and integration gaps are recorded in [TEST_REPORT.md](TEST_REPORT.md).
