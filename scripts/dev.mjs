import { spawn } from 'node:child_process'

const children = []

function launch(command, args, label, options = {}) {
  const child = spawn(command, args, {
    stdio: 'inherit',
    env: process.env,
    ...options
  })

  children.push(child)

  child.on('error', error => {
    console.error(`[${label}] failed:`, error.message)
    shutdown(1)
  })

  child.on('exit', code => {
    if (code !== null && code !== 0) {
      console.error(`[${label}] exited with code ${code}`)
      shutdown(code)
    }
  })

  return child
}

function shutdown(exitCode = 0) {
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM')
  }
  process.exit(exitCode)
}

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))

launch('node', ['--experimental-strip-types', 'server/index.ts'], 'ws-server')

if (process.platform === 'win32') {
  launch('cmd.exe', ['/d', '/s', '/c', 'npx.cmd vite --host 0.0.0.0'], 'vite')
} else {
  launch('npx', ['vite', '--host', '0.0.0.0'], 'vite')
}
