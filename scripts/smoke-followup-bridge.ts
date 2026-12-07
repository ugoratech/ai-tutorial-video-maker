import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';
import { defaultStyle } from '../src/shared/types';
const doc = {
  version: 1,
  prompt: 'Demonstrate an app',
  projectName: 'Bridge fixture',
  style: defaultStyle,
  plan: {
    title: 'A tutorial',
    summary: 'Demo',
    scenes: [
      {
        id: 'intro',
        kind: 'intro',
        title: 'Start',
        narration: 'Open the app.',
        file: '',
        code: '',
        duration: 4,
      },
      {
        id: 'end',
        kind: 'outro',
        title: 'Done',
        narration: 'Ready to go.',
        file: '',
        code: '',
        duration: 4,
      },
    ],
  },
};
const server = await createServer({ server: { port: 0, host: '127.0.0.1' } });
await server.listen();
const port = (server.httpServer!.address() as import('node:net').AddressInfo).port;
const browser = await chromium.launch({ headless: true });
try {
  for (const mode of ['missing', 'handler-missing', 'current'] as const) {
    const context = await browser.newContext();
    await context.addInitScript({
      content: `(() => {
      const doc=${JSON.stringify(doc)};
      const mode=${JSON.stringify(mode)};
      localStorage.setItem('tutorial-studio-document-v1',JSON.stringify(doc));
      const api={config:async()=>({aiAvailable:false,provider:'codex',model:'Codex',connections:[]}),resolveMedia:async value=>value,onRender:()=>()=>{},onResearch:()=>()=>{},onRunner:()=>()=>{}};
      if(mode==='handler-missing')api.revise=async()=>{throw new Error("Error invoking remote method 'plan:revise': No handler registered for 'plan:revise'");};
      if(mode==='current')api.revise=async input=>({document:{...input.document,style:{...input.document.style,captions:false}},summary:'Captions hidden.',changes:['Hide captions.'],requiresRecording:false,method:'local'});
      Object.defineProperty(window,'studio',{value:api});
    })();`,
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${port}`);
    await page.getByLabel('What would you like to change?').fill('Hide captions');
    await page.getByRole('button', { name: 'Send follow-up', exact: true }).click();
    if (mode !== 'current') {
      await expect(page.getByText('DESKTOP UPDATE REQUIRED', { exact: true })).toBeVisible();
      await expect(page.getByText(/Your follow-up request is saved/)).toBeVisible();
      await page.reload();
      await expect(page.getByLabel('What would you like to change?')).toHaveValue('Hide captions');
    } else {
      await expect(
        page.getByRole('button', { name: 'Update tutorial', exact: true }),
      ).toBeVisible();
      await page.getByRole('button', { name: 'Update tutorial', exact: true }).click();
      await expect(page.getByRole('checkbox', { name: /Walkthrough captions/ })).not.toBeChecked();
      await expect(page.getByLabel('What would you like to change?')).toHaveValue('');
    }
    if (errors.length) throw new Error(errors.join('\n'));
    await context.close();
  }
  console.log(
    'Follow-up bridge passed: old preload + old main show restart guidance, drafts survive reload, current bridge sends and updates tutorial without TypeError.',
  );
} finally {
  await browser.close();
  await server.close();
}
