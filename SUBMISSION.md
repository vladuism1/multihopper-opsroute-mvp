# Superteam Earn Submission Draft — OpsRoute (MultiHopper Build & Route Challenge)

> **Before submitting:** Complete `02 / GO LIVE` onboarding at `https://business.multihopper.com/developers/#access`, deploy to a public HTTPS URL, and verify at least **$100,000** in genuine **mainnet** qualifying volume. Do **not** submit devnet activity or placeholder URLs.
> **Deadline:** `2027-01-11T21:59:59Z` · **Submit on:** https://superteam.fun/earn/listing/multihopper-build-and-route-challenge-up-to-dollar50000-revenue-share-1

---

## Product Name
**OpsRoute** — Non-Custodial Treasury & Contributor Payout Console on MultiHopper

## Live Product URL
`<REPLACE_WITH_PUBLIC_HTTPS_URL>`

## Short Demo Video (60–90s)
`<REPLACE_WITH_LOOM_OR_UNLISTED_YOUTUBE_URL>`

## Repository / Review Access
`<REPLACE_WITH_GITHUB_REPO_URL>`

## Registered MultiHopper Integration ID
`<REPLACE_WITH_MAINNET_INTEGRATION_ID>`

## Contact Details
- Telegram: `<@your_handle>`
- Email / X: `<your_contact>`

---

## Problem & Solution
Web3 teams, DAOs, and agencies running recurring contributor, bounty, and vendor disbursements on Solana face two operational hurdles: batching payouts safely across wallets and maintaining smart-contract-level compliance screening for finance/audit review.

**OpsRoute** wraps MultiHopper's non-custodial programmable routing API (single transfers, Multi-Send up to 20 recipients, and optional custom hop routes) into a zero-dependency operations console:
- CSV import for batch disbursements with pre-flight `MH_018` overlap/sum validation before API calls.
- Enforced two-call `confirm-broadcast` transaction lifecycle (`keeperFundingTx` broadcast & confirmed first to prevent double-funding, followed by deployment bundle confirmation and status polling past `awaiting_signature`).
- Raw-body HMAC-SHA256 webhook verification (`timingSafeEqual`) for automated status monitoring.
- Native TRM Labs smart-contract compliance screening inherited directly from MultiHopper.
- Live fee & integrator revenue calculator tracking exact `0.5%` customer fee / `0.25%` integrator share and challenge pool scaling.

## Technical Integration Details
- Base API: `https://multihopper.com/api/v1` (devnet validated against `https://devnet.multihopper.com/api/v1`)
- Endpoints used:
  - `POST /transfers/estimate`
  - `POST /transfers`
  - `GET /transfers/:id`
  - `POST /transfers/:id/prepare`
  - `POST /transfers/:id/confirm-broadcast`
  - `GET /webhooks` / webhook receiver at `/webhooks/multihopper`
- Devnet verification snapshot (`0.5 WSOL`, `3` hops, `tier_1`): `percentFeeBps: 50`, `percentFeeRaw: 2485696`, `integratorPercentShare: 1242848`, `screeningFeeLamports: 2000000`.
- Full technical docs & quickstart: see `README.md` in repository.

## Verifiable Mainnet Transaction Evidence
| Date (UTC) | Purpose | Principal (USD) | MultiHopper Transfer ID | Mainnet Tx Signature(s) |
|---|---|---:|---|---|
| `<YYYY-MM-DD>` | `<Payroll / Vendor / Bounty batch>` | `<$amount>` | `<tr_...>` | `<solscan_tx_link>` |

## Qualifying Volume Summary
- Formula: `qualifyingVolume = collected MultiHopper percentage fees / 0.0025` (principal counted once; hops & Multi-Send splits excluded from multiplying volume).
- Total Mainnet Principal Routed: `$<TOTAL_USD>`
- Collected MultiHopper Percentage Fees (0.25% share): `$<FEES_USD>`
- Verified Qualifying Volume: `$<QUALIFYING_USD>`
- Repeat Usage / Active Teams: `<COUNT_TEAMS>` teams, `<COUNT_BATCHES>` batches

## Genuine Customer / Use-Case Evidence
*(Share sensitive invoices/partner details privately with the MultiHopper review team via `@enigmafund` or `@Multihopper` — never post private docs publicly.)*
- Summary of participating teams & business purpose: `<BRIEF_PUBLIC_SUMMARY>`
