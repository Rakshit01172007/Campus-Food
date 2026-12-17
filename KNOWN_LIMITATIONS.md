# Known limitations

- Student, partner, intern and administrator accounts are demo identities. The API enforces demo roles, but this is not a replacement for production authentication, university email verification or admin provisioning.
- Local demo data uses a SQLite file and is suitable for one development instance. It is not configured as a shared or durable database for multi-instance hosting.
- The Supabase schema and migrations 003 and 004 are prepared but have not been applied to a project. There is no project URL, database connection or auth configuration in this workspace.
- Razorpay checkout uses its Test Mode adapter only when test credentials are supplied. Otherwise payment is simulated. No live payment can be taken by the current setup.
- Google Maps, Places, Geocoding and Routes APIs are not wired; the example variables are placeholders. No authorized Google project/keys were supplied, and no billing was enabled. The working fallback uses an attributed OpenStreetMap map, manual pins and demo locations; distance is straight-line, not road travel time.
- Swiggy MCP access and credentials are not available in this workspace. Outlet/catalog content is fictional and seeded for demonstration; no Swiggy production data, orders or partner operations are connected.
- Campus delivery uses a 3 km pilot-radius rule. Seeded outlet placement, service hours, fees and rider progress are illustrative. There is no live delivery-partner dispatch network.
- Generated local dish photos and demo nutrition details are illustrative. Nutrition is not medically verified.
- The student-program cafe and Hotel Management internship workflow is a prototype; it does not constitute a university partnership, hiring commitment, stipend payment or attendance system.
- Email verification and password recovery require Supabase Auth and SMTP setup; demo sessions use seeded roles.
- Mess and FitMeals polls require a verified active membership covering the meal. Cafe poll access uses verified student status because cafes do not sell meal memberships in this demo.
- Database migration policies need to be reviewed and tested in the target Supabase project before deployment. No live database was available for execution of the migration.
