# Known limitations

- The 5 outlets and proposed Graphic Era partnership are demonstration records. Delivery tracking uses simulated riders. Menu photos are illustrative and nutrition values are estimates.
- Supabase Auth manages verified identities. The hosted workspace persists in Supabase through migration 005. Local demos use isolated SQLite workspaces. The hosted workspace is a single serialized document for the pilot, with per-request reads and writes governed by the app server.
- Checkout only accepts Razorpay test credentials. Automated browser journeys use development simulation. A captured payment arriving after a checkout expires, or after a price or availability change, needs manual reconciliation. Automated gateway webhooks and refunds are outside the current flow.
- Configure Supabase custom SMTP and the supplied verification and recovery templates on the project before deploying. The app's separate Brevo connection is used by the scheduled operational mail job. A failed or interrupted SMTP attempt needs manual review.
- Google address search, map embedding and road estimates require restricted Google keys and explicit opt-in. The manual pin picker and OpenStreetMap continue to work without Google.
- Swiggy MCP awaits the authorized competition connector and tool documentation.
- Administrators can review order and membership records, manage support tickets, inspect operational audit entries, and check refund status recorded by Razorpay. Gateway refunds and order cancellation still require operator handling.
