import type { Walkthrough, WalkthroughAction } from '../src/shared/walkthrough';
export const appHTML = `<!doctype html><html><head><title>Project Hub</title><style>body{font:20px Arial;background:#edf2e8;color:#263d2b;padding:60px}main{max-width:900px;margin:auto;background:white;border-radius:20px;padding:45px}input,button{font:inherit;padding:15px;margin:15px 0;border-radius:7px;border:1px solid #b9c7af}button{background:#c2ef94;cursor:pointer}label{display:block}</style></head><body><main><h1>Welcome to Project Hub</h1><form id="create"><label>Project name <input name="name" required></label><button>Create project</button></form><section id="workspace" hidden><h2 id="project-title"></h2><button id="invite">Invite teammate</button><form id="invitation" hidden><label>Teammate email <input type="email" name="email" required></label><button>Send invitation</button></form><p id="result" role="status"></p></section></main><script>document.querySelector('#create').onsubmit=e=>{e.preventDefault();e.target.hidden=true;document.querySelector('#workspace').hidden=false;document.querySelector('#project-title').textContent='Project created: '+new FormData(e.target).get('name')};document.querySelector('#invite').onclick=()=>document.querySelector('#invitation').hidden=false;document.querySelector('#invitation').onsubmit=e=>{e.preventDefault();document.querySelector('#result').textContent='Invitation sent to '+new FormData(e.target).get('email');e.target.hidden=true};</script></body></html>`;
const action = (
  type: WalkthroughAction['type'],
  by: WalkthroughAction['by'],
  target: string,
  value = '',
  role = '',
): WalkthroughAction => ({ type, by, target, value, role, seconds: 0 });
export const fixtureWalkthrough: Walkthrough = {
  title: 'Create a project and invite a teammate',
  summary: 'A recorded user journey in the running application.',
  intro: 'Create your first project, then bring a teammate into the workspace.',
  outro: 'Your project is ready and your teammate has been invited.',
  codeScenes: [],
  chapters: [
    {
      title: 'Create your first project',
      narration: 'Enter a clear project name, then choose Create project to open the workspace.',
      duration: 4,
      actions: [
        action('fill', 'label', 'Project name', 'Launch demo'),
        action('click', 'role', 'Create project', '', 'button'),
        action('assert', 'text', 'Project created: Launch demo'),
      ],
    },
    {
      title: 'Invite a teammate',
      narration: 'Open Invite teammate, enter their email address, and send the invitation.',
      duration: 4,
      actions: [
        action('click', 'role', 'Invite teammate', '', 'button'),
        action('fill', 'label', 'Teammate email', 'alex@example.test'),
        action('click', 'role', 'Send invitation', '', 'button'),
        action('assert', 'text', 'Invitation sent to alex@example.test'),
      ],
    },
  ],
};
