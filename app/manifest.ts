import { manifest } from '@sovereignfs/pwa';
import { app } from '@/src/brand';

/**
 * What a browser reads to install Plainwrite (`@sovereignfs/pwa`): a window of its own, the icons in `app/pwa-icon`, and what lets an
 * installed core open the installed app rather than a browser view. Its id is the start address: never change it once people have
 * installed the app, or each install becomes another app.
 */
export default function webManifest() {
  return manifest({ name: app.name, description: app.description });
}
