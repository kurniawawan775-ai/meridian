// Conviction scoring evaluates deploy-time signal quality for position sizing.
// It is intentionally distinct from scoreCandidate() in screening.js which ranks
// candidates for selection. A pool may rank high (good for the portfolio) but have
// moderate conviction (deserves average sizing).

import { getPoolMemory } from "./pool-memory.js";

/**
 * Compute a conviction score (0.0 to 1.0) for a candidate pool.
 * Higher scores indicate stronger signals across multiple dimensions.
 *
 * Scoring factors:
 *  - fee_active_tvl_ratio:  0 to 0.20 points
 *  - organic_score:         0 to 0.15 points
 *  - smart_wallets/KOL:     0 or 0.15
 *  - holders:               0 to 0.10 points
 *  - volume/TVL ratio:      0 to 0.10 points
 *  - pool_memory win_rate:  0 to 0.15 points
 *  - not PVP:               0 or 0.10
 *  - Penalties: is_wash = -0.3, is_rugpull = -0.3
 */
export function computeConvictionScore(candidateData) {
  let score = 0;

  // 1. fee_active_tvl_ratio: scale linearly from 0.05 to 0.2, max 0.2 points
  const feeRatio = Number(candidateData.fee_active_tvl_ratio || 0);
  if (feeRatio >= 0.2) {
    score += 0.2;
  } else if (feeRatio > 0.05) {
    score += 0.2 * ((feeRatio - 0.05) / (0.2 - 0.05));
  }

  // 2. organic_score: scale linearly from 60 to 80, max 0.15 points
  const organic = Number(candidateData.organic_score || 0);
  if (organic >= 80) {
    score += 0.15;
  } else if (organic > 60) {
    score += 0.15 * ((organic - 60) / (80 - 60));
  }

  // 3. smart_wallets_present or kol_in_clusters: 0.15 if true
  if (candidateData.smart_wallets_present || candidateData.kol_in_clusters) {
    score += 0.15;
  }

  // 4. holders: scale linearly from 500 to 2000, max 0.1 points
  const holders = Number(candidateData.holders || 0);
  if (holders >= 2000) {
    score += 0.1;
  } else if (holders > 500) {
    score += 0.1 * ((holders - 500) / (2000 - 500));
  }

  // 5. volume/TVL ratio: scale linearly from 0 to 0.5, max 0.1 points
  const volumeWindow = Number(candidateData.volume_window || 0);
  const tvl = Number(candidateData.tvl || candidateData.active_tvl || 0);
  if (tvl > 0) {
    const volTvlRatio = volumeWindow / tvl;
    if (volTvlRatio >= 0.5) {
      score += 0.1;
    } else if (volTvlRatio > 0) {
      score += 0.1 * (volTvlRatio / 0.5);
    }
  }

  // 6. pool_memory adjusted_win_rate: scale from 0.3 to 0.7, max 0.15 points
  let winRate = null;
  try {
    const memory = getPoolMemory({ pool_address: candidateData.pool });
    if (memory && memory.known && memory.adjusted_win_rate != null) {
      winRate = Number(memory.adjusted_win_rate);
    }
  } catch { /* no memory available */ }
  if (winRate != null && Number.isFinite(winRate)) {
    if (winRate >= 0.6) {
      score += 0.15;
    } else if (winRate > 0.3) {
      score += 0.15 * ((winRate - 0.3) / (0.7 - 0.3));
    }
  }

  // 7. not PVP: 0.1 if is_pvp is falsy
  if (!candidateData.is_pvp) {
    score += 0.1;
  }

  // 8. Penalties
  if (candidateData.is_wash) {
    score -= 0.3;
  }
  if (candidateData.is_rugpull) {
    score -= 0.3;
  }

  // Clamp to [0.0, 1.0]
  return Math.max(0, Math.min(1, score));
}

/**
 * Map a conviction score (0-1) to a position size multiplier.
 * Formula: minMult + score * (maxMult - minMult)
 *
 * Defaults: minMult=0.5, maxMult=1.5
 * So conviction 0 = 0.5x, conviction 0.5 = 1.0x, conviction 1.0 = 1.5x
 */
export function computeConvictionMultiplier(score, config = {}) {
  const minMult = config.minMultiplier ?? 0.5;
  const maxMult = config.maxMultiplier ?? 1.5;
  return minMult + score * (maxMult - minMult);
}
