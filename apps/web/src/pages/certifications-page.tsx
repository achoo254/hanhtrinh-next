/** /certifications: certificates and certifications, each with its English and Chinese name and issuer for the public CV. */
import type { ReactNode } from 'react';
import { certificationsApi } from '../career/career-api';
import type { Certification } from '../career/career-types';
import { formatDate, isIsoDate } from '../career/format-date';
import { CERTIFICATION_TRANSLATED_FIELDS } from '../career/translations';
import { useLoader } from '../career/use-loader';
import { CareerPage, LoadState } from '../components/career-page';
import { EditableList } from '../components/editable-list';
import { FormActions, TextField } from '../components/form-fields';
import { TranslationFields, translationFieldNames, useTranslationDraft } from '../components/translation-fields';
import { dateOrNull, textOrNull, useFormSubmit, useFormValues } from '../components/use-form-submit';
import { useI18n } from '../i18n';
import { FormShell } from './records-pages';

function CertificationForm({ item, done, saved }: { readonly item: Certification | null; readonly done: () => void; readonly saved: () => void }): ReactNode {
  const { t } = useI18n();
  const form = 'certification-form';
  const [v, set] = useFormValues(() => ({ name: item?.name ?? '', issuer: item?.issuer ?? '', issuedOn: item?.issuedOn ?? '' }));
  const translations = useTranslationDraft(CERTIFICATION_TRANSLATED_FIELDS, item?.translations ?? null);
  const { busy, formError, fieldErrors, submit } = useFormSubmit(['name', 'issuer', 'issuedOn', ...translationFieldNames(CERTIFICATION_TRANSLATED_FIELDS)]);
  const onSubmit = async (): Promise<void> => {
    const errors: Record<string, string> = {};
    if (v.name.trim() === '') errors.name = t('common.required');
    if (v.issuedOn !== '' && !isIsoDate(v.issuedOn)) errors.issuedOn = t('error.dateInvalid');
    const body = { name: v.name.trim(), issuer: textOrNull(v.issuer), issuedOn: dateOrNull(v.issuedOn), translations: translations.input() };
    const ok = await submit(errors, async () => {
      if (item) await certificationsApi.update(item.id, body);
      else await certificationsApi.create(body);
    });
    if (ok) {
      saved();
      done();
    }
  };
  return (
    <FormShell form={form} onSubmit={onSubmit}>
      <div className="form-grid">
        <TextField form={form} name="name" label={t('certs.name')} value={v.name} onChange={set('name')} required maxLength={200} error={fieldErrors.name} />
        <TextField form={form} name="issuer" label={t('certs.issuer')} value={v.issuer} onChange={set('issuer')} maxLength={200} error={fieldErrors.issuer} />
        <TextField form={form} name="issuedOn" type="date" label={t('certs.issuedOn')} value={v.issuedOn} onChange={set('issuedOn')} error={fieldErrors.issuedOn} />
      </div>
      <TranslationFields
        form={form}
        state={translations}
        errors={fieldErrors}
        fields={[
          { field: 'name', label: t('certs.name'), maxLength: 200 },
          { field: 'issuer', label: t('certs.issuer'), maxLength: 200 },
        ]}
      />
      <FormActions form={form} busy={busy} error={formError} onCancel={done} />
    </FormShell>
  );
}

export function CertificationsPage(): ReactNode {
  const { t, locale } = useI18n();
  const { loaded, reload } = useLoader(certificationsApi.list);
  return (
    <CareerPage id="certifications" title={t('certs.title')} lede={t('certs.lede')}>
      {loaded.state === 'ready' ? (
        <EditableList<Certification>
          name="certification"
          items={loaded.data}
          keyOf={(c) => c.id}
          labelOf={(c) => c.name}
          addLabel={t('certs.add')}
          emptyText={t('certs.empty')}
          renderItem={(c) => (
            <>
              <h2 className="record-title">{c.name}</h2>
              {c.issuer || c.issuedOn ? <p className="record-meta">{[c.issuer, c.issuedOn ? formatDate(c.issuedOn, locale) : null].filter(Boolean).join(' · ')}</p> : null}
            </>
          )}
          renderForm={(c, done) => <CertificationForm item={c} done={done} saved={reload} />}
          onDelete={async (c) => {
            await certificationsApi.remove(c.id);
            reload();
          }}
        />
      ) : (
        <LoadState loaded={loaded} onRetry={reload} />
      )}
    </CareerPage>
  );
}
