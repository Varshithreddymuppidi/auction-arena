import { useEffect, useReducer, useRef } from 'react'
import { initialState, pickSeededAITeamId, reducer } from '../domain/auction'

export function useAuction() {
  const [state, dispatch] = useReducer(reducer, undefined, initialState)
  const latestState = useRef(state)
  latestState.current = state
  useEffect(() => {
    if (state.phase !== 'live') return
    const timer = window.setInterval(() => dispatch({type:'TICK'}), 1000)
    return () => window.clearInterval(timer)
  }, [state.phase, state.lotIndex])
  useEffect(() => {
    if (state.phase !== 'result') return
    const timer = window.setTimeout(() => dispatch({ type:'NEXT_LOT' }), 2600)
    return () => window.clearTimeout(timer)
  }, [state.phase, state.hammer])
  useEffect(() => {
    if (state.phase !== 'live') return
    const id = window.setInterval(() => {
      const teamId = pickSeededAITeamId(latestState.current)
      if (teamId) dispatch({ type:'AI_TURN', teamId })
    }, 800)
    return () => window.clearInterval(id)
  }, [state.phase, state.lotIndex])
  return { state, dispatch }
}
