# Prompt 5 implementation and verification

Updated 17 December 2026. This report covers the local Campus Food prototype in this repository.

## Implemented

- **Distinct outlet menus and voting:** 5 illustrative outlets now have 83 dishes total: Ghar Ka Swaad (23), FitClub Kitchen (21), Campus Brew Cafe (14), The Hungry Corner (13), and proposed Campus Culinary Cafe (12). Each has a seven-day schedule with separate breakfast, lunch, and dinner options. Daily polls are tied to outlet, date, and meal. FitClub dishes include serving-level protein and calorie estimates. Owner actions are restricted to that owner's outlet. Existing workspaces receive a one-time menu rotation migration.
- **Accounts and access:** Hosted Supabase Auth handles signup, login, email verification, resend, password recovery, and reset. Campus Food issues short-lived HttpOnly sessions, hashes registered session identifiers at rest, revokes them at logout, and checks roles on the server. Admins are allowlisted by Auth UUID; student enrollment is separately reviewed; partners request access; intern access begins only after application approval.
- **Location:** Browser GPS is explicit opt-in. Manual map pins, saved addresses, OpenStreetMap, approximate distance sorting, outlet pins, and campus serviceability work without Google. Optional Google Geocoding and Routes API calls are server-side, bounded to the campus service area, rate-limited per process, and disabled unless configured.
- **Payments:** Checkout creates server-side Razorpay Test Mode orders, opens Razorpay Checkout, checks the HMAC signature and the provider's captured payment/order/amount/currency, and prevents payment reuse. A purchase is recorded only after verification. Simulated checkout is development-demo-only. Receipts and transaction references appear in order and membership history.
- **Email:** Supabase verification and reset templates are supplied. Brevo SMTP sends branded operational emails from an authenticated, verified sender through an idempotent notification queue for welcome, orders, memberships, applications, decisions, rewards, and account events. The protected mail job handles bounded batches and isolates delivery failures from orders.
- **Rewards and partnership:** Students can opt into birthday eligibility. Admin campaigns support birthday or campus audiences, discounts or complimentary items, outlet targeting, dates, minimums, redemption limits, and budgets. Student notifications, redemption history, campaign spend, and redemption counts appear in the portals. The proposed university cafe, internship review, supervisor tasks, attendance, stipend and reimbursement records have role-specific access controls.
- **Configuration:** `.env.example`, README, email templates, and this report document setup. `.env.local` is ignored by Git; a scan found no provider-secret patterns in tracked files.

## What was actually tested

| Check | Result |
| --- | --- |
| `npm run lint` | Passed |
| `npm run typecheck` | Passed |
| `CAMPUS_TEST_BUILD=true npm run build` | Passed; optimized production compilation and static generation succeeded |
| Playwright browser cases | All 6 cases printed as passed, including menus/voting, checkout, rewards, internship access, location fallback and responsive layouts. The runner did not exit after the last case and had to be interrupted during teardown. |
| Production auth/security smoke | Demo identities and public admin switching were rejected; invalid password was rejected; a verified Supabase user received a student session; logout revoked it. |
| Supabase Auth | Project settings reported email signup enabled and email confirmation required. Signup and password-recovery requests were accepted; confirmed-account login was exercised. |
| Razorpay | Test credentials reached the API; a ₹59 test order was created; unsigned payment confirmation was rejected. No live payment was enabled. |
| Brevo SMTP | SMTP authentication succeeded and one authorized sample receipt was accepted for delivery. |
| Google Maps | Not connected or tested; no Google Cloud key was supplied. Manual/OpenStreetMap fallback was exercised in Playwright. |
| Swiggy MCP | Not connected; no authorized competition connector or tool documentation was available. |

The Playwright tests use the explicitly isolated demo workspace and simulated checkout. The test runner teardown issue is still open even though all six browser cases completed successfully.

## Configuration and remaining limits

- **Supabase email:** Add the verified Brevo SMTP login/password and sender in Supabase Dashboard → Auth → SMTP Settings. Set the deployed Site URL and allowed redirect URLs, then paste the supplied confirmation and recovery templates into their respective Auth email templates. If the authorized test signup is still awaiting verification, click that inbox link once before signing in.
- **Supabase marketplace database:** The CLI is not installed in this workspace. The provided Postgres URL still contains `[YOUR-DATABASE-PASSWORD]`, so migrations were not applied. Hosted Supabase Auth is connected, but profiles, orders, menus, polls, rewards, and email-job state still use the local SQLite adapter. For Render, apply the reviewed SQL migrations and replace this adapter before scaling beyond one persistent-disk instance. Do not paste a database password or secret API key into chat.
- **Admin:** After verifying the intended administrator account, put its Auth UUID in server-only `CAMPUS_ADMIN_USER_IDS` and restart the app. Admin is not publicly selectable at registration.
- **Maps:** Google address search, map embedding, and driving-time estimates require restricted keys and explicit opt-in in both browser and server settings. Keep the feature disabled until those keys and quotas are configured.
- **Razorpay:** The app is configured with test credentials only. Complete a browser checkout using Razorpay's test instruments to verify the full client-side payment UI. Webhooks, refunds, live payments, and automatic reconciliation of late captures are not included.
- **Brevo jobs:** Configure a random `CAMPUS_MAIL_JOB_TOKEN` and schedule authenticated POST requests to `/api/mail` to deliver queued operational events. Supabase Auth verification and password-reset email delivery specifically depend on the SMTP settings in the Supabase dashboard.
- **Competition integration:** Outlet locations and listings are prototype data. Swiggy MCP remains unavailable until official credentials and supported tool documentation are provided.

## Manual steps before Prompt 6 deployment work

1. Configure Supabase Auth SMTP, Site URL, redirects and email templates.
2. Set the verified administrator UUID and a strong mail-job token in the deployment environment.
3. Decide whether to connect Google Maps; if yes, supply appropriately restricted keys and quotas in the local/deployment environment.
4. Apply and review the database migrations with an authenticated Supabase CLI or SQL Editor, then move marketplace persistence off local SQLite before multi-instance deployment.
5. Finish a browser Razorpay Test Mode checkout and confirm the test receipt in order history.
