import { useCallback, useEffect, useRef, useState } from 'react'
import type { ClientMessage, RoomState, ServerMessage } from '../domain/types.ts'
import { connectionEvents, hasConsent, trackEvent } from '../analytics.ts'

const CLIENT_ID_KEY = 'auction_arena_client_id'
const PLAYER_NAME_KEY = 'auction_arena_player_name'
const ACTIVE_SESSION_KEY = 'auction_arena_active_room'
const CREDENTIAL_KEY_PREFIX = 'auction_arena_room_credential:'

function newClientId(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `mgr-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function credentialKey(roomCode: string, participantId: string): string {
  return `${CREDENTIAL_KEY_PREFIX}${roomCode.toUpperCase()}:${participantId}`
}

function readCredential(roomCode: string, participantId: string): string | undefined {
  try {
    return window.localStorage.getItem(credentialKey(roomCode, participantId)) ?? undefined
  } catch {
    return undefined
  }
}

function saveCredential(roomCode: string, participantId: string, credential: string) {
  try {
    window.localStorage.setItem(credentialKey(roomCode, participantId), credential)
  } catch {
    // The current socket remains usable for this session if storage is unavailable.
  }
}

function clearCredential(roomCode: string, participantId: string) {
  try {
    window.localStorage.removeItem(credentialKey(roomCode, participantId))
  } catch {
    // Ignore storage failures.
  }
}

function getOrCreateClientId(): string {
  try {
    const existing = window.localStorage.getItem(CLIENT_ID_KEY)
    if (existing) return existing
    const generated = newClientId()
    window.localStorage.setItem(CLIENT_ID_KEY, generated)
    return generated
  } catch {
    return `mgr-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
  }
}

function getSavedPlayerName(): string {
  try {
    return window.localStorage.getItem(PLAYER_NAME_KEY) ?? ''
  } catch {
    return ''
  }
}

