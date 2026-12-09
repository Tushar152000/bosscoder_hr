/**
 * Official social pages — the same links as the bosscoder-online website footer
 * (website/core/constants/data/social_media.ts). Update both together.
 */
export type SocialNetwork = 'linkedin' | 'youtube' | 'instagram' | 'quora';

export interface SocialLink {
  network: SocialNetwork;
  label: string;
  href: string;
}

export const BOSSCODER_SOCIALS: SocialLink[] = [
  { network: 'linkedin', label: 'LinkedIn', href: 'https://www.linkedin.com/company/bosscoderacademy/' },
  { network: 'youtube', label: 'YouTube', href: 'https://www.youtube.com/channel/UCuEoKDoI48CGLKzBy77-6Hg' },
  { network: 'instagram', label: 'Instagram', href: 'https://www.instagram.com/bosscoderacademy/' },
  { network: 'quora', label: 'Quora', href: 'https://www.quora.com/What-is-your-review-of-Bosscoder-Academy' },
];

export const BST_SOCIALS: SocialLink[] = [
  { network: 'linkedin', label: 'LinkedIn', href: 'https://www.linkedin.com/company/bosscoder-school-of-technology/' },
  { network: 'youtube', label: 'YouTube', href: 'https://www.youtube.com/@BosscoderSchoolofTechnology' },
  { network: 'instagram', label: 'Instagram', href: 'https://www.instagram.com/bosscoder_school_of_technology/' },
];
