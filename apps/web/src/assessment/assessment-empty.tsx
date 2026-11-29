/**
 * /assessment before any assessment: what the feature does, that the AI sees no amount of money unless asked, and how
 * to run it (connect the AI, then the MCP prompt in Claude Code, with a copy button; `skill-review` for English).
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { brand } from '../brand';
import { CopyButton } from '../components/copy-button';
import { MCP_SERVER_NAME } from '../connect/tokens-api';
import { useI18n } from '../i18n';

/** The MCP prompts that write an assessment (docs/assessments.md). */
export const ASSESSMENT_PROMPT = 'danh-gia-nang-luc';
export const ASSESSMENT_PROMPT_EN = 'skill-review';

/** How Claude Code lists an MCP prompt in its slash menu. */
const slashCommand = (prompt: string): string => `/mcp__${MCP_SERVER_NAME}__${prompt}`;

export function AssessmentEmpty(): ReactNode {
  const { t } = useI18n();
  const app = brand.appName;
  return (
    <section className="shell-card editor assessment-empty" data-id="assessment-empty" aria-labelledby="assessment-empty-title">
      <h2 className="card-title" id="assessment-empty-title">
        {t('assessment.empty.title')}
      </h2>
      <p>{t('assessment.empty.what', { app })}</p>
      <p className="notice" data-id="assessment-empty-money">
        {t('assessment.empty.money')}
      </p>
      <h3 className="nested-title">{t('assessment.empty.howTitle')}</h3>
      <ol className="assessment-steps">
        <li>
          {t('assessment.empty.step1', { app })}{' '}
          <Link to="/connect-ai" data-id="assessment-connect-ai">
            {t('assessment.empty.step1Link')}
          </Link>
        </li>
        <li>
          <p className="record-line">{t('assessment.empty.step2', { command: slashCommand(ASSESSMENT_PROMPT) })}</p>
          <div className="prompt-row">
            <code className="prompt-text" data-id="assessment-prompt">
              {ASSESSMENT_PROMPT}
            </code>
            <CopyButton text={ASSESSMENT_PROMPT} label={t('assessment.copyPrompt')} id="copy-prompt" />
          </div>
          <p className="field-hint" data-id="assessment-prompt-en">
            {t('assessment.empty.english', { prompt: ASSESSMENT_PROMPT_EN })}
          </p>
        </li>
        <li>{t('assessment.empty.step3')}</li>
      </ol>
    </section>
  );
}
