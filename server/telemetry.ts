const WINDOW_SECONDS = 5

/** Fixed-size message buckets keep the rolling rate O(1) and allocation-free. */
export class ServerTelemetry {
  readonly bootTime = new Date().toISOString()
  private readonly startedAt = Date.now()
  private readonly messageBuckets = new Int32Array(WINDOW_SECONDS)
  private readonly bucketSeconds = new Int32Array(WINDOW_SECONDS).fill(-1)
  private lastLogAt = Date.now()
  private connectionCount = 0
  private matchesCount = 0

  connectionOpened() { this.connectionCount += 1 }
  messageReceived() {
    const second = Math.floor(Date.now() / 1000)
    const bucket = second % WINDOW_SECONDS
    if (this.bucketSeconds[bucket] !== second) {
      this.bucketSeconds[bucket] = second
      this.messageBuckets[bucket] = 0
    }
    this.messageBuckets[bucket] += 1
  }
  matchCompleted() { this.matchesCount += 1 }

  get matchesCompleted() { return this.matchesCount }
  get totalConnections() { return this.connectionCount }

  messagesPerSecond(now = Date.now()): number {
    const currentSecond = Math.floor(now / 1000)
    let count = 0
    for (let offset = 0; offset < WINDOW_SECONDS; offset += 1) {
      const second = currentSecond - offset
      const bucket = second % WINDOW_SECONDS
      if (this.bucketSeconds[bucket] === second) count += this.messageBuckets[bucket] ?? 0
    }
    return Math.round((count / WINDOW_SECONDS) * 100) / 100
  }

  snapshot(activePlayers: number, activeRooms: number) {
    return {
      bootTime: this.bootTime,
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
      totalConnections: this.connectionCount,
      activePlayers,
      activeRooms,
      matchesCompleted: this.matchesCount,
      messagesPerSecond: this.messagesPerSecond(),
      memoryUsageMB: Math.round((process.memoryUsage().rss / 1024 / 1024) * 10) / 10,
    }
  }

  logIfActive(activePlayers: number, activeRooms: number) {
    const now = Date.now()
    if (now - this.lastLogAt < 60_000) return
    this.lastLogAt = now
    if (activePlayers === 0) return
    const stats = this.snapshot(activePlayers, activeRooms)
    console.log(`[METRIC] active_players=${stats.activePlayers} active_rooms=${stats.activeRooms} msg_per_sec=${stats.messagesPerSecond} rss_mb=${stats.memoryUsageMB}`)
  }
}