function readUrlRoomCode(): string {
  try {
    const params = new URLSearchParams(window.location.search)
    return (params.get('room') ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
  } catch {
    return ''
  }
}

function setUrlRoomCode(code: string | null) {
  try {
    const url = new URL(window.location.href)
    if (code) url.searchParams.set('room', code)
    else url.searchParams.delete('room')
    window.history.replaceState(null, '', url.pathname + url.search)
  } catch {
    // Ignore history errors in non-browser environments
  }
}

function wsEndpoint(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${window.location.host}/ws`
}

export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting'

export function useMultiplayerRoom() {
  const [clientId, setClientId] = useState<string>(() => getOrCreateClientId())
  const [playerName, setPlayerNameState] = useState<string>(() => getSavedPlayerName())
  const [initialRoomCode] = useState<string>(() => readUrlRoomCode())
  const [roomState, setRoomState] = useState<RoomState | null>(null)
  const [status, setStatus] = useState<ConnectionStatus>('idle')
  const [error, setError] = useState<string | null>(null)

  const wsRef = useRef<WebSocket | null>(null)
  const playerNameRef = useRef(playerName)
  const pendingIntentRef = useRef<ClientMessage | null>(null)
  const activeRoomRef = useRef<{ roomCode: string; name: string } | null>(null)
  const reconnectTimerRef = useRef<number | null>(null)
  const pingTimerRef = useRef<number | null>(null)
  const manualLeaveRef = useRef(false)

  const setPlayerName = useCallback((name: string) => {
    playerNameRef.current = name
    setPlayerNameState(name)
    if (activeRoomRef.current) {
      activeRoomRef.current = { ...activeRoomRef.current, name }
    }
    try {
      window.localStorage.setItem(PLAYER_NAME_KEY, name)
    } catch {
      // Ignore storage failures
    }
  }, [])

  const clearTimers = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current)
      reconnectTimerRef.current = null
    }
    if (pingTimerRef.current !== null) {
      window.clearInterval(pingTimerRef.current)
      pingTimerRef.current = null
    }
  }, [])

  const connectAndSend = useCallback(
    (initialMessage: ClientMessage, isReconnect = false, restoring = false) => {
      clearTimers()
      if (wsRef.current) {
        manualLeaveRef.current = true
        wsRef.current.close()
        wsRef.current = null
      }
      manualLeaveRef.current = false
      pendingIntentRef.current = initialMessage
      setStatus(isReconnect ? 'reconnecting' : 'connecting')
      if (!isReconnect) setError(null)

      const metrics = connectionEvents(!restoring && !isReconnect && initialMessage.type === 'JOIN_ROOM',
        !isReconnect && initialMessage.type === 'CREATE_ROOM')
      let opened = false
      let retried = false
      const attempt = () => {
        const ws = new WebSocket(wsEndpoint())
        wsRef.current = ws

        ws.onopen = () => {
          if (wsRef.current !== ws) return
          opened = true
          setStatus('connected')
          const intent = pendingIntentRef.current
          if (intent) {
            ws.send(JSON.stringify({ ...intent, clockUpdates: true, auctionMetrics: hasConsent() }))
            pendingIntentRef.current = null
          }
          pingTimerRef.current = window.setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'PING' }))
            }
          }, 25000)
        }

        ws.onmessage = event => {
          if (wsRef.current !== ws) return
          try {
            const msg = JSON.parse(event.data as string) as ServerMessage
            if (msg.type === 'PRIVATE_CREDENTIAL') {
              if (msg.participantId === clientId) {
                saveCredential(msg.roomCode, msg.participantId, msg.credential)
                activeRoomRef.current = { roomCode: msg.roomCode, name: playerNameRef.current }
                metrics.accepted()
              }
            } else if (msg.type === 'AUCTION_METRIC') {
              trackEvent(msg.event, msg.participants)
            } else if (msg.type === 'CLOCK') {
              setError(null)
              setRoomState(previous => previous?.roomCode === msg.roomCode &&
                previous.phase === 'live' && previous.lotId === msg.lotId
                ? { ...previous, seconds: msg.seconds, serverTime: msg.serverTime }
                : previous)
            } else if (msg.type === 'ROOM_STATE') {
              metrics.accepted()
              setRoomState(msg.state)
              setError(null)
              const self = msg.state.participants.find(p => p.id === clientId)
              activeRoomRef.current = {
                roomCode: msg.state.roomCode,
                name: self?.name ?? playerNameRef.current,
              }
              setUrlRoomCode(msg.state.roomCode)
              try {
                window.sessionStorage.setItem(ACTIVE_SESSION_KEY, msg.state.roomCode)
              } catch {
                // Ignore storage failures
              }
            } else if (msg.type === 'ERROR') {
              metrics.rejected()
              setError(msg.message)
              if (msg.code === 'AUTHENTICATION_FAILED') {
                const failedRoomCode = activeRoomRef.current?.roomCode ??
                  (initialMessage.type === 'JOIN_ROOM' ? initialMessage.roomCode : '')
                if (failedRoomCode) clearCredential(failedRoomCode, clientId)
                activeRoomRef.current = null
                setRoomState(null)
                setStatus('idle')
                manualLeaveRef.current = true
                clearTimers()
                ws.close()
                if (wsRef.current === ws) wsRef.current = null
                try {
                  window.sessionStorage.removeItem(ACTIVE_SESSION_KEY)
                } catch {
                  // Ignore storage failures
                }
                return
              }
              if (msg.code === 'ROOM_NOT_FOUND') {
                const missingRoomCode = activeRoomRef.current?.roomCode ??
                  (initialMessage.type === 'JOIN_ROOM' ? initialMessage.roomCode : '')
                if (missingRoomCode) clearCredential(missingRoomCode, clientId)
                activeRoomRef.current = null
                setRoomState(null)
                setStatus('idle')
                try {
                  window.sessionStorage.removeItem(ACTIVE_SESSION_KEY)
                } catch {
                  // Ignore storage failures
                }
              }
            }
          } catch {
            // Ignore malformed server packets
          }
        }

        ws.onerror = () => {
          // Handled cleanly in onclose with retry
        }

        ws.onclose = () => {
          if (wsRef.current !== ws) return
          clearTimers()
          if (wsRef.current === ws) wsRef.current = null
          if (manualLeaveRef.current) return
          if (!opened && !retried && !isReconnect) {
            retried = true
            reconnectTimerRef.current = window.setTimeout(attempt, 450)
            return
          }
          const active = activeRoomRef.current
          metrics.closed(opened && !!active)
          if (active) {
            setStatus('reconnecting')
            reconnectTimerRef.current = window.setTimeout(() => {
              connectAndSend(
                {
                  type: 'JOIN_ROOM',
                  roomCode: active.roomCode,
                  clientId,
                  name: active.name,
                  credential: readCredential(active.roomCode, clientId),
                },
                true,
              )
            }, 1500)
          } else {
            if (!opened) {
              setError('Unable to reach the multiplayer server. Please try again.')
            }
            setStatus('idle')
          }
        }
      }
      attempt()
    },
    [clearTimers, clientId],
  )

  // Mount-only: resume a previous session in this tab. Deliberately not tied
  // to connectAndSend identity — re-running this effect used to close the
  // socket of a just-started create/join on fresh devices (first-time name
  // save changed state -> new connectAndSend -> cleanup closed the socket).
  useEffect(() => {
    const savedName = getSavedPlayerName().trim()
    let sessionRoom = ''
    try {
      sessionRoom = window.sessionStorage.getItem(ACTIVE_SESSION_KEY) ?? ''
    } catch {
      sessionRoom = ''
    }
    const targetRoom = initialRoomCode || sessionRoom
    if (targetRoom && sessionRoom === targetRoom && savedName) {
      connectAndSend({
        type: 'JOIN_ROOM',
        roomCode: targetRoom,
        clientId,
        name: savedName,
        credential: readCredential(targetRoom, clientId),
      }, false, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    return () => {
      manualLeaveRef.current = true
      clearTimers()
      wsRef.current?.close()
    }
  }, [clearTimers])

  const createRoom = useCallback(
    (name: string) => {
      const cleanName = name.trim() || 'Host'
      setPlayerName(cleanName)
      activeRoomRef.current = null
      connectAndSend({ type: 'CREATE_ROOM', clientId, name: cleanName })
    },
    [clientId, connectAndSend, setPlayerName],
  )

  const joinRoom = useCallback(
    (roomCode: string, name: string) => {
      const cleanCode = roomCode.trim().toUpperCase()
      const cleanName = name.trim() || 'Manager'
      if (!cleanCode) {
        trackEvent('room_join_failed')
        setError('Enter a room code to join.')
        return
      }
      setPlayerName(cleanName)
      activeRoomRef.current = null
      connectAndSend({
        type: 'JOIN_ROOM',
        roomCode: cleanCode,
        clientId,
        name: cleanName,
        credential: readCredential(cleanCode, clientId),
      })
    },
    [clientId, connectAndSend, setPlayerName],
  )

  const leaveRoom = useCallback(() => {
    if (activeRoomRef.current) trackEvent('room_left')
    manualLeaveRef.current = true
    clearTimers()
    const socket = wsRef.current
    const activeRoom = activeRoomRef.current
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'LEAVE_ROOM' }))
    }
    if (activeRoom) clearCredential(activeRoom.roomCode, clientId)
    activeRoomRef.current = null
    socket?.close()
    wsRef.current = null
    setRoomState(null)
    setStatus('idle')
    setError(null)
    setUrlRoomCode(null)
    try {
      window.sessionStorage.removeItem(ACTIVE_SESSION_KEY)
    } catch {
      // Ignore storage failures
    }
    const nextClientId = newClientId()
    try {
      window.localStorage.setItem(CLIENT_ID_KEY, nextClientId)
    } catch {
      // The replacement ID still works for this page session.
    }
    setClientId(nextClientId)
  }, [clientId, clearTimers])

  const send = useCallback(
    (message: ClientMessage) => {
      const ws = wsRef.current
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        setError('Reconnecting to room… please wait a moment.')
        // Socket died without a reconnect being scheduled (e.g. mobile
        // browser dropped it): rejoin the active room instead of silently
        // swallowing the tap/click.
        const active = activeRoomRef.current
        if (active && (!ws || ws.readyState !== WebSocket.CONNECTING)) {
          connectAndSend(
            {
              type: 'JOIN_ROOM',
              roomCode: active.roomCode,
              clientId,
              name: active.name,
              credential: readCredential(active.roomCode, clientId),
            },
            true,
          )
        }
        return
      }
      ws.send(JSON.stringify(message))
    },
    [clientId, connectAndSend],
  )

  const clearError = useCallback(() => setError(null), [])

  return {
    clientId,
    playerName,
    setPlayerName,
    initialRoomCode,
    roomState,
    status,
    error,
    clearError,
    createRoom,
    joinRoom,
    leaveRoom,
    send,
  }
}
