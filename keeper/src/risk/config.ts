import type { Network, RiskConfig, StrategyConfig } from '../types.ts'

/**
 * Testnet exists to exercise the machinery, not to make money: its drawdown ladder and sizing match mainnet,
 * but its liquidity and pair-quality limits are loose enough that a pair can usually be found.
 */
export function strategyDefaults(network: Network): StrategyConfig {
  const mainnet: StrategyConfig = {
    lookbackDays: 30, // the dashboard's window
    minApy: 0.09, // the user's rule: less than 9% is not worth entering for
    exitApy: 0, // leaving and re-entering costs days of funding, so a pair is kept until it stops paying
    maxPairs: 5, // most of the benefit of spreading the risk; more pairs dilute the best funding
    cooldownHours: 24, // a coin that just broke a limit is likely still moving
    minHistoryDays: 21, // under three weeks of returns, correlation is mostly noise, and new listings are the likeliest to squeeze
    minCorrelation: 0.3, // below this the legs are two separate bets, not a hedge
    maxSpreadVol: 0.08, // a pair whose legs part by 8% on an ordinary day can hit the daily limit on noise alone
    rotationHorizonDays: 7, // funding gaps fade: assume the advantage lasts a week, not the 30 days it was measured over
    rotationCostMultiple: 1.5, // the gain is a forecast and the cost is certain, so ask for a margin
    resizeBand: 0.2, // below this, trading costs more than the drift matters
  }
  if (network === 'mainnet') return mainnet
  return {
    ...mainnet,
    minHistoryDays: 7, // testnet markets are listed and reset often
    minCorrelation: -1, // testnet prices barely track anything; vol-based sizing still limits the risk
    maxSpreadVol: 1, // testnet prints jump; vol-based sizing shrinks such pairs instead of refusing them
  }
}

export function riskDefaults(network: Network): RiskConfig {
  const mainnet: RiskConfig = {
    dailyDrawdown: 0.08, // the user's starting point, both legs together
    intradayDrawdown: 0.05, // 2.5 daily standard deviations at the largest size volStressSigmas allows: past noise, with 3 points left before the daily stop
    totalDrawdown: 0.2, // two and a half full daily stops; needs a 25% gain to recover, so a person should look
    deriskDrawdown: 0.1, // half way to the halt, bet half as much
    maxGrossLeverage: 1, // the backtest was liquidated at 2x
    volStressSigmas: 4, // crypto tails are fat: a 4-sigma day comes several times a year, not once a century
    exchangeLeverage: 3, // the lowest coin maximum on mainnet, so every coin accepts it; leaves 2/3 of equity free at 1x
    maxMarginRatio: 0.35, // 1x gross uses at most about 0.17; liquidation is at 1. A backstop if the drawdown stops are jumped
    minOiUsd: 5_000_000, // small open interest is where shorts squeezed in the backtest
    minDayVolumeUsd: 2_000_000, // the best funding is in mid-sized coins; the size cap below keeps us small in them
    maxShareOfOi: 0.01, // 1% of open interest can be closed without moving the market
    maxShareOfVolume: 0.0025, // $5,000 a leg at the volume floor: under 4 minutes of trading
    oiCollapse: 0.4, // swings of 20-30% are ordinary; 40% means others are leaving or being liquidated
    maxBookSpread: 0.001, // 0.1%: four fills at half of this cost 0.2% of a leg, about 8 days of funding at the 9% floor
    vaultReserve: 0, // set to about 0.2 in a vault, as Pear's own vault keeps 20% in stablecoins
  }
  if (network === 'mainnet') return mainnet
  return {
    ...mainnet,
    minOiUsd: 50_000, // only a handful of testnet coins pass even this
    minDayVolumeUsd: 2_000, // testnet volume is a few bots
    maxShareOfOi: 0.02, // at the $50k floor this still allows a $1,000 leg
    maxShareOfVolume: 0.1, // at the $2k floor this still allows a $200 leg
    oiCollapse: 0.7, // a single tester can be a third of open interest
    maxBookSpread: 0.02, // testnet books are often a percent wide
  }
}

