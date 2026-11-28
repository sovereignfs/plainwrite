/** The ports of the browser tests' servers, away from `pnpm dev`'s 3012. `mailApp` is a second instance, with a mail server set up. */
export const PORTS = { app: 3612, github: 3613, mailApp: 3614, smtp: 3615, inbox: 3616 } as const;
