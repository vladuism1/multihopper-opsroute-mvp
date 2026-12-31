# OpsRoute — MultiHopper Build & Route Challenge MVP

Zero-dependency Node.js (ESM, Node >= 20) scaffold targeting the [MultiHopper Build & Route Challenge](https://superteam.fun/earn/listing/multihopper-build-and-route-challenge-up-to-dollar50000-revenue-share-1) on Superteam Earn.

**Deadline:** `2027-01-11T21:59:59Z` (winners announced Jan 25, 2027)

## Why OpsRoute (B2B / DAO / Contributor Payout Console)

- Hitting the **$100,000 minimum qualifying volume** with retail micro-transfers takes thousands of users.
- With payroll, bounty, KOL, and vendor batch payouts (up to 20 recipients per Multi-Send), **2–5 legitimate teams running weekly/monthly disbursements** clear `$100k+` in principal volume with verifiable business purpose (avoiding circular/prize-farming flags).
- Built-in compliance angle: MultiHopper embeds TRM Labs screening at the smart-contract level — a real selling point for ops/finance teams.

## Quickstart

```bash
cd multihopper-mvp
cp .env.example .env      # fill MH_API_KEY (mh_test_... for devnet) & MH_WEBHOOK_SECRET
npm test                  # runs unit tests (mocked API lifecycle, HMAC, ROI math)
npm run calc              # prints exact challenge pool & scenario tables
npm start                 # launches OpsRoute console on http://127.0.0.1:3847
```

To enable live Solana signing in `src/signer.mjs`:

```bash
npm install @solana/web3.js
```

## Architecture

- `src/config.mjs` — Official devnet/mainnet base URLs, mints, `Idempotency-Key` & Multi-Send limits.
- `src/client.mjs` — `MultiHopperClient` with `MH_0xx` error mapping, `Idempotency-Key` generation, and pre-flight `MH_018` route validation.
- `src/lifecycle.mjs` — Enforces the mandatory **two-call `confirm-broadcast` sequence** (`keeperFundingTx` first, remaining bundle second), `resume.*` handling, and explicit JSON `transfer.status` polling past `awaiting_signature`.
- `src/signer.mjs` — Optional `@solana/web3.js` adapter preserving server partial signatures on `VersionedTransaction` (v0) and legacy `Transaction`.
- `src/webhook.mjs` — Raw-body HMAC-SHA256 verification using `timingSafeEqual`.
- `src/calculator.mjs` — Exact Superteam Earn pool scaling, draft-term toggle, and integrator revenue model.
- `src/server.mjs` + `src/public/index.html` — Local payout batch builder & live ROI dashboard + `/webhooks/multihopper` listener.

## Required External Onboarding (Before Submission)

1. Request API keys & complete production onboarding: `https://business.multihopper.com/developers/#access`
2. Join builder community (only trust `@enigmafund` / `@Multihopper`): `https://t.me/multihopperbuilderportal`
3. Verify current devnet/mainnet docs: `https://dev-docs.multihopper.com/quickstart`
4. Confirm in Telegram whether the `$5,000` floor is guaranteed or conditional on `$2M` aggregate qualifying volume (the listing has conflicting intro vs. draft-terms text).

## Superteam Earn Submission Checklist

- [ ] Live product URL + short demo video
- [ ] User problem & MultiHopper integration write-up
- [ ] Repository or review access + technical documentation
- [ ] Registered integration identifier + verifiable mainnet transaction evidence
- [ ] Qualifying-volume summary (`MH percentage fees / 0.0025`)
- [ ] Genuine customer / use-case evidence (share sensitive details privately with review team)
- [ ] Traction metrics, growth stats, and contact details
- [ ] Submitted directly on Superteam Earn before `2027-01-11 21:59 UTC`

## 11-Day Execution Plan (Dec 31 -> Jan 11)

- **Day 1 (Dec 31–Jan 1):** Request `mh_test_` + `mh_live_` onboarding keys; confirm `$5k` floor rule in Telegram; lock 2–5 warm B2B/DAO/team payout partners.
- **Days 2–3 (Jan 2–3):** Run end-to-end devnet Multi-Send + custom route tests; wire wallet adapter + CSV batch import + receipt/TRM export.
- **Day 4 (Jan 4):** Deploy live web app + webhook endpoint on HTTPS; run first smoke test on mainnet with small real payout.
- **Days 5–10 (Jan 5–10):** Execute real partner treasury/payroll/bounty disbursements to clear `$100k+` principal; collect customer evidence & record 90-second demo video.
- **Day 11 (Jan 11 before 21:59 UTC):** Submit on Superteam Earn with verifiable tx signatures and fee-adjusted volume table.
