/**
 * Skills as chips in three bands (deep expertise 4–5, proficient 3, foundations 1–2) so a visitor sees the strengths
 * first, each chip with five small pips and its level for screen readers; certifications as a grid of cards. In print
 * both fall back to plain lines (styles/cv.css).
 */
import type { ReactNode } from 'react';
import type { PublicCv } from '../career/public-cv-types';
import { formatDate } from '../career/format-date';
import { useI18n, type MessageKey } from '../i18n';

type Skill = NonNullable<PublicCv['skills']>[number];
type Certification = NonNullable<PublicCv['certifications']>[number];

const BANDS = [
  { key: 'expert', min: 4, max: 5 },
  { key: 'solid', min: 3, max: 3 },
  { key: 'basic', min: 1, max: 2 },
] as const;

const PIPS = [1, 2, 3, 4, 5] as const;

const levelKey = (level: number): MessageKey => `skills.level.${PIPS.find((p) => p === level) ?? 1}`;
const bandKey = (key: (typeof BANDS)[number]['key']): MessageKey => `publicCv.band.${key}`;

function SkillChip({ skill }: { readonly skill: Skill }): ReactNode {
  const { t } = useI18n();
  return (
    <li className="cv-chip">
      <span className="cv-chip-name">{skill.name}</span>
      <span className="cv-pips" aria-hidden="true">
        {PIPS.map((pip) => (
          <span key={pip} className={pip <= skill.level ? 'cv-pip cv-pip-on' : 'cv-pip'} />
        ))}
      </span>
      <span className="shell-sr-only">{t('skills.levelValue', { level: skill.level, name: t(levelKey(skill.level)) })}</span>
    </li>
  );
}

/** `skills` already in the viewer's language (localize-cv.ts): within a band they sort by the name shown. */
export function CvSkills({ skills }: { readonly skills: readonly Skill[] }): ReactNode {
  const { t, locale } = useI18n();
  const sorted = [...skills].sort((a, b) => b.level - a.level || a.name.localeCompare(b.name, locale));
  return (
    <div className="cv-bands">
      {BANDS.map((band) => {
        const inBand = sorted.filter((s) => s.level >= band.min && s.level <= band.max);
        if (inBand.length === 0) return null;
        return (
          <div key={band.key} className="cv-band" data-id={`public-cv-band-${band.key}`}>
            <h3 className="cv-band-title">{t(bandKey(band.key))}</h3>
            <ul className="cv-chips">
              {inBand.map((skill, index) => (
                <SkillChip key={`${skill.name}-${index}`} skill={skill} />
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

export function CvCertifications({ certifications }: { readonly certifications: readonly Certification[] }): ReactNode {
  const { locale } = useI18n();
  const sorted = [...certifications].sort((a, b) => (b.issuedOn ?? '').localeCompare(a.issuedOn ?? ''));
  return (
    <ul className="cv-certs">
      {sorted.map((c, index) => (
        <li key={`${c.name}-${index}`} className="cv-cert">
          <b className="cv-cert-name">{c.name}</b>
          {c.issuer ? <span className="cv-cert-issuer">{c.issuer}</span> : null}
          {c.issuedOn ? <span className="cv-mono cv-cert-date">{formatDate(c.issuedOn, locale)}</span> : null}
        </li>
      ))}
    </ul>
  );
}
