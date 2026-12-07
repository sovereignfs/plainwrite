import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import { pwaMetadata, pwaViewport } from '@sovereignfs/pwa';
import { ServiceWorkerRegistration } from '@sovereignfs/pwa/client';
import '@sovereignfs/ui/tokens.css';
import { app } from '@/src/brand';
import './globals.css';

// What a device is told to install the app and open it as one (`@sovereignfs/pwa`): an iPhone reads these, not the manifest.
// A page's own title is followed by the app's name, as every app of the suite has it (`%s · Plainwrite`); a page whose name is only known
// once its data is read — a project, a collection, an entry — says its own title in a later task and falls back to the app's name here.
export const metadata: Metadata = {
  title: { default: app.name, template: `%s · ${app.name}` },
  ...pwaMetadata({ name: app.name }),
};
export const viewport: Viewport = pwaViewport();

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Every page is rendered per request: its scripts carry the nonce of that request's policy (proxy.ts).
  await connection();
  return (
    <html lang="en">
      <body>
        {children}
        {/* Registers the service worker in production, and says when a new version is ready. */}
        <ServiceWorkerRegistration appName={app.name} />
      </body>
    </html>
  );
}
