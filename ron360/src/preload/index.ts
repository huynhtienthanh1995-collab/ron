import { contextBridge, ipcRenderer } from 'electron'
import type { AppState, CameraId, EventConfig, LookId, MotionId, RenderJob, Template } from '@shared/types'

const api = {
  state: (): Promise<AppState> => ipcRenderer.invoke('state'),
  onState: (fn: (s: AppState) => void): (() => void) => {
    const h = (_: unknown, s: AppState): void => fn(s)
    ipcRenderer.on('state', h)
    return () => ipcRenderer.off('state', h)
  },
  onPreview: (fn: (jpeg: Uint8Array<ArrayBuffer>) => void): (() => void) => {
    const h = (_: unknown, b: Uint8Array<ArrayBuffer>): void => fn(b)
    ipcRenderer.on('preview', h)
    return () => ipcRenderer.off('preview', h)
  },
  useCamera: (c: CameraId): Promise<void> => ipcRenderer.invoke('camera', c),
  record: (): Promise<void> => ipcRenderer.invoke('record'),
  cancel: (): Promise<void> => ipcRenderer.invoke('cancel'),
  saveEvent: (e: EventConfig): Promise<void> => ipcRenderer.invoke('event:save', e),
  newEvent: (): Promise<void> => ipcRenderer.invoke('event:new'),
  useEvent: (id: string): Promise<void> => ipcRenderer.invoke('event:use', id),
  pick: (kind: 'image' | 'music'): Promise<string | null> => ipcRenderer.invoke('pick', kind),
  importClip: (): Promise<void> => ipcRenderer.invoke('clip:import'),
  redo: (id: string, motion: string, look: LookId): Promise<void> => ipcRenderer.invoke('clip:redo', id, motion, look),
  newTemplate: (from: MotionId): Promise<string> => ipcRenderer.invoke('template:new', from),
  copyTemplate: (id: string): Promise<string> => ipcRenderer.invoke('template:copy', id),
  saveTemplate: (t: Template): Promise<void> => ipcRenderer.invoke('template:save', t),
  deleteTemplate: (id: string): Promise<void> => ipcRenderer.invoke('template:delete', id),
  /** Tách clip thành ảnh nhỏ để xem trước ngay khi chỉnh. */
  openPreview: (clipId: string): Promise<{ key: string; count: number; fps: number }> => ipcRenderer.invoke('preview:open', clipId),
  previewFrame: (key: string, i: number): Promise<Uint8Array<ArrayBuffer>> => ipcRenderer.invoke('preview:frame', key, i),
  overlay: (eventId: string): Promise<{ framePng?: Uint8Array; logo?: Uint8Array }> => ipcRenderer.invoke('preview:overlay', eventId),
  showFile: (id: string): Promise<void> => ipcRenderer.invoke('clip:show', id),
  pickFolder: (): Promise<void> => ipcRenderer.invoke('folder:pick'),
  fullscreen: (): Promise<void> => ipcRenderer.invoke('fullscreen'),
  render: {
    ready: (fn: (job: RenderJob) => void): void => {
      ipcRenderer.on('render', (_, j: RenderJob) => fn(j))
      ipcRenderer.send('render-ready')
    },
    frame: (id: string, i: number): Promise<Uint8Array<ArrayBuffer>> => ipcRenderer.invoke('render:frame', id, i),
    write: (id: string, n: number, data: Uint8Array): Promise<void> => ipcRenderer.invoke('render:write', id, n, data),
    end: (id: string, error?: string): Promise<void> => ipcRenderer.invoke('render:end', id, error)
  }
}
export type Api = typeof api
contextBridge.exposeInMainWorld('ron', api)
