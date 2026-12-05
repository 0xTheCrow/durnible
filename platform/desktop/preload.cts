import { contextBridge, ipcRenderer } from 'electron';
import type { IpcRendererEvent } from 'electron';

const MEDIA_AUTH_IPC_CHANNEL = 'durnible:media-auth:set';
const DEVTOOLS_ENABLED_IPC_CHANNEL = 'durnible:devtools-enabled:set';
const SCREENSHARE_SOURCE_REQUEST_CHANNEL = 'durnible:screenshare:source-request';
const SCREENSHARE_SOURCE_RESPONSE_CHANNEL = 'durnible:screenshare:source-response';
const APP_UPDATE_STATUS_CHANNEL = 'durnible:app-update:status';
const APP_UPDATE_CURRENT_STATUS_CHANNEL = 'durnible:app-update:current-status';
const APP_UPDATE_CHECK_CHANNEL = 'durnible:app-update:check';
const APP_UPDATE_INSTALL_CHANNEL = 'durnible:app-update:install';
const APP_UPDATE_CANCEL_DOWNLOAD_CHANNEL = 'durnible:app-update:cancel-download';
const CALL_POP_OUT_DRAG_START_CHANNEL = 'durnible:call-pop-out:drag-start';
const CALL_POP_OUT_DRAG_MOVE_CHANNEL = 'durnible:call-pop-out:drag-move';
const CALL_POP_OUT_DRAG_END_CHANNEL = 'durnible:call-pop-out:drag-end';
const VIDEO_TRANSCODE_START_CHANNEL = 'durnible:video-transcode:start';
const VIDEO_TRANSCODE_CANCEL_CHANNEL = 'durnible:video-transcode:cancel';
const DOWNLOAD_STATUS_CHANNEL = 'durnible:download:status';
const DOWNLOAD_SHOW_IN_FOLDER_CHANNEL = 'durnible:download:show-in-folder';
const WAYLAND_RENDERER_ARGUMENT = '--durnible-wayland';

type MediaAuthConfig = {
  homeserverBaseUrl: string | null;
  accessToken: string | null;
};

type ScreenshareSource = {
  id: string;
  name: string;
  thumbnailDataUrl: string;
  isScreen: boolean;
};

type ScreenshareSourceRequest = {
  requestId: string;
  sources: ScreenshareSource[];
};

type ScreenshareSourceChoice = {
  sourceId: string;
  shareSystemAudio: boolean;
};

type AppUpdateStatus =
  | { availability: 'unsupported' }
  | { availability: 'unknown' }
  | { availability: 'checking' }
  | { availability: 'up-to-date' }
  | { availability: 'available'; version: string }
  | { availability: 'downloading'; version: string; percent: number }
  | { availability: 'installing'; version: string }
  | { availability: 'install-failed'; version: string; message: string }
  | { availability: 'manual-download'; version: string; releaseUrl: string; message?: string }
  | { availability: 'check-failed'; message: string };

type VideoTranscodeResult =
  | { status: 'success'; bytes: Uint8Array }
  | { status: 'ffmpeg-missing' }
  | { status: 'failed' }
  | { status: 'cancelled' };

type DownloadStatus =
  | { downloadId: string; filename: string; state: 'saving'; percent?: number }
  | { downloadId: string; filename: string; state: 'completed' }
  | { downloadId: string; filename: string; state: 'failed' };

contextBridge.exposeInMainWorld('durnibleDesktop', {
  isDesktop: true,
  platform: process.platform,
  isWayland: process.argv.includes(WAYLAND_RENDERER_ARGUMENT),
  setMediaAuth: (config: MediaAuthConfig): void => {
    ipcRenderer.send(MEDIA_AUTH_IPC_CHANNEL, config);
  },
  setDevToolsEnabled: (enabled: boolean): void => {
    ipcRenderer.send(DEVTOOLS_ENABLED_IPC_CHANNEL, enabled);
  },
  onScreenshareSourceRequest: (
    handler: (request: ScreenshareSourceRequest) => void
  ): (() => void) => {
    const listener = (_event: IpcRendererEvent, request: ScreenshareSourceRequest): void =>
      handler(request);
    ipcRenderer.on(SCREENSHARE_SOURCE_REQUEST_CHANNEL, listener);
    return () => ipcRenderer.removeListener(SCREENSHARE_SOURCE_REQUEST_CHANNEL, listener);
  },
  respondScreenshareSource: (requestId: string, choice: ScreenshareSourceChoice | null): void => {
    ipcRenderer.send(SCREENSHARE_SOURCE_RESPONSE_CHANNEL, { requestId, choice });
  },
  onAppUpdateStatus: (handler: (status: AppUpdateStatus) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, status: AppUpdateStatus): void => handler(status);
    ipcRenderer.on(APP_UPDATE_STATUS_CHANNEL, listener);
    return () => ipcRenderer.removeListener(APP_UPDATE_STATUS_CHANNEL, listener);
  },
  getAppUpdateStatus: (): Promise<AppUpdateStatus> =>
    ipcRenderer.invoke(APP_UPDATE_CURRENT_STATUS_CHANNEL),
  checkForAppUpdate: (): void => {
    ipcRenderer.send(APP_UPDATE_CHECK_CHANNEL);
  },
  installAppUpdate: (): void => {
    ipcRenderer.send(APP_UPDATE_INSTALL_CHANNEL);
  },
  cancelAppUpdateDownload: (): void => {
    ipcRenderer.send(APP_UPDATE_CANCEL_DOWNLOAD_CHANNEL);
  },
  startCallPopOutWindowDrag: (): void => {
    ipcRenderer.send(CALL_POP_OUT_DRAG_START_CHANNEL);
  },
  dragCallPopOutWindow: (): void => {
    ipcRenderer.send(CALL_POP_OUT_DRAG_MOVE_CHANNEL);
  },
  endCallPopOutWindowDrag: (): void => {
    ipcRenderer.send(CALL_POP_OUT_DRAG_END_CHANNEL);
  },
  transcodeVideo: (requestId: string, inputBytes: Uint8Array): Promise<VideoTranscodeResult> =>
    ipcRenderer.invoke(VIDEO_TRANSCODE_START_CHANNEL, requestId, inputBytes),
  cancelVideoTranscode: (requestId: string): void => {
    ipcRenderer.send(VIDEO_TRANSCODE_CANCEL_CHANNEL, requestId);
  },
  onDownloadStatus: (handler: (status: DownloadStatus) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, status: DownloadStatus): void => handler(status);
    ipcRenderer.on(DOWNLOAD_STATUS_CHANNEL, listener);
    return () => ipcRenderer.removeListener(DOWNLOAD_STATUS_CHANNEL, listener);
  },
  showDownloadInFolder: (downloadId: string): void => {
    ipcRenderer.send(DOWNLOAD_SHOW_IN_FOLDER_CHANNEL, downloadId);
  },
});
