export const RULES = {
  purse: 120,
  minSquad: 18,
  maxSquad: 25,
  maxOverseas: 8,
  maxOverseasXI: 4,
  minimumReservePerSlot: 0.3,
  minPrice: 0.3,
  openSeconds: 12,
  bidSeconds: 9,
  unsoldSeconds: 1.2,
  bidLadder: [
    { below: 1, increment: 0.05 },
    { below: 2, increment: 0.1 },
    { below: 5, increment: 0.25 },
    { below: 10, increment: 0.5 },
    { below: Number.POSITIVE_INFINITY, increment: 1 },
  ],
} as const

export const SCORE_CONFIG = {
  weights: { international: 30, domestic: 20, ipl: 25, form: 25 },
  noIplWeights: { international: 30, domestic: 20, ipl: 0, form: 50 },
  domesticOnlyWeights: { international: 0, domestic: 50, ipl: 25, form: 25 },
  domesticOnlyNoIplWeights: { international: 0, domestic: 50, ipl: 0, form: 50 },
  tierFactor: { capped: 1, uncapped: 0.55 },
  formWindowMonths: 12,
  formT20Matches: 10,
  shrinkageMatches: 10,
  fairValue: { floor: 0.3, exponent: 3.2, scale: 27, referencePurse: 120 },
} as const
