import type { NoticeKind } from './raise';

/**
 * **What a notice says** (DESIGN.md §13.2), kept apart from the notice: a notice is stored by its kind and the project it is of, and said in
 * these words wherever it is shown (Plainwrite's bell, core's bell, mail), so that no words of anyone's, no entry's content and no token are
 * ever stored or sent. `mail` says whether it is worth an email too, where there is mail; those that are not are for the bell alone, since a
 * contributor marking drafts ready would otherwise fill an editor's inbox. Pure.
 */
export interface Words {
  readonly title: string;
  readonly body: string;
  /** Where choosing it goes, from the app's own address. */
  readonly path: string;
  readonly mail: boolean;
}

export interface NoticeOf {
  readonly kind: NoticeKind;
  readonly project: { readonly id: string; readonly name: string } | undefined;
}

const enc = encodeURIComponent;

export function wordsFor({ kind, project }: NoticeOf): Words {
  const name = project?.name ?? 'a project';
  const to = (page: string) => (project ? `/projects/${enc(project.id)}${page}` : '/');
  switch (kind) {
    case 'token-expires-week':
      return {
        title: 'Your GitHub token ends in a week',
        body: `Your GitHub token for ${name} stops working in about a week. Make a new one and save it, so that you can go on publishing.`,
        path: to('/token'),
        mail: true,
      };
    case 'token-expires-day':
      return {
        title: 'Your GitHub token ends tomorrow',
        body: `Your GitHub token for ${name} stops working tomorrow. Save a new one to go on publishing.`,
        path: to('/token'),
        mail: true,
      };
    case 'token-refused':
      return {
        title: 'GitHub no longer accepts your token',
        body: `GitHub refused your token for ${name}, so it is not used. Save a new one.`,
        path: to('/token'),
        mail: true,
      };
    case 'sharing-off':
      return {
        title: 'The owner stopped sharing their GitHub token',
        body: `You now need a GitHub token of your own to publish ${name}.`,
        path: to('/token'),
        mail: true,
      };
    case 'owner-now':
      return {
        title: `You are now the owner of ${name}`,
        body: `${name} was handed over to you. Its settings are yours.`,
        path: to('/settings'),
        mail: true,
      };
    case 'owner-token-needed':
      return {
        title: `Give a GitHub token for ${name}`,
        body: `${name} is read with its owner's token, and you have none for it yet. Until you give one, nothing of it is read or published.`,
        path: to('/settings'),
        mail: true,
      };
    case 'draft-ready':
      return {
        title: `A draft is ready for review in ${name}`,
        body: `Someone marked a draft of ${name} ready for an editor to look at.`,
        path: to('/drafts'),
        mail: false,
      };
    case 'build-failed':
      return {
        title: `The build of ${name} failed`,
        body: `The host reported a failed build for what you published to ${name}. Its commit on GitHub says why.`,
        path: to('/history'),
        mail: true,
      };
  }
}
