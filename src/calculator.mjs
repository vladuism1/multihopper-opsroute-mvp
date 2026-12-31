import { pathToFileURL } from 'node:url';

export const CUSTOMER_FEE_RATE = 0.005; // 0.5% full-rate customer fee
export const INTEGRATOR_REV_SHARE = 0.0025; // 0.25% to integrator
export const MULTIHOPPER_SHARE = 0.0025; // 0.25% to MultiHopper (funds pool)
export const MIN_QUALIFYING_VOLUME = 100_000;
export const POOL_STEP_VOLUME = 400_000;
export const POOL_STEP_USD = 1_000;
export const DRAFT_MIN_AGGREGATE_VOLUME = 2_000_000; // $5,000 initial conditional pool
export const MAX_POOL_VOLUME = 20_000_000;
export const MAX_POOL_USD = 50_000;
export const GUARANTEED_FLOOR_USD = 5_000;

/**
 * Computes the cumulative funded prize pool under the Superteam Earn formula:
 * - Every $400,000 aggregate qualifying volume unlocks $1,000 (capped at $50,000 at $20M).
 * - Draft terms note: initial $5,000 is conditional on $2M aggregate qualifying volume.
 * - Marketing intro/sidebar states: $5,000 guaranteed floor.
 */
export function calculatePool(aggregateVolumeUsd, { strictDraftTerms = false } = {}) {
  const vol = Math.max(0, Number(aggregateVolumeUsd) || 0);
  const stepPool = Math.min(MAX_POOL_USD, Math.floor(vol / POOL_STEP_VOLUME) * POOL_STEP_USD);

  if (strictDraftTerms) {
    return vol < DRAFT_MIN_AGGREGATE_VOLUME ? 0 : stepPool;
  }
  return Math.max(GUARANTEED_FLOOR_USD, stepPool);
}

/**
 * Computes integrator economics and proportional prize share.
 * Formula: prize = totalFundedPool * (yourVolume / top3CombinedVolume)
 */
export function calculateEconomics({
  myVolumeUsd,
  top3CombinedVolumeUsd,
  aggregateVolumeUsd,
  inTop3 = true,
  strictDraftTerms = false,
  buildCostUsd = 0,
}) {
  const myVol = Math.max(0, Number(myVolumeUsd) || 0);
  const top3Vol = Math.max(myVol, Number(top3CombinedVolumeUsd) || myVol);
  const aggVol = Math.max(top3Vol, Number(aggregateVolumeUsd) || top3Vol);

  const qualifies = myVol >= MIN_QUALIFYING_VOLUME;
  const customerFeesUsd = myVol * CUSTOMER_FEE_RATE;
  const integratorRevenueUsd = myVol * INTEGRATOR_REV_SHARE;
  const fundedPoolUsd = calculatePool(aggVol, { strictDraftTerms });

  const volumeSharePct = top3Vol > 0 ? myVol / top3Vol : 0;
  const estimatedPrizeUsd = qualifies && inTop3 ? fundedPoolUsd * volumeSharePct : 0;
  const totalGrossUsd = integratorRevenueUsd + estimatedPrizeUsd;
  const netUsd = totalGrossUsd - buildCostUsd;

  return {
    myVolumeUsd: myVol,
    top3CombinedVolumeUsd: top3Vol,
    aggregateVolumeUsd: aggVol,
    qualifies,
    customerFeesUsd,
    integratorRevenueUsd,
    fundedPoolUsd,
    volumeSharePct,
    estimatedPrizeUsd,
    totalGrossUsd,
    netUsd,
    effectiveYieldBps: myVol > 0 ? (totalGrossUsd / myVol) * 10_000 : 0,
  };
}

/**
 * Inverse helper matching the listing rule:
 * Qualifying volume = collected MultiHopper percentage fees / 0.0025
 */
export function qualifyingVolumeFromFees(collectedMultiHopperFeesUsd) {
  return Math.max(0, Number(collectedMultiHopperFeesUsd) || 0) / MULTIHOPPER_SHARE;
}

function fmtUsd(n) {
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export function buildTierTable() {
  const checkpoints = [
    100_000,
    500_000,
    1_000_000,
    2_000_000,
    4_000_000,
    8_000_000,
    11_000_000,
    20_000_000,
  ];
  return checkpoints.map((agg) => ({
    aggregateVolumeUsd: agg,
    retainedFeesUsd: agg * MULTIHOPPER_SHARE,
    poolStrictDraftUsd: calculatePool(agg, { strictDraftTerms: true }),
    poolWithFloorUsd: calculatePool(agg, { strictDraftTerms: false }),
  }));
}

function runCli() {
  console.log('=== MultiHopper Build & Route Challenge — Pool Scaling Table ===');
  console.log('Aggregate Vol   | MH Fees (0.25%) | Pool (Floor) | Pool (Draft Terms >= $2M)');
  console.log('----------------|-----------------|--------------|--------------------------');
  for (const row of buildTierTable()) {
    console.log(
      `${fmtUsd(row.aggregateVolumeUsd).padEnd(15)} | ${fmtUsd(row.retainedFeesUsd).padEnd(15)} | ${fmtUsd(row.poolWithFloorUsd).padEnd(12)} | ${fmtUsd(row.poolStrictDraftUsd)}`
    );
  }

  console.log('\n=== Sample Integrator Scenarios (assuming 40% share of Top 3) ===');
  const scenarios = [
    { label: 'Floor Hit ($100k, $2M agg)', myVolumeUsd: 100_000, top3CombinedVolumeUsd: 1_000_000, aggregateVolumeUsd: 2_000_000 },
    { label: 'Small B2B ($250k, $2M agg)', myVolumeUsd: 250_000, top3CombinedVolumeUsd: 1_000_000, aggregateVolumeUsd: 2_000_000 },
    { label: 'Mid Traction ($1M, $4M agg)', myVolumeUsd: 1_000_000, top3CombinedVolumeUsd: 2_500_000, aggregateVolumeUsd: 4_000_000 },
    { label: 'Strong Launch ($2M, $8M agg)', myVolumeUsd: 2_000_000, top3CombinedVolumeUsd: 5_000_000, aggregateVolumeUsd: 8_000_000 },
    { label: 'Max Pool ($8M, $20M agg)', myVolumeUsd: 8_000_000, top3CombinedVolumeUsd: 20_000_000, aggregateVolumeUsd: 20_000_000 },
  ];

  for (const s of scenarios) {
    const r = calculateEconomics(s);
    console.log(
      `${s.label.padEnd(30)} -> Rev: ${fmtUsd(r.integratorRevenueUsd).padEnd(8)} | Prize: ${fmtUsd(r.estimatedPrizeUsd).padEnd(8)} | Total: ${fmtUsd(r.totalGrossUsd).padEnd(9)} (${r.effectiveYieldBps.toFixed(1)} bps)`
    );
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  runCli();
}
