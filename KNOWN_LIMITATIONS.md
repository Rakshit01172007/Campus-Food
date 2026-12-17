# Known limitations

- The 5 outlets and proposed Graphic Era partnership are demonstration records. Delivery tracking uses simulated riders. Menu photos are illustrative and nutrition values are estimates.
- Supabase Auth manages verified identities. Orders, profiles, votes, campaigns and mail jobs use a single instance SQLite file. The Postgres marketplace schema is prepared separately and is not connected to the running app. Preserve the data directory on a persistent disk for deployment.
- Checkout only accepts Razorpay test credentials. Automated browser journeys use development simulation. A captured payment arriving after a checkout expires, or after a price or availability change, needs manual reconciliation. Automated gateway webhooks and refunds are outside the current flow.
- Configure Supabase custom SMTP and the supplied verification and recovery templates on the project before deploying. The app's separate Brevo connection is used by the scheduled operational mail job. A failed or interrupted SMTP attempt needs manual review.
- Google address search, map embedding and road estimates require restricted Google keys and explicit opt-in. The manual pin picker and OpenStreetMap continue to work without Google.
- Swiggy MCP awaits the authorized competition connector and tool documentation.
- Complaint tickets, order cancellation, general admin audit records, and admin order and membership controls from Prompt 04 remain outside this implementation.
