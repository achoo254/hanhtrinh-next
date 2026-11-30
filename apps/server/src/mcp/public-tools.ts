/** The public CV tool: the link to share and the link of the printable (PDF) version, once the person made it public. */
import { z } from 'zod';
import { getOrCreateProfile } from '../career/profile-repository';
import { approvedSlug } from '../public/cv-review';
import { defineTool, READ_ONLY, type McpTool } from './tool-kit';

const getPublicCvLink = defineTool({
  name: 'get_public_cv_link',
  title: 'Link of the public CV',
  description:
    'The address of the person\'s public CV page and of its printable version (open it and print to PDF), with whether anyone can open it (enabled), whether its owner approved a CV for this address (approved), and which sections are switched on. ' +
    'Income, salary, roadmap and journal are never on it. When it is off, tell the person to review and approve it, then turn it on, on the web (Profile → Public CV); no tool can do either.',
  scope: 'read',
  annotations: READ_ONLY,
  input: z.strictObject({}),
  async run({ career, publicUrl }) {
    const profile = await getOrCreateProfile(career);
    const approved = (await approvedSlug(career.db, career.accountId)) === profile.slug;
    const url = `${publicUrl}/@${profile.slug}`;
    return {
      enabled: profile.cvPublic && approved,
      approved,
      url,
      printUrl: `${url}?print=1`,
      sections: {
        bio: profile.showBio,
        positions: profile.showPositions,
        achievements: profile.showAchievements,
        skills: profile.showSkills,
        certifications: profile.showCertifications,
        pictures: profile.showArt,
      },
      theme: profile.cvTheme,
      indexable: profile.cvIndexable,
    };
  },
});

export const PUBLIC_TOOLS: readonly McpTool[] = [getPublicCvLink];
