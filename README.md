# Tutorial Studio

An Electron app for producing walkthrough tutorials of a running application. Describe a user journey, select its project folder, and let your signed-in Codex or Gemini CLI determine how to launch it and what to demonstrate. Playwright or Maestro records actual interactions; Remotion assembles the branded video.

**The default video shows the app, not its source code.** Source is studied internally to understand setup and UI behavior. Code scenes are allowed only when requested in the prompt or enabled explicitly.

## Start

Node.js 22+ and npm are required. Desktop/browser verification was performed on macOS Apple Silicon.

```sh
npm ci
npm run setup:browser     # One-time Playwright Chromium + recording dependencies
npm run dev
```

Production: `npm run build`, then `npm start`. `npm run package` creates an unpacked app for the current OS; signing/notarization/installers are not configured. Restart development after editing Electron files; the React interface reloads automatically.

## Generate a walkthrough

1. Choose the app's project folder.
2. Open **AI connections** and select an authenticated Codex or Gemini CLI. No API key is collected.
3. Describe what a user should accomplish, such as: “Create a project, add a task, and invite a teammate. Explain it for a first-time user.”
4. Leave the run target on **Auto-detect**, or choose Web, iOS Simulator, or Android Emulator. Select a simulator if necessary. Dependency preparation is configurable. Source-code inclusion is off by default.
5. Choose **Generate walkthrough**. The app researches launch instructions, prepares/starts the project, inspects the live UI, plans the journey against it, performs the interactions, checks expected outcomes, and records the app.
6. Review the recording scenes. Customize chapter titles, explanations, durations, captions, pace, logo, brand colors, typography, format, and presentation. **Spotlight**, **Studio**, and **Minimal** layouts keep the app as the main visual.
7. Save the tutorial or export its MP4. The same Remotion composition powers preview/export. Cancellation stops recording/agent work; **Stop** ends a launched app.

**Check & launch app** lets you inspect setup separately. The run terminal shows actual commands and live application output. Generation always launches the app; it no longer defaults to a code-card storyboard. With AI disabled, only a recorded first look is created, clearly labeled as such.

## Supported app workflows

| Project | Launch | Interaction and recording |
| --- | --- | --- |
| Next.js, React/Vite, other local web apps | AI reads README/manifests and selects the actual dev command and URL | A visible Playwright Chromium browser, stateful click/type/select/scroll/navigation actions, accessible locators, outcome assertions, continuous recorded footage |
| Flutter | AI reads Flutter/native configuration, resolves app ID, runs dependency setup and `flutter run` against a simulator | Maestro taps/types/scrolls/asserts through native accessibility semantics and records MP4 clips |
| React Native / Expo native builds | AI selects documented native commands, CocoaPods preparation if needed, and app ID | Maestro against the selected iOS simulator or Android emulator, using accessible text or test IDs |

Commands run inside the selected project directory using argument arrays. Supported launch/preparation programs are npm, pnpm, yarn, bun, npx, node, Flutter, CocoaPods and Bundler. The app manages simulator boot, build readiness, capture, and process shutdown. Dependencies, platform SDKs, Java, and appropriate project configuration are required. React Native/Expo projects must support a runnable local native build; Expo Go automation is not configured.

