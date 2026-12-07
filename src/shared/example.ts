import type { Plan } from './types';
export const examplePlan: Plan = {
  title: 'Your app, clearly explained.',
  summary:
    'Choose an app project and describe the user journey. The studio launches it, records the interactions, and creates an editable walkthrough.',
  scenes: [
    {
      id: 'intro',
      kind: 'intro',
      title: 'Your app,\nclearly explained.',
      narration:
        'Show people what to do, one clear step at a time. Real interactions, thoughtful pacing, and your brand.',
      file: '',
      code: '',
      duration: 8,
    },
    {
      id: 'journey',
      kind: 'chapter',
      title: 'A real user journey.',
      narration:
        'Click, type, navigate and complete the task in the running application. Your recording will appear here after generation.',
      file: '',
      code: '',
      duration: 8,
    },
    {
      id: 'outro',
      kind: 'outro',
      title: 'Ready to put it into practice.',
      narration: 'A focused tutorial that helps your audience get something done.',
      file: '',
      code: '',
      duration: 6,
    },
  ],
};