/** Throws with every problem found, so a bad override is fixed in one go. */
export function validateRiskConfig(r: RiskConfig): void {
  const bad: string[] = []
  const within = (key: keyof RiskConfig, low: number, high: number) => {
    if (!(r[key] > low && r[key] <= high)) bad.push(`${key} must be above ${low} and at most ${high}, got ${r[key]}`)
  }
  for (const key of ['intradayDrawdown', 'dailyDrawdown', 'totalDrawdown', 'deriskDrawdown'] as const) within(key, 0, 0.5)
  within('maxGrossLeverage', 0, 3)
  within('volStressSigmas', 0, 20)
  within('exchangeLeverage', 0, 50)
  within('maxMarginRatio', 0, 0.9)
  within('minOiUsd', 0, 1e12)
  within('minDayVolumeUsd', 0, 1e12)
  within('maxShareOfOi', 0, 0.25)
  within('maxShareOfVolume', 0, 0.25)
  within('oiCollapse', 0, 0.95)
  within('maxBookSpread', 0, 0.1)
  if (!(r.vaultReserve >= 0 && r.vaultReserve <= 0.9)) bad.push(`vaultReserve must be from 0 to 0.9, got ${r.vaultReserve}`)
  // The fall from the day's high is never smaller than the fall from its open, so at or above the daily limit it could never act first.
  if (!(r.intradayDrawdown < r.dailyDrawdown)) bad.push('intradayDrawdown must be below dailyDrawdown')
  if (!(r.dailyDrawdown < r.totalDrawdown)) bad.push('dailyDrawdown must be below totalDrawdown')
  if (!(r.deriskDrawdown < r.totalDrawdown)) bad.push('deriskDrawdown must be below totalDrawdown')
  if (!Number.isInteger(r.exchangeLeverage)) bad.push('exchangeLeverage must be a whole number')
  if (!(r.maxGrossLeverage <= r.exchangeLeverage)) bad.push('maxGrossLeverage cannot exceed exchangeLeverage: the exchange would refuse the orders')
  if (bad.length) throw new Error(`Invalid risk settings: ${bad.join('; ')}`)
}

export function validateStrategyConfig(s: StrategyConfig): void {
  const bad: string[] = []
  const check = (ok: boolean, message: string) => { if (!ok) bad.push(message) }
  check(Number.isInteger(s.lookbackDays) && s.lookbackDays >= 7 && s.lookbackDays <= 90, 'lookbackDays must be a whole number from 7 to 90')
  check(s.minHistoryDays >= 4 && s.minHistoryDays <= s.lookbackDays, 'minHistoryDays must be from 4 to lookbackDays')
  check(s.minApy >= 0 && s.minApy <= 10, 'minApy is a fraction (0.09 = 9%) and must be from 0 to 10')
  check(s.exitApy >= -1 && s.exitApy <= s.minApy, 'exitApy must be from -1 to minApy')
  check(Number.isInteger(s.maxPairs) && s.maxPairs >= 1 && s.maxPairs <= 20, 'maxPairs must be a whole number from 1 to 20')
  check(s.cooldownHours >= 0 && s.cooldownHours <= 720, 'cooldownHours must be from 0 to 720')
  check(s.minCorrelation >= -1 && s.minCorrelation < 1, 'minCorrelation must be from -1 to below 1')
  check(s.maxSpreadVol > 0, 'maxSpreadVol must be above 0')
  check(s.rotationHorizonDays > 0 && s.rotationHorizonDays <= 90, 'rotationHorizonDays must be above 0 and at most 90')
  check(s.rotationCostMultiple >= 1, 'rotationCostMultiple must be at least 1')
  check(s.resizeBand > 0 && s.resizeBand < 1, 'resizeBand must be between 0 and 1')
  if (bad.length) throw new Error(`Invalid strategy settings: ${bad.join('; ')}`)
}
