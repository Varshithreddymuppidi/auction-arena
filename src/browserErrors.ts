import { init, globalHandlersIntegration } from '@sentry/react'
import { errorOptions } from './domain/errorPrivacy.ts'

export { captureException } from '@sentry/react'

export function initialize(dsn: string) {
  init({
    dsn, ...errorOptions,
    defaultIntegrations: false,
    integrations: [globalHandlersIntegration()],
  })
}