Web actions are recorded in one browser session, so navigation, form values, modal state, and previous chapter results persist. Each chapter includes real interaction footage and captions; a chapter fails if its target or expected result cannot be found. Outcome checks allow up to 30 seconds for redirects and loading. If sign-in fails, the recorder reports the failed endpoint/status, any short server error message, and the current page; entered credentials are redacted from diagnostic errors. It never treats a failed login as a successful dashboard walkthrough. External browser navigations/popups are blocked. Native journeys are planned from the live foreground hierarchy and run as one Maestro flow, with chapter recordings inside the same app session. The recorder does not relaunch or clear the app between inspection and chapters; generation reuses an already-running project when its target/device match. Native UI inspection compacts the complete accessibility tree instead of truncating raw JSON. Text selectors match complete label lines within merged Flutter hints, and a zero-based selector index distinguishes repeated names such as a Sign In heading and submit button. Ambiguous live controls and merged horizontal rows receive one bounded planning correction before interaction, with input values preserved. An element-relative `tapPoint` targets the actual link inside a merged accessibility row rather than its non-interactive centre, following [Maestro tap positioning](https://docs.maestro.dev/reference/commands-available/tapon). Native scroll actions with a destination label use bounded `scrollUntilVisible` so hidden menu options are found rather than relying on guessed swipe counts. Native text/ID selectors escape literal labels, following [Maestro’s selector rules](https://docs.maestro.dev/reference/selectors/core-selectors). Keyboard dismissal is best effort on iOS, while actual interactions and outcome checks remain required. CLI failures show the failed command from stdout instead of hiding it behind Java warnings, with entered values redacted. Native flows use declarative Maestro commands rather than generated shell scripts or JavaScript execution.

## Native setup

For native recording, install the corresponding platform SDK and Maestro:

```sh
npm run setup:native     # Installs checksum-verified Maestro 2.11.0 into ~/.maestro
```

- iOS: macOS, Xcode, an available iOS Simulator runtime, and a buildable app.
- Android: Android SDK, adb/emulator tools, and an emulator configuration.
- Flutter: Flutter SDK on PATH.
- Maestro: a compatible Java installation and app accessibility labels/identifiers. Flutter automation uses Semantics labels/identifiers, not Dart Keys.

The UI shows available devices and detected tools. Native builds require at least **2 GB free disk space**; the disposable-simulator test requires **3 GB**. A first native build can take several minutes and may need substantially more space depending on the project. Missing tools, build failures, and failed interactions are reported directly; the app does not silently substitute code scenes.

Executable overrides: `FLUTTER_CLI_PATH`, `MAESTRO_CLI_PATH`, `ADB_CLI_PATH`, and `EMULATOR_CLI_PATH`. Refresh devices after setup. Studio scripts execute the chosen project's code with your OS user permissions and can perform its configured build/install operations.

## Existing subscriptions

**AI connections** detects official CLI sign-ins. The install/sign-in action opens Terminal on macOS; other platforms receive a copied setup command. Complete the CLI's own sign-in, then refresh.

- Codex uses **Sign in with ChatGPT**, with the account's Codex limits. The studio checks `codex login status`, enforces ChatGPT authentication, and does not use an OpenAI API key. [Authentication](https://learn.chatgpt.com/docs/auth).
- Gemini CLI uses **Sign in with Google**. Use the Google account linked to an eligible Google AI plan; Google One storage alone does not establish AI entitlement. A detected OAuth cache is not a guarantee of remaining quota. [Google sign-in](https://geminicli.com/docs/get-started/authentication/).

Models stay in each CLI's configuration. Optional discovery overrides are `CODEX_CLI_PATH` and `GEMINI_CLI_PATH`. There is no direct model API SDK, token store, or gateway. The director uses bounded CLI requests for launch discovery and live-UI walkthrough planning, with one extra selector correction only if live controls are ambiguous. Native CLI tools research the code; the app executes validated launch/UI plans. Official [Remotion agent skills](https://www.remotion.dev/docs/ai/skills) are bundled under `resources/remotion/`.

## Follow-up prompts

Open **Follow-up prompts** after generating or loading a tutorial. Choose **Edit existing video** and either the whole tutorial or a chapter. Click **Send follow-up**, review the proposed changes and the revised player, then click **Update tutorial**. Discard keeps the current tutorial. Captions, titles and timing edits retain the exact recording references. Layout, theme, format and music changes affect the whole video. Changing duration trims playback or holds the final frame; it does not invent new interactions.

Quick commands such as `Use split layout`, `Add soft music`, `Hide captions`, `Make this 8 seconds`, `Rename this to "Package details"`, and `Set caption to ...` run locally when applicable, without an AI call. Other edits send one compact request containing the selected scripts, a chapter outline and the last three applied follow-ups. They do not resend the source index, recordings, screenshots, logo or original generation prompt, and do not start the app. A saved tutorial can be edited without reconnecting its source folder. Requests that need new footage are flagged rather than automatically triggering recording.

Choose **Record new steps** to replace one recorded chapter or append new chapters before the closing screen. Reconnect the source folder for this mode. The recording starts from the current app state and only the resulting new clips are merged; other footage, branding, chapter IDs and sound cue anchors stay in place. Browser follow-ups can reuse the last URL, cookies and browser storage from the current studio session. That browser state is held in memory, never embedded in the saved tutorial; in-memory application state that is not backed by browser storage does not survive a page reload.

The last 20 applied follow-ups are saved with the tutorial. **Undo last change** retains up to five earlier tutorial versions for the current editing session; it does not reverse operations performed in the app being recorded. It avoids overwriting intervening manual edits. A follow-up preview also refuses to overwrite a tutorial that changed while the request was running. Rendering remains a separate explicit export action.

## Video and project files

New videos use the Modern walkthrough look: a pale-blue background, navy text, blue accents, rounded spotlight recordings, numbered steps and captions at 30 fps. The first project selection uses portrait for native apps and landscape for web apps. Use **Apply Modern walkthrough** to apply that look to an existing draft while retaining its logo, brand, output format and frame rate. Saved tutorials retain their own styling. Preview and MP4 export use the same Remotion composition. Choose **Editorial split · Text left, app right** under Walkthrough presentation for large, adjustable instructions alongside the app. This layout fits the recording’s proportions without cropping, works in all three output formats, and is especially spacious in landscape. Spotlight, Studio and Minimal remain available.

**Record app opening** is enabled by default for native videos. After build preparation, Maestro stops the app, starts a recording, and launches it once with `clearState: false` and `clearKeychain: false`, so the opening clip includes the real launch/splash transition. The AI then inspects the resulting screen and plans onboarding when needed to reach the requested task. The opening clip appears after the title card; all later chapters continue in that same session. Turn this option off to continue directly from the current screen. A prompt explicitly saying the app is already signed in/running or asking to continue from the current screen overrides opening capture. The studio can attach to the running simulator app after resolving its bundle ID, without a rebuild, relaunch or app-data reset; if an explicitly requested existing session cannot be found, generation stops with an explanation. Completed onboarding is not reset or invented: use a fresh demo installation or the app’s own onboarding replay feature when you need first-run screens. See [Maestro launch behavior](https://docs.maestro.dev/reference/commands-available/launchapp).

Videos contain opening/outcome cards, real app recordings, chapter titles, step progress, and configurable captions/branding. Logos accept PNG/JPEG up to 5 MB. Export is H.264 MP4 at landscape, portrait, or square resolution with 24/30/60 fps. Explanations are captions; synthesized voiceover is not included. The Sound & music panel provides two original studio music beds, imported music (MP3/WAV/M4A/OGG, up to 100 MB and one hour), adjustable volume, optional looping and fade-in/out. Soft sweeps or light chimes can mark chapter transitions. Custom effects attach to a chapter with a precise start time and clip volume; effects have a separate master level and follow chapter reordering. Audio plays in preview and is mixed into the exported MP4. Imported audio is kept in the same portable assets folder as recordings. Review the journey and configure a local demo account/test data if the app requires authentication. The director is told not to invent credentials or claim unperformed outcomes.

Recordings are stored in the app's user-data directory. The preview and renderer stream them through a private loopback media server with byte-range support. Saving `example.tutorial.json` creates an accompanying **`example.tutorial.json.assets/`** folder for video files. Keep that folder beside the JSON when copying the tutorial. Logos and thumbnails are embedded; large video files are not stored as base64. Reopening a tutorial restores media references. Older documents still load.

Drafts autosave locally, subject to browser storage quota. Tutorial documents do not store subscription credentials. Source indexing excludes hidden/credential files, dependencies, build outputs, symlinks, and root `.gitignore` exclusions, with bounded text reads. Native CLI permissions and account data policies govern research access. Review [Remotion licensing](https://www.remotion.dev/license) for your use case.

## Verification

```sh
npm test
npm run typecheck
npm run build
npm run test:walkthrough   # Real browser typing/clicks/assertions → recording → MP4
npm run test:desktop       # Full Electron walkthrough, media save/load, branding and export
npm run test:native        # Optional: Flutter + disposable iOS simulator + Maestro recording
npm run format:check
```

The browser and desktop tests use a real local app with a stateful create-project/invite-teammate workflow. A fixture CLI provides deterministic director responses without consuming subscription credits; actual browser interaction, recording, media storage, and rendering are exercised. Live Codex planning was additionally checked against the real Shipman Mobile App V2 login hierarchy, including its merged phone-field hint and duplicate Sign In controls. Gemini live inference and remaining account quota were not tested. Native recording passed end-to-end on macOS with Flutter and an iOS simulator on October 17, 2026: launch and reuse, a recorded launch/splash transition, live welcome-screen inspection, two onboarding steps, a literal `+233` selector, phone/password entry, dashboard assertion, and three MP4 chapters plus the opening clip. A session marker is checked after the recorded opening and after all chapters to prove the app was not restarted during onboarding or the login journey. The raw opening proof is saved at `artifacts/native-opening/app-opening.mp4`. The disposable simulator and test files are removed afterward. React Native/Android build execution has not been verified here.

A real Shipman iOS sign-in was also recorded and rendered to a 40-second, 1080×1920, 30 fps H.264 MP4 under `artifacts/shipman-login/`. The password stays masked in the app and is absent from presentation text. The accompanying tutorial JSON and assets folder can be opened in the studio. Generated artifacts are ignored by version control.

The Shipman tracking-request flow was additionally verified on the signed-in iOS app on October 17, 2026 using live Codex planning: quick-actions View all → All actions → scroll to Tracking Request → New request → package details, delivery date, warehouse address, optional receipt and send button. The application process ID was unchanged through attachment and all four recordings. No warehouse request was submitted because no real tracking numbers or delivery details were supplied. The director is instructed to stop at a draft in that case and avoid claiming successful submission. Reviewable tutorial assets are under `artifacts/tracking-request/`.

Follow-up verification covers local edits, chapter scope rejection, untouched asset references, recording replacement/append, compact single-request AI edits, and browser session restoration. The desktop test records an additional confirmation chapter from restored state, reviews and applies it, undoes a local caption-visibility edit, edits one chapter with the source folder disconnected, saves/loads the result and exports an MP4 with audio. A live Codex caption revision was also verified against the saved Shipman tutorial, retaining its exact recording, duration and all other chapters.

The development launcher watches Electron main/preload code as well as the renderer. It rebuilds and reopens the desktop after active generation, rendering or follow-up review finishes, preventing a newly updated screen from calling an old preload bridge. Follow-up drafts are saved as you type and restored for the same tutorial. If upgrading from a launcher that was already running before this change, quit the existing desktop and restart `npm run dev` once; refreshing the page alone does not replace the main process. Compatibility regressions can be checked with `npx tsx scripts/smoke-followup-bridge.ts` and `npx tsx scripts/smoke-dev-reload.ts`.

## Voice-over studio

Open **Voice-over** after recording or loading a tutorial. Choose a scene and edit **Narration script & captions**; the script commits when you leave the field. Choose a voice and pace, then **Generate scene voice**. **Generate missing voices** prepares scenes without narration and AI takes whose scripts changed, while retaining existing microphone/imported takes. Listen to the staged takes and choose **Use this take** or **Use these takes** to apply them. Your old take remains until you apply a replacement.

AI narration uses [Kokoro](https://github.com/hexgrad/kokoro/tree/main/kokoro.js) locally in an isolated worker. Five American/British English voices are available. The first request downloads the quantized model (approximately 88 MB) to the app's `voice-models` cache and needs internet access; synthesis runs locally and scripts are not sent to a speech service. This needs no speech API key and does not consume your coding-agent subscription. Repeated identical scripts, voices and pace reuse generated audio in the current session. Cancel stops the voice worker. The model cache remains for future sessions.

For your own narration, choose **Record a take**, allow microphone access, wait for the three-second countdown, read the script and press **Stop recording**. The input meter and timer help monitor the take. Capture stops at 60 seconds and produces portable mono PCM WAV audio. Preview, then apply or discard it. You can also **Import voice** from an existing audio file. On macOS the packaged application declares its microphone purpose; development may ask for microphone permission for Electron. Physical microphone permission is controlled by macOS.

Use offset, trim, volume, mute and removal controls for each scene. **Fit scene to voice** extends the scene and holds the last app-recording frame; it does not replay or record new app interactions. Scenes have a 60-second limit; shorten the script or split the scene for longer speech. Preview the complete video to hear timing and trimming. A script change marks old audio as outdated, and a take that extends beyond its scene must be fitted, trimmed or muted before export. Narration stays with scene IDs when reordering and is included in portable tutorial project assets. Background music automatically ducks under active speech. Caption pages advance across the narration interval; these are script-based captions, not word-aligned transcription. For microphone/imported takes, enter the matching script yourself.

## Research before recording

With a source folder and signed-in Codex or Gemini selected, enter your goal and choose **Research & suggest**. The coding agent studies relevant indexed application files before any launch or recording and returns an explanation, related features with source references, prerequisites and unresolved questions. Select the features you want and choose **Use selected suggestions** to update the editable prompt. Your original requirements remain in the prompt. Answer any questions there, review the scope, then choose **Generate walkthrough**.

Research is evidence from source, not confirmation that a runtime action succeeded. The recording workflow still inspects the live app and validates actions. Unchanged source and prompts reuse an in-memory research cache; changes invalidate it. Suggestions become stale when you edit the prompt or switch projects. Research uses your existing CLI connection and can be cancelled; voice generation is independent.

Verify narration with `npx tsx scripts/smoke-voice.ts` (real local neural generation and cache reuse), and `npx tsx scripts/smoke-narration-desktop.ts` after a build. The desktop check covers research with a fixture CLI, real neural voice through IPC, synthetic microphone input through the actual AudioWorklet capture pipeline, review/apply, timing, portable save, reload and MP4 export. It does not grant or test physical microphone access. The voice smoke stores its test model/audio in `artifacts/voiceover`.

## Production presets and quality review

The prompt workspace includes a **Production brief** with Quick guide (about 45 seconds), Guided tutorial (90 seconds) and In-depth walkthrough (180 seconds) presets. Set the audience and target duration, and choose caption-led delivery or **Generate AI narration with the tutorial**. Explicit requirements in the prompt take precedence. These are planning targets, not a promise to force every app interaction into an exact length: the recorder keeps required actions and their real outcomes. The same planning request receives the production brief, without a separate agent loop. Titles introduce a learning outcome; chapters use concise, action-led instructions; the ending should describe only what the app actually demonstrated, including a draft when submission was intentionally skipped.

With automatic narration selected, recording finishes first, then local speech is generated for each scene. Scene timing extends to fit speech and reading pauses. If speech generation fails, the captured footage and completed narration are returned with an explanation; use **Generate missing voices** to retry. Cancel stops the active recording/planning or speech work. The narration engine remains English-only.

**Apply studio presentation** sets a light studio theme, sans-serif typography, 30 fps, captions, step numbers, rounded framing and quiet ambient music. It retains your logo, accent, aspect ratio, current walkthrough layout and imported audio. Existing music stays selected; its volume is capped for a quiet bed. The button is explicit so a configured presentation is not silently replaced whenever you generate another video.

Open **Production review** to inspect script pacing, text contrast, narration freshness and overflow, long frozen endings, small source recordings, captions and audio balance. Local fixes can fit a scene to its script/voice, improve text contrast, enable captions or lower music without another AI call or re-recording. An outdated or overflowing voice-over blocks rendering until corrected or muted. Other items are review suggestions; they do not certify factual accuracy, app outcomes, accessibility or overall editorial quality. Preview the complete tutorial before sharing.

The export dialog can save editable **SRT subtitles** beside the H.264 MP4 (enabled by default). These are generated from scene scripts and approximate narration intervals, including voice offsets and trims. They are not forced-alignment transcripts. Caption export is independent of burned-in captions. The MP4 remains available if writing the subtitle sidecar fails, with that result shown in export status. Production preferences are stored with the tutorial and older project files remain compatible.

`npx tsx scripts/smoke-production.ts` records a real browser fixture, generates neural narration for all scenes, fits timing, and renders an editorial tutorial with background music plus an SRT sidecar. It saves a portable example in `artifacts/production`. Run `npx tsx scripts/smoke-voice.ts` first to populate the test model cache if needed. The desktop narration smoke also checks production controls and subtitle export.

Explicit phrases such as `1080×1920`, `landscape video`, `Frame rate: 30 FPS`, and `text on the left and walkthrough on the right` also update the generated presentation. A clear request for voice-over enables automatic narration; `no narration` keeps caption-led delivery, and `no background music` disables the music bed. Optional voice-over wording leaves the delivery selector in control. Production-brief preferences are saved locally even before the first tutorial is generated.
