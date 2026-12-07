/**
 * **Every page, route and operation, with who may use it** (DESIGN.md §5.2): the one list, which `routes.test.ts` holds to the files in
 * `app/` and to every server action, so that nothing is added without saying who may use it. `access.test.ts` calls each entry that
 * belongs to a project as someone who is not a member, and as each member whose role is short of it, and expects not found.
 *
 * - `public`: anyone, signed in or not.
 * - `signed-in`: any signed-in account; what it touches is the account's own.
 * - `member`, `editor`, `owner`: a member of the project the request names, an editor or owner of it, or its owner. Anyone else gets not
 *   found.
 * - `not-owner`: an editor or contributor of it, for what its owner does another way (leaving it).
 * - `core`: core's own signed requests (auth.md §8); anyone else is refused.
 */
export type Who = 'public' | 'signed-in' | 'member' | 'editor' | 'owner' | 'not-owner' | 'core';

export interface Access {
  readonly kind: 'page' | 'route' | 'action';
  /** A page's or route's address as the files of `app/` make it, or an action as `<file>#<name>`. */
  readonly address: string;
  readonly who: Who;
  readonly note: string;
}

export const ACCESS: readonly Access[] = [
  {
    kind: 'page',
    address: '/',
    who: 'signed-in',
    note: 'The person’s home; a visitor is sent to sign in.',
  },
  {
    kind: 'page',
    address: '/account',
    who: 'signed-in',
    note: 'The person’s own account settings: the identity their commits carry.',
  },
  {
    kind: 'page',
    address: '/forgot-password',
    who: 'public',
    note: 'Asking for a link to choose a new password; 404 without mail.',
  },
  {
    kind: 'page',
    address: '/reset-password',
    who: 'public',
    note: 'Choosing a new password with the token of a link; 404 without mail.',
  },
  {
    kind: 'page',
    address: '/invite/[token]',
    who: 'public',
    note: 'An invitation’s page: who invited, and nothing else; one page for every link that does not work.',
  },
  {
    kind: 'page',
    address: '/projects/new',
    who: 'signed-in',
    note: 'Making a project, which its maker owns.',
  },
  {
    kind: 'page',
    address: '/projects/[projectId]',
    who: 'member',
    note: 'A project’s own page; anyone else gets not found.',
  },
  {
    kind: 'page',
    address: '/projects/[projectId]/collections/[collection]',
    who: 'member',
    note: 'A collection’s entries as its model lists them, read with the owner’s token; a draft is started from here.',
  },
  {
    kind: 'page',
    address: '/projects/[projectId]/drafts',
    who: 'member',
    note: 'The project’s drafts, ready ones first; editors and owners publish several at once.',
  },
  {
    kind: 'page',
    address: '/projects/[projectId]/drafts/[draftId]',
    who: 'member',
    note: 'An entry: the project’s draft of it, in the form and the editor.',
  },
  {
    kind: 'page',
    address: '/projects/[projectId]/drafts/[draftId]/conflict',
    who: 'editor',
    note: 'The conflict screen: a draft whose file changed elsewhere, for those who publish to settle.',
  },
  {
    kind: 'page',
    address: '/projects/[projectId]/history',
    who: 'member',
    note: 'The project’s publishes from Plainwrite, newest first.',
  },
  {
    kind: 'page',
    address: '/projects/[projectId]/media',
    who: 'member',
    note: 'The project’s library of images: every member browses, editors and owners add.',
  },
  {
    kind: 'page',
    address: '/projects/[projectId]/model',
    who: 'owner',
    note: 'The site’s model, changed by commits of plainwrite.json.',
  },
  {
    kind: 'page',
    address: '/projects/[projectId]/setup',
    who: 'owner',
    note: 'A draft of plainwrite.json for a site that has none, to be committed.',
  },
  {
    kind: 'page',
    address: '/projects/[projectId]/settings',
    who: 'owner',
    note: 'A project’s settings; anyone but its owner gets not found.',
  },
  {
    kind: 'page',
    address: '/projects/[projectId]/token',
    who: 'editor',
    note: 'The person’s own GitHub token for the project; a contributor, who never publishes, gets not found.',
  },
  {
    kind: 'page',
    address: '/security',
    who: 'signed-in',
    note: 'The person’s own password, link to core and sessions.',
  },
  {
    kind: 'page',
    address: '/sign-in',
    who: 'public',
    note: 'Signing in; with core the only way in, it sends a person on to core.',
  },
  {
    kind: 'page',
    address: '/sign-up',
    who: 'public',
    note: 'Making an account, as the sign-up policy allows.',
  },
  {
    kind: 'route',
    address: '/api/account/apps',
    who: 'signed-in',
    note: 'The apps the signed-in person may open, for the header’s launcher; 404 running alone.',
  },
  {
    kind: 'route',
    address: '/api/auth/[...all]',
    who: 'public',
    note: 'better-auth on @sovereignfs/auth, which checks its own sessions, origins and rate limits.',
  },
  {
    kind: 'route',
    address: '/api/health',
    who: 'public',
    note: 'Says whether the database answers, and its dialect; nothing else.',
  },
  {
    kind: 'route',
    address: '/api/sign-in-salt',
    who: 'public',
    note: 'The salt a page derives the sign-in value with (auth.md §4); it is no secret.',
  },
  {
    kind: 'route',
    address: '/api/sovereign/account-deleted',
    who: 'core',
    note: 'Core’s signed notice that a person deleted their account; 404 without core.',
  },
  {
    kind: 'route',
    address: '/api/sovereign/backchannel-logout',
    who: 'core',
    note: 'Core’s signed logout notice; 404 without core.',
  },
  {
    kind: 'route',
    address: '/api/sovereign/export',
    who: 'core',
    note: 'Core’s signed request for a person’s part of their export; 404 without core.',
  },
  {
    kind: 'route',
    address: '/projects/[projectId]/build/[sha]',
    who: 'member',
    note: 'What the host’s build says of a commit or of the head, read with the owner’s token; not found for anyone else.',
  },
  {
    kind: 'route',
    address: '/projects/[projectId]/media/[sha]',
    who: 'member',
    note: 'A library file by its blob, read through the provider, only if the library lists it and its bytes are an image.',
  },
  {
    kind: 'route',
    address: '/manifest.webmanifest',
    who: 'public',
    note: 'What a browser reads to install the app: its name and icons.',
  },
  {
    kind: 'route',
    address: '/pwa-icon/[variant]',
    who: 'public',
    note: 'The app’s icons, the same for everyone.',
  },
  {
    kind: 'route',
    address: '/schema/v1.json',
    who: 'public',
    note: 'The JSON Schema of plainwrite.json, the same for everyone.',
  },
  {
    kind: 'route',
    address: '/sw.js',
    who: 'public',
    note: 'The service worker, which keeps only what is the same for everyone.',
  },
  {
    kind: 'action',
    address: 'app/account/actions.ts#deleteAccountAction',
    who: 'signed-in',
    note: 'Deletes the caller’s own account, after their password.',
  },
  {
    kind: 'action',
    address: 'app/account/actions.ts#saveCommitIdentityAction',
    who: 'signed-in',
    note: 'Sets what the commits of the person acting carry, and nobody else’s.',
  },
  {
    kind: 'action',
    address: 'app/actions.ts#signOut',
    who: 'public',
    note: 'Ends the caller’s own session, if any, and goes on through core’s sign-out for one from core.',
  },
  {
    kind: 'action',
    address: 'app/invite/actions.ts#acceptInvitationAction',
    who: 'signed-in',
    note: 'Joins the project of a waiting invitation, for whoever holds its link.',
  },
  {
    kind: 'action',
    address: 'app/notices-actions.ts#dismissNoticeAction',
    who: 'signed-in',
    note: 'Takes away one of the acting person’s own notices, and nobody else’s.',
  },
  {
    kind: 'action',
    address: 'app/notices-actions.ts#markNoticesReadAction',
    who: 'signed-in',
    note: 'Marks the acting person’s own unread notices read.',
  },
  {
    kind: 'action',
    address: 'app/projects/actions.ts#changeRoleAction',
    who: 'owner',
    note: 'Makes a member an editor or a contributor; never changes the owner.',
  },
  {
    kind: 'action',
    address: 'app/projects/actions.ts#createProjectAction',
    who: 'signed-in',
    note: 'Makes a project that the person acting owns, within their limit, connected with their own token once GitHub has found it good.',
  },
  {
    kind: 'action',
    address: 'app/projects/actions.ts#inviteAction',
    who: 'owner',
    note: 'Makes an invitation to the project and mails its link where there is mail.',
  },
  {
    kind: 'action',
    address: 'app/projects/actions.ts#editProjectAction',
    who: 'owner',
    note: 'Changes a project’s name and description; for anyone but its owner it is not found.',
  },
  {
    kind: 'action',
    address: 'app/projects/actions.ts#revokeInvitationAction',
    who: 'owner',
    note: 'Takes back a waiting invitation of the project.',
  },
  {
    kind: 'action',
    address: 'app/projects/draft-actions.ts#deleteDraftAction',
    who: 'member',
    note: 'Plans the deletion of an entry’s file as a draft, or takes the plan back; the person’s draft rights are held in the statement.',
  },
  {
    kind: 'action',
    address: 'app/projects/draft-actions.ts#discardDraftAction',
    who: 'member',
    note: 'Discards a draft the person began, or any draft for an editor; the rest read as not found.',
  },
  {
    kind: 'action',
    address: 'app/projects/draft-actions.ts#markReadyAction',
    who: 'member',
    note: 'Marks a draft ready for review, telling the project’s editors once, or takes the mark away.',
  },
  {
    kind: 'action',
    address: 'app/projects/draft-actions.ts#renameDraftAction',
    who: 'member',
    note: 'Plans a rename of an entry’s file as a draft, to a path of its collection.',
  },
  {
    kind: 'action',
    address: 'app/projects/draft-actions.ts#saveDraftAction',
    who: 'member',
    note: 'Saves what the person typed into a draft, on the version they began from.',
  },
  {
    kind: 'action',
    address: 'app/projects/draft-actions.ts#startEditDraftAction',
    who: 'member',
    note: 'Starts a draft of an existing entry from its file, or gives back the one it has.',
  },
  {
    kind: 'action',
    address: 'app/projects/draft-actions.ts#startNewDraftAction',
    who: 'member',
    note: 'Starts a draft of a new entry of a collection.',
  },
  {
    kind: 'action',
    address: 'app/projects/lifecycle-actions.ts#deleteProjectAction',
    who: 'owner',
    note: 'Deletes the project once its name is typed; the repository is not touched.',
  },
  {
    kind: 'action',
    address: 'app/projects/lifecycle-actions.ts#handOverAction',
    who: 'owner',
    note: 'Makes a member the owner; the one who was becomes an editor.',
  },
  {
    kind: 'action',
    address: 'app/projects/lifecycle-actions.ts#leaveProjectAction',
    who: 'not-owner',
    note: 'The person leaves the project, and their token for it is forgotten.',
  },
  {
    kind: 'action',
    address: 'app/projects/lifecycle-actions.ts#removeMemberAction',
    who: 'owner',
    note: 'Removes a member who is not the owner, with their token for the project.',
  },
  {
    kind: 'action',
    address: 'app/projects/media-actions.ts#uploadMediaAction',
    who: 'editor',
    note: 'Adds an image to the project’s library: one commit of one file on the media branch.',
  },
  {
    kind: 'action',
    address: 'app/projects/publish-actions.ts#previewPublishAction',
    who: 'editor',
    note: 'Says what publishing the drafts would write, reaching the repository with the token a publish would use; writes nothing.',
  },
  {
    kind: 'action',
    address: 'app/projects/publish-actions.ts#publishAction',
    who: 'editor',
    note: 'Publishes the drafts as one commit on the project’s branch, or says why not; a contributor’s is not found.',
  },
  {
    kind: 'action',
    address: 'app/projects/publish-actions.ts#resolveConflictAction',
    who: 'editor',
    note: 'Moves a draft onto the file that changed elsewhere, with the values chosen; writes nothing to the repository.',
  },
  {
    kind: 'action',
    address: 'app/projects/site-actions.ts#commitSiteAction',
    who: 'owner',
    note: 'Commits plainwrite.json to the project’s branch, against the file the page showed.',
  },
  {
    kind: 'action',
    address: 'app/projects/token-actions.ts#connectRepositoryAction',
    who: 'owner',
    note: 'Connects the repository with the owner’s token; another repository drops every member’s.',
  },
  {
    kind: 'action',
    address: 'app/projects/token-actions.ts#removeTokenAction',
    who: 'editor',
    note: 'Forgets the person’s own token for the project.',
  },
  {
    kind: 'action',
    address: 'app/projects/token-actions.ts#saveTokenAction',
    who: 'editor',
    note: 'Checks and keeps the person’s own token for the connected repository.',
  },
  {
    kind: 'action',
    address: 'app/projects/token-actions.ts#setSharingAction',
    who: 'owner',
    note: 'Lends the owner’s token to members who may publish, or takes it back.',
  },
  {
    kind: 'action',
    address: 'app/security/actions.ts#endSessionAction',
    who: 'signed-in',
    note: 'Ends one of the person’s own sessions; another’s is not found.',
  },
  {
    kind: 'action',
    address: 'app/security/actions.ts#endOtherSessionsAction',
    who: 'signed-in',
    note: 'Ends every session of the person’s but this one.',
  },
];
