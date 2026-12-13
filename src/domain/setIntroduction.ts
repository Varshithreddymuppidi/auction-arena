export const SET_INTRO_NAME_MS = 2000
export const SET_INTRO_FADE_MS = 300
export const SET_INTRO_COUNTDOWN_MS = 3000
export const SET_INTRO_START_LABEL_MS = 700
export const SET_INTRO_DURATION_MS = SET_INTRO_NAME_MS + SET_INTRO_FADE_MS
  + SET_INTRO_COUNTDOWN_MS + SET_INTRO_START_LABEL_MS + SET_INTRO_FADE_MS

export type SetIntroduction = {
  code: string
  startedAt: number
  endsAt: number
  pausedAt?: number
  opening: boolean
}

export function introductionFrame(intro: SetIntroduction, now: number) {
  const elapsed = Math.max(0, (intro.pausedAt ?? now) - intro.startedAt)
  const countdownStart = SET_INTRO_NAME_MS + SET_INTRO_FADE_MS
  const startLabelAt = countdownStart + SET_INTRO_COUNTDOWN_MS
  if (elapsed < countdownStart) {
    return { kind: 'name' as const, opacity: Math.min(1, (countdownStart - elapsed) / SET_INTRO_FADE_MS) }
  }
  if (elapsed < startLabelAt) {
    return { kind: 'countdown' as const, count: 3 - Math.floor((elapsed - countdownStart) / 1000), opacity: 1 }
  }
  return { kind: 'start' as const, opacity: Math.max(0, Math.min(1, (SET_INTRO_DURATION_MS - elapsed) / SET_INTRO_FADE_MS)) }
}
