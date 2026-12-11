import { useMultiplayerRoom } from './hooks/useMultiplayerRoom.ts'
import { EntryScreen } from './components/EntryScreen.tsx'
import { LobbyScreen } from './components/LobbyScreen.tsx'
import { AuctionRoom } from './components/AuctionRoom.tsx'

function App() {
  const {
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
  } = useMultiplayerRoom()

  if (!roomState) {
    return (
      <EntryScreen
        initialRoomCode={initialRoomCode}
        savedName={playerName}
        status={status}
        error={error}
        onClearError={clearError}
        onCreateRoom={createRoom}
        onJoinRoom={joinRoom}
      />
    )
  }

  return (
    <>
      {status === 'reconnecting' && (
        <div className="reconnect-banner" role="status">
          Reconnecting to room {roomState.roomCode}…
        </div>
      )}
      {error && (
        <div className="toast-banner error-toast" role="alert">
          <span>{error}</span>
          <button type="button" onClick={clearError}>
            Dismiss
          </button>
        </div>
      )}
      {roomState.phase === 'lobby' ? (
        <LobbyScreen
          state={roomState}
          clientId={clientId}
          send={send}
          onLeave={leaveRoom}
          onSavePlayerName={setPlayerName}
        />
      ) : (
        <AuctionRoom state={roomState} clientId={clientId} send={send} onLeave={leaveRoom} />
      )}
    </>
  )
}

export default App
