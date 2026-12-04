import { emailManifest } from '../email/manifest.dev';
import { clubWebManifest } from '../club-web/manifest.dev';
import { twitterManifest } from '../twitter/manifest.dev';

export const experiences = [clubWebManifest, twitterManifest, emailManifest];

// The board and the launcher keep the manifests that they loaded. A change to app source, such as a Save or an
// accepted agent change, reaches the previews through their own hot updates; it must not re-mount the board and
// lose its state. A new route or variant needs a reload of the board.
if (import.meta.hot) import.meta.hot.accept(() => {});
