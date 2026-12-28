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
- Apply `supabase/migrations/20261228163509_hjalmar_customer_isolation_and_owner_onboarding.sql` before deploying
  the new Edge Function. Keep JWT verification at the verified existing setting
  (false) because the function independently authenticates app session tokens
  and verifies Auth access tokens for owner actions. Do not expose service-role keys.
- Deploy subsequent migrations in chronological order, then `supabase/functions/hjalmar-api/index.ts` and the frontend.
- `npm ci`, `npm test` (Node 24), `npm run build`. SQL test:
  `tests/isolation.sql` uses disposable fixture rows inside a rolled-back
  subtransaction; don't substitute actual residents or credentials.
  Also run `tests/owner_lifecycle.sql` and `tests/property_self_service.sql`
  using the authorized existing owner as identity evidence; all synthetic rows
  are rolled back.
- No new third-party dependencies, paid services or API subscriptions.

## Owner access and onboarding

The public site never grants administrator rights by itself. An owner invitation
is pre-approved and stored server-side. The owner chooses **Admin → Aktivera
inbjudet ägarkonto**, supplies their invited email and a strong password (at
least 12 characters), confirms the email with Supabase Auth and logs in. The
backend verifies the Auth access token and confirmed email, consumes the
unexpired invitation atomically, and binds administrator rights to the stable
Auth UUID. Arbitrary registered Auth users receive no owner rights.

To reserve a new owner invitation after a separate owner authorization, insert
the specific verified recipient email in `public.hjalmar_owner_invites` through
the database administration channel (short expiry; no plaintext passwords).
Only authorize the intended owner. Do not put an owner's email in source code.
The allowlist and invitation table are inaccessible to browser roles.
The owner logs into **Admin**, creates a customer with a unique login name,
an eight-digit temporary PIN and a property entitlement (1–1000; default 1),
then shares the login and PIN securely. No first property is required. Customer
contact and billing metadata are optional, private to the system owner, and
editable without changing credentials or any property address. No billing is
triggered by setting the entitlement.

A landlord signs in under **Hyresvärd**, opens **Mina fastigheter**, and can
register a property within their assigned entitlement using city, street and a
Swedish five-digit postcode. The landlord must confirm authority to manage the
property. This is a confirmation, not independent ownership verification.
The owner can also manually add a property within the same entitlement. An
atomic database trigger serializes quota checks on the customer row; only the
owner may change the limit, and it cannot be lowered below existing property
count. Existing addresses cannot be reassigned to another organization.
A landlord can create residents, change PINs, configure passes and rules and
manage bookings. Additional properties inherit the organization credential; a
PIN change applies to all of that customer's properties. Do not use shared PINs
for system owners.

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

### Customer lifecycle

The authorized owner can pause or reactivate an organization without deleting
any bookings. Pausing revokes its active resident and landlord sessions and
blocks new logins; already-authorized in-flight requests may finish. An owner
can set a new eight-digit landlord PIN, which invalidates all existing
landlord sessions for that customer. Share the temporary PIN securely.
