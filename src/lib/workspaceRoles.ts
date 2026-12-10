/** Plain-language roles for the three creative workspaces. */
export const WORKSPACE_ROLES = {
  create: {
    title: 'Create',
    description: 'Raw photos, videos, characters, and talking clips.',
  },
  adStudio: {
    title: 'Ad Studio',
    description: 'Full ad campaigns (plan, copy, scenes, and video in one flow).',
  },
  visualEditor: {
    title: 'Visual Editor',
    description: 'Design, text overlays, timeline, and export polish.',
  },
} as const;

export type WorkspaceRoleId = keyof typeof WORKSPACE_ROLES;
