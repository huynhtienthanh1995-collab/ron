import type { RonBoothApi } from '../shared/ipc'

declare global {
  interface Window {
    ronbooth: RonBoothApi
  }
}

export {}
