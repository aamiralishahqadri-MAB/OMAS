# OMAS — Cloudflare Starter

This is a clean, isolated Cloudflare Workers + D1 application under `cloudflare-app/`. It does not replace the existing Netlify app or alter the `main` branch.

## Included in this starter
- Responsive Urdu-first interface
- D1 schema for users, sessions, departments, tasks, task updates, contacts, follow-ups and audit logs
- One-time Super Admin bootstrap protected by a Worker secret
- PBKDF2 password hashing using Web Crypto
- HttpOnly, Secure, SameSite session cookie
- Task, contact directory and follow-up create/list endpoints

## Deploy preparation
1. In Cloudflare D1, open the existing database `omas-db`.
2. Open Console and run the contents of `schema.sql` once.
3. In Workers & Pages, create a Worker from this repository or deploy this folder with Wrangler. Set the project root to `cloudflare-app`.
4. Bind the existing D1 database as `DB`; its database name and ID are in `wrangler.toml`.
5. Add a Worker secret named `BOOTSTRAP_KEY` with a long, random one-time value. Do not put this secret in GitHub or share it in chat.
6. Deploy, then open the site. The first-time bootstrap form appears only while the users table is empty. Enter the same secret, choose an employee code, name, email, and a strong password.
7. After the Super Admin is created, the bootstrap endpoint permanently closes unless the users table is intentionally emptied.

## Important limitations of this starter
- This is a working foundation, not the complete requested enterprise system.
- User creation/approval, role permissions, configurable approvals, notifications, reports, donor management, meeting minutes/PDF storage, OCR, email and WhatsApp integrations are not yet implemented.
- PDF storage is intentionally postponed; do not enable R2 or enter payment details for this starter.
- Existing Netlify records and the existing Super Admin password are not migrated. Keep Netlify unchanged until a separate, verified data migration is completed.
- Test in the isolated branch and test database before using real operational data.
