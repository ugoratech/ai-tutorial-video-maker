import { BrowserWindow, session } from 'electron';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { Capture } from '../src/shared/types';
import { localURL } from './runner';
export class AppCapture {
  private window: BrowserWindow | null = null;
  private busy = false;
  captures = new Map<string, Capture>();
  async capture(base: string, route: string): Promise<Capture> {
    if (this.busy) throw new Error('Another page capture is in progress.');
    if (this.captures.size >= 12)
      throw new Error(
        'Capture limit reached (12 pages). Choose a project again to start a fresh session.',
      );
    const origin = localURL(base);
    const target = localURL(new URL(route, origin).href);
    if (target.origin !== origin.origin)
      throw new Error('Capture routes must stay on the running project’s origin.');
    this.busy = true;
    try {
      if (!this.window) {
        const isolated = session.fromPartition(`tutorial-capture-${randomUUID()}`);
        isolated.setPermissionRequestHandler((_webContents, _permission, callback) =>
          callback(false),
        );
        this.window = new BrowserWindow({
          width: 1280,
          height: 720,
          useContentSize: true,
          show: false,
          webPreferences: {
            session: isolated,
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            backgroundThrottling: false,
          },
        });
        this.window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      }
      const page = this.window;
      const isolated = page.webContents.session;
      isolated.webRequest.onBeforeRequest((details, callback) => {
        if (details.resourceType === 'mainFrame' || details.resourceType === 'subFrame') {
          try {
            callback({ cancel: localURL(details.url).origin !== origin.origin });
          } catch {
            callback({ cancel: true });
          }
        } else callback({});
      });
      await page.loadURL(target.href);
      await Promise.race([
        page.webContents.executeJavaScript('document.fonts.ready.then(() => true)'),
        delay(3000),
      ]);
      await delay(750);
      const info = await page.webContents.executeJavaScript(
        `(() => ({title:document.title,text:(document.body?.innerText||'').slice(0,10000),links:[...document.querySelectorAll('a[href]')].filter(a=>a.origin===location.origin).slice(0,40).map(a=>({text:(a.innerText||'').slice(0,100),path:a.pathname+a.search}))}))()`,
      );
      const image = (await page.webContents.capturePage()).resize({ width: 1280 }).toJPEG(85);
      const result: Capture = {
        id: randomUUID(),
        image: `data:image/jpeg;base64,${image.toString('base64')}`,
        url: target.href,
        title: String(info.title).slice(0, 200),
        text: String(info.text).slice(0, 10000),
        links: info.links,
      };
      this.captures.set(result.id, result);
      return result;
    } finally {
      this.busy = false;
    }
  }
  clear() {
    this.window?.destroy();
    this.window = null;
    this.captures.clear();
  }
}
