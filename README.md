# Raashan

A group-buying marketplace where neighbours pool pantry orders and unlock wholesale price tiers.

**[Open the Vercel site](https://raashan-pi.vercel.app)**

## Deployment and demo

The hosted storefront responds. Cloud checkout requires the server-side Supabase secret. The local demo supports a complete simulated order, refund, and pickup flow.

Neighbours pool orders for pantry staples, unlock a common wholesale price, and collect packs at their society. This implementation targets a one-society pilot with 20 catalogue items and four roles.

## Run and verify

Requires Node.js 22 or newer. The build has zero npm dependencies.

```sh
npm run build
npm test
npm start
```

Open http://127.0.0.1:3000. The role picker is available in local demo mode. Demo data persists in the ignored .data directory.

1. As Resident, open Whole Wheat Atta and buy five packs on the same deal. The screen shows the first-tier charge and the next threshold.
2. Switch to Coordinator, open Dashboard, and simulate cutoff. Switch back to Resident to see the locked price and refund.
3. As Wholesaler, confirm the bulk order and mark it delivered.
4. As Resident, copy the pickup code. As Coordinator, enter it beside the order. Reuse is rejected. Record one damaged or missing pack to see a separate refund entry.
5. Buy one pack on a different deal and simulate cutoff to verify the full refund when the two-pack minimum is missed.
6. Open Platform admin’s dashboard to see approved entities and audit history.

## Pilot architecture

Browser → Node HTTP API → Supabase Auth and Postgres. Razorpay sends a signed capture event to the API. Pricing, access checks, settlement, and audit logging run server-side. The app is a responsive installable web app with a cached shell. Deal counts refresh every 15 seconds while the tab is visible.

Postgres stores one versioned market document for the small pilot. A conditional update compares the previous version so concurrent joins and closes cannot overwrite one another. All browser roles have zero direct table privileges and RLS is on. The API checks the verified Auth user ID against the roster and filters orders and deals by role, ownership, and society. A single record serializes writes and grows with the ledger. Before multiple societies or sustained traffic, migrate to normalized deals, orders, and ledger tables with per-deal row locking and independent reconciliation.

Payments use integer paise. Checkout charges the first tier, and only verified captures count towards a deal. Cutoff locks the cheapest eligible tier or cancels the deal. Captures received after cutoff are queued for full refund. Refund entries are claimed before submission and matched later by receipt. An ambiguous submission stays in reconciliation and requires an operator to check Razorpay before any retry. The app accepts Razorpay test keys only.

## Configure a hosted test pilot

1. Apply the SQL migration under supabase/migrations to an isolated project. Run supabase/tests/rls.sql as the database owner.
2. Set up [verified Gmail authentication](AUTHENTICATION.md). Have one user per role sign in with Google to create their Supabase accounts. Run the following command with the four corresponding addresses, then execute the printed SQL in the project SQL Editor. It refuses to overwrite an initialized market. The admin signs in and approves the society and supplier.
   ```sh
   node scripts/bootstrap.mjs resident@example.com coordinator@example.com supplier@example.com admin@example.com
   ```
3. In Vercel, import the repository as Other with public as the output directory and Node.js 24. Enter the values from .env.example in Project Settings. Keep the Supabase secret key, Razorpay secrets and cron secret server-side. Keep demo mode on loopback.
4. Deploy and add a Razorpay test webhook for payment.captured at /api/webhook. Set the matching webhook secret and enable automatic capture. Configure a cutoff/refund schedule using /api/cron with a Bearer CRON_SECRET header. The bundled Vercel schedule runs once daily at 14:00 UTC. Arrange a more frequent authenticated scheduler if the pilot needs prompt unattended refund processing. The server rejects joins at the actual cutoff even when the scheduler has yet to run.
5. Run the demo checklist using Razorpay test checkout and real role accounts. Confirm the appropriate purchase is captured in Razorpay, the ledger IDs match, the refund settles, and the buyer sees the final amount.
6. For operations, review Vercel function logs and pending refunds after each cutoff. Check the Razorpay dashboard for missing captures and unresolved refund receipts. Export the market record before release changes. For rollback, restore the previous Vercel deployment while preserving payment and ledger records in Postgres.

## Pilot validation

Before collecting real money, run the cycle manually with a coordinator, one supplier, WhatsApp and a simple form. Ask residents how they buy staples, what savings would justify a weekly pickup, which pack sizes they want, and what proof would make refunds credible. Track invited and participating households, minimums reached, paid packs, repeat orders, refunds, realized savings against dated store receipts, and margin after pickup and payment costs.

The seeded comparison prices are illustrative. Obtain verifiable prices before publishing savings claims. Review food licensing, tax, payment and data protection obligations with a qualified local professional. Use the official [FSSAI licensing portal](https://foscos.fssai.gov.in/), [GST portal](https://www.gst.gov.in/), [RBI](https://www.rbi.org.in/) and [MeitY](https://www.meity.gov.in/) as starting points.

The weekly pilot leaves Hindi localisation, saved lists, substitution approval, and external notifications for a later release. Share links open WhatsApp. Order status and refund status are visible within the app.
