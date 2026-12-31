import { BrowserWindow, Menu, clipboard, type Display, type Rectangle } from 'electron'
import { join } from 'node:path';
import { is } from '@electron-toolkit/utils';
import { loadRendererRoute, rendererUrl } from './rendererRoute'
import { installDevelopmentContextMenu } from './developmentContextMenu'

/**
 * Creates and loads the transparent overlay BrowserWindow.
 * The paths are resolved from the compiled main directory so dev and packaged builds load the same preload shape.
 */
export class OverlayWindowFactory {
  constructor(
    private readonly mainDirectory: string,
    private readonly getTargetDisplay: () => Display,
    private readonly appIconPath: string
  ) {}

  createWindow(): BrowserWindow {
    const bounds = this.getTargetDisplayBounds();

    const window = new BrowserWindow({
      width: bounds.width,
      height: bounds.height,
      x: bounds.x,
      y: bounds.y,
      minWidth: 760,
      minHeight: 480,
      frame: false,
      thickFrame: false,
      show: false,
      transparent: true,
      hasShadow: false,
      focusable: true,
      skipTaskbar: false,
      resizable: false,
      fullscreenable: false,
      icon: this.appIconPath,
      backgroundColor: '#00000000',
      webPreferences: {
        // mainDirectory is the compiled out/main folder, so preload stays one level up.
        preload: join(this.mainDirectory, '../preload/index.js'),
        additionalArguments: [`--spellbook-renderer-url=${rendererUrl(`/`, is.dev ? process.env.ELECTRON_RENDERER_URL : undefined)}`],
        contextIsolation: true,
        // The notification inbox keeps polling while the overlay is hidden.
        backgroundThrottling: false,
        nodeIntegration: false,
        sandbox: false
      }
    })
    installDevelopmentContextMenu(window, {
      development: is.dev,
      buildMenu: items => Menu.buildFromTemplate(items),
      copyText: text => clipboard.writeText(text)
    })
    return window
  }

  getTargetDisplayBounds(): Rectangle {
    return this.getTargetDisplay().bounds;
  }

  loadContent(window: BrowserWindow): void {
    loadRendererRoute(window, this.mainDirectory, `/`, is.dev ? process.env.ELECTRON_RENDERER_URL : undefined)
  }
}
