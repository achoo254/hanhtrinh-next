/**
 * The submit cycle shared by every form: client checks first (field errors, nothing sent), then the call, then the
 * server's refusal turned into words. A 400 naming a field of this form lands under that field (a nested path
 * such as "bioTranslations.en" when the form has a control of that name, else its top field); everything else
 * (rate limit, record cap, network) shows as the form's error.
 */
import { useCallback, useState } from 'react';
import { errorMessage, invalidField, invalidFieldPath } from '../career/api-error-message';
import { useI18n } from '../i18n';

export type FieldErrors = Readonly<Record<string, string>>;

export interface FormSubmit {
  readonly busy: boolean;
  readonly formError: string | null;
  readonly fieldErrors: FieldErrors;
  /** Shows `errors` when there are any; otherwise runs `action`, catching its refusal. Resolves true on success. */
  submit(errors: FieldErrors, action: () => Promise<void>): Promise<boolean>;
}

export function useFormSubmit(fields: readonly string[]): FormSubmit {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const fieldList = fields.join('\n');

  const submit = useCallback(
    async (errors: FieldErrors, action: () => Promise<void>): Promise<boolean> => {
      setFieldErrors(errors);
      if (Object.keys(errors).length > 0) {
        setFormError(t('error.checkFields'));
        return false;
      }
      setFormError(null);
      setBusy(true);
      try {
        await action();
        return true;
      } catch (error) {
        const known = fieldList.split('\n');
        const path = invalidFieldPath(error);
        const field = path !== null && known.includes(path) ? path : invalidField(error);
        if (field !== null && known.includes(field)) setFieldErrors({ [field]: t('error.fieldInvalid') });
        setFormError(errorMessage(error, t));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [t, fieldList],
  );
  return { busy, formError, fieldErrors, submit };
}

/** State of a form's controls, with a setter per field. */
export function useFormValues<T extends Record<string, string | boolean>>(initial: () => T): readonly [T, <K extends keyof T>(key: K) => (value: T[K]) => void] {
  const [values, setValues] = useState<T>(initial);
  const set = useCallback(
    <K extends keyof T>(key: K) =>
      (value: T[K]) =>
        setValues((current) => ({ ...current, [key]: value })),
    [],
  );
  return [values, set] as const;
}

/** Trimmed text, null when blank (clears an optional field). */
export const textOrNull = (value: string): string | null => (value.trim() === '' ? null : value.trim());
/** A date input's value, null when blank. */
export const dateOrNull = (value: string): string | null => (value === '' ? null : value);
