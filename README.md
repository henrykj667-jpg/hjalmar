# HJALMAR — digital tvättstugebokning

Production: https://hjalmar.vercel.app/

React + Vite/PWA, Supabase PostgreSQL and Edge Function `hjalmar-api`. No direct
database access is given to residential, landlord or administrator browsers.
The app has independent resident/landlord sessions and an owner portal protected
by Supabase Auth and a server-side administrator allowlist.

## Setup and deployment

- Existing customers: retain their login name, active PIN hashes, booking IDs and
  house IDs. The organization migration assigns stable IDs. New customers use
  unique login names and an eight-digit initial landlord PIN.
- Apply `supabase/migrations/20261228173000_customer_isolation.sql` before deploying
  the new Edge Function. Keep JWT verification at the verified existing setting
  (false) because the function independently authenticates app session tokens
  and verifies Auth access tokens for owner actions. Do not expose service-role keys.
- Deploy `supabase/functions/hjalmar-api/index.ts`; then deploy the frontend.
- `npm ci`, `npm test` (Node 24), `npm run build`. SQL test:
  `tests/isolation.sql` uses disposable fixture rows inside a rolled-back
  subtransaction; don't substitute actual residents or credentials.
- No new third-party dependencies, paid services or API subscriptions.

## Owner access and onboarding

The public site never grants administrator rights by itself. Create/invite the
verified owner via Supabase Auth in the dashboard and let the owner establish
their password using the secure Auth flow. Authorize only that verified Auth user:

```sql
insert into public.hjalmar_admins (user_id)
select id from auth.users
where lower(email)=lower('<verified owner email>') and email_confirmed_at is not null
on conflict do nothing;
```

Check one intended identity was admitted. Never store passwords in this repository,
never authorize a user based on a client-supplied email, and do not enroll an
unverified identity. The allowlist is inaccessible to browser roles.
The owner logs into **Admin**, adds a customer with a unique login name and first
property, then shares the login and temporary PIN securely. A landlord can
create residents, change PINs, configure passes and rules and manage bookings.
Additional properties inherit the organization credential; a PIN change applies
to all of that customer's properties. Do not use shared PINs for system owners.

## Supported scope and operational safeguards

- One bookable laundry room per property, up to 24 non-overlapping passes.
- Weekly booking limits use Swedish time; slots with upcoming bookings cannot
  be removed until those bookings are resolved. Duplicate/overlapping bookings
  are rejected by the database and batch booking is atomic.
- Resident identities are not disclosed to other residents; occupants see
  availability and their own bookings. Landlords can see their property roster.
- Removing a resident disables their account and revokes sessions. Their past
  booking history and existing future bookings are retained, so the landlord
  can resolve reservations without unexpected data loss.
- No public self-registration, automated payment, customer invoicing or
  outbound marketing. An owner may manually onboard and invoice an agreed pilot.
- The owner must finalize the business identity, pricing, support contact,
  data-protection documentation, retention policy and applicable agreements
  before commercial onboarding. Do not present this as a legal certification.

## Rollout safety

Supply the migration and deployed function source from this repository. Before a
release verify current schema, live booking counts/digests and the test rollbacks.
A failed frontend deployment does not require rolling back the database.
If the new Edge Function must be temporarily rolled back, restore its prior
source only while new customer onboarding and PIN changes are paused; legacy
code does not enforce the new organization boundary. Keep the additive schema
rather than removing customer data. Recover forward promptly.
