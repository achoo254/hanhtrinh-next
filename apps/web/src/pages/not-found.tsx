import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useI18n } from '../i18n';

export function NotFound(): ReactNode {
  const { t } = useI18n();
  return (
    <section className="shell-card not-found" data-id="not-found">
      <p className="not-found-code" aria-hidden="true">
        404
      </p>
      <h1 className="shell-card-title">{t('notFound.title')}</h1>
      <Link className="shell-btn shell-btn-primary" to="/" data-id="not-found-home">
        {t('notFound.back')}
      </Link>
    </section>
  );
}
