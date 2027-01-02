import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type RonBoothApi } from '@shared/ipc'

const inv = ipcRenderer.invoke.bind(ipcRenderer)

const on = <A extends unknown[]>(channel: string, cb: (...a: A) => void): (() => void) => {
  const h = (_e: unknown, ...a: unknown[]): void => cb(...(a as A))
  ipcRenderer.on(channel, h)
  return () => ipcRenderer.off(channel, h)
}

const api: RonBoothApi = {
  settings: {
    get: () => inv(IPC.settingsGet),
    set: (p) => inv(IPC.settingsSet, p),
    checkPin: (pin) => inv(IPC.settingsCheckPin, pin),
    onChanged: (cb) => on(IPC.settingsChanged, cb)
  },
  events: {
    list: () => inv(IPC.eventsList),
    save: (ev) => inv(IPC.eventsSave, ev),
    remove: (id) => inv(IPC.eventsRemove, id),
    current: () => inv(IPC.eventsCurrent),
    setCurrent: (id) => inv(IPC.eventsSetCurrent, id),
    resetPrintCount: (id) => inv(IPC.eventsResetPrint, id)
  },
  templates: {
    list: () => inv(IPC.templatesList),
    save: (t) => inv(IPC.templatesSave, t),
    remove: (id) => inv(IPC.templatesRemove, id),
    pickOverlay: () => inv(IPC.templatesPickOverlay),
    readOverlay: (p) => inv(IPC.templatesReadOverlay, p),
    pickBackgrounds: () => inv(IPC.templatesPickBackgrounds),
    pickWelcome: () => inv(IPC.templatesPickWelcome)
  },
  camera: {
    status: () => inv(IPC.cameraStatus),
    connect: () => inv(IPC.cameraConnect),
    disconnect: () => inv(IPC.cameraDisconnect),
    startLiveView: () => inv(IPC.cameraStartLive),
    stopLiveView: () => inv(IPC.cameraStopLive),
    capture: () => inv(IPC.cameraCapture),
    props: () => inv(IPC.cameraProps),
    setProp: (k, v) => inv(IPC.cameraSetProp, k, v),
    installSonyDriver: () => inv(IPC.cameraSonyDriver),
    onLiveViewFrame: (cb) => {
      const h = (_e: unknown, dataUrl: string): void => cb(dataUrl)
      ipcRenderer.on(IPC.cameraFrame, h)
      return () => ipcRenderer.off(IPC.cameraFrame, h)
    },
    onAutoDetect: (cb) => {
      const h = (_e: unknown, info: Parameters<typeof cb>[0]): void => cb(info)
      ipcRenderer.on(IPC.cameraAuto, h)
      return () => ipcRenderer.off(IPC.cameraAuto, h)
    }
  },
  session: {
    save: (i) => inv(IPC.sessionSave, i),
    addGif: (eventId, sessionId, gif) => inv(IPC.sessionAddGif, eventId, sessionId, gif),
    gif: (eventId, sessionId) => inv(IPC.sessionGif, eventId, sessionId),
    list: (id) => inv(IPC.sessionList, id),
    remove: (eventId, ids) => inv(IPC.sessionRemove, eventId, ids),
    openFolder: (id) => inv(IPC.sessionOpenFolder, id),
    image: (eventId, sessionId, width) => inv(IPC.sessionImage, eventId, sessionId, width),
    exportCsv: (name, csv) => inv(IPC.sessionExportCsv, name, csv)
  },
  printer: {
    list: () => inv(IPC.printerList),
    print: (i) => inv(IPC.printerPrint, i),
    test: (n, size, strip, inches, image, devmode, cupsOptions) => inv(IPC.printerTest, n, size, strip, inches, image, devmode, cupsOptions),
    driverSetup: (n, devmode) => inv(IPC.printerDriverSetup, n, devmode),
    preset: (n, setup, devmode) => inv(IPC.printerPreset, n, setup, devmode),
    usbDevices: () => inv(IPC.printerUsb),
    openDriverPage: (id) => inv(IPC.printerDriverPage, id),
    openSystemSettings: () => inv(IPC.printerSystemSettings),
    pageSizes: (n) => inv(IPC.printerPageSizes, n),
    model: (n) => inv(IPC.printerModel, n)
  },
  share: {
    info: () => inv(IPC.shareInfo),
    restart: () => inv(IPC.shareRestart),
    urlFor: (id) => inv(IPC.shareUrlFor, id),
    driveLink: (id, what) => inv(IPC.shareDriveLink, id, what),
    webLink: (id) => inv(IPC.shareWebLink, id),
    reserveWeb: () => inv(IPC.shareReserveWeb),
    webStatus: () => inv(IPC.shareWebStatus),
    albumLink: (id) => inv(IPC.shareAlbumLink, id),
    albumPassword: (id, password) => inv(IPC.shareAlbumPassword, id, password),
    albumRenew: (id) => inv(IPC.shareAlbumRenew, id),
    airdrop: (input) => inv(IPC.shareAirdrop, input)
  },
  upload: {
    start: (need) => inv(IPC.uploadStart, need),
    stop: () => inv(IPC.uploadStop),
    onPhoto: (cb) => {
      const h = (_e: unknown, dataUrl: string): void => cb(dataUrl)
      ipcRenderer.on(IPC.uploadPhoto, h)
      return () => ipcRenderer.off(IPC.uploadPhoto, h)
    },
    onChange: (cb) => on(IPC.uploadChange, cb)
  },
  phoneAlbum: {
    status: () => inv(IPC.phoneStatus),
    login: (name, password) => inv(IPC.phoneLogin, name, password),
    logout: () => inv(IPC.phoneLogout),
    events: () => inv(IPC.phoneEvents),
    choose: (event) => inv(IPC.phoneChoose, event),
    shots: (event, want) => inv(IPC.phoneShots, event, want),
    image: (id, size) => inv(IPC.phoneImage, id, size)
  },
  ai: {
    status: () => inv(IPC.aiStatus),
    draw: (photo, wish) => inv(IPC.aiDraw, photo, wish),
    ask: () => inv(IPC.aiAsk),
    cancel: () => inv(IPC.aiCancel),
    onWish: (cb) => on(IPC.aiWish, cb)
  },
  album: {
    status: () => inv(IPC.albumStatus),
    pickFolder: () => inv(IPC.albumPickFolder),
    syncNow: () => inv(IPC.albumSyncNow)
  },
  license: {
    status: () => inv(IPC.licenseStatus),
    startTrial: (n, p) => inv(IPC.licenseStartTrial, n, p),
    activate: (k) => inv(IPC.licenseActivate, k),
    canIssue: () => inv(IPC.licenseCanIssue),
    issue: (i) => inv(IPC.licenseIssue, i),
    requestCode: (e) => inv(IPC.licenseRequestCode, e),
    verifyCode: (i) => inv(IPC.licenseVerifyCode, i),
    refresh: () => inv(IPC.licenseRefresh),
    logout: () => inv(IPC.licenseLogout)
  },
  update: {
    status: () => inv(IPC.updateStatus),
    check: () => inv(IPC.updateCheck),
    install: () => inv(IPC.updateInstall)
  },
  remote: {
    info: () => inv(IPC.remoteInfo),
    setEnabled: (v, pin) => inv(IPC.remoteSetEnabled, v, pin),
    setAllow: (what, v, pin) => inv(IPC.remoteSetAllow, what, v, pin),
    onWatching: (cb) => on(IPC.remoteWatching, cb),
    onDraw: (cb) => on(IPC.remoteDraw, cb),
    drawDone: (id, result) => inv(IPC.remoteDrawDone, id, result),
    onHome: (cb) => on(IPC.remoteHome, cb)
  },
  manager: {
    show: (r) => inv(IPC.managerShow, r),
    move: (r) => inv(IPC.managerMove, r),
    hide: () => inv(IPC.managerHide)
  },
  app: {
    version: () => inv(IPC.appVersion),
    platform: () => inv(IPC.appPlatform),
    setKiosk: (v) => inv(IPC.appSetKiosk, v),
    onKioskOff: (cb) => on(IPC.appKioskOff, cb),
    quit: () => inv(IPC.appQuit)
  }
}

contextBridge.exposeInMainWorld('ronbooth', api)
