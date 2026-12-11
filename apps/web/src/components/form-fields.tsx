/**
 * Labelled form controls. Each has a visible label, an optional hint and an error, both tied to the control with
 * aria-describedby; an error also sets aria-invalid. Ids derive from the form's id and the field name, so they are
 * unique on a page that shows several forms. Every control carries `data-id="<form>-<name>"`.
 */
import { useId, useState, type ReactNode } from 'react';
import { useMoneyVisibility } from '../career/money-visibility';
import { useI18n } from '../i18n';
import { formatMoney, parseMoney } from '../money';
import { mentionsMoney } from '../money-text';

interface FieldBase {
  /** The form's data-id prefix, e.g. "position-form". */
  readonly form: string;
  /** The field's name; matches the API field so a server error can land on it. */
  readonly name: string;
  readonly label: string;
  readonly hint?: string | undefined;
  readonly error?: string | undefined;
  readonly required?: boolean | undefined;
}

function useFieldIds(name: string): { readonly id: string; readonly hintId: string; readonly errorId: string } {
  const base = `${useId()}${name}`;
  return { id: base, hintId: `${base}-hint`, errorId: `${base}-error` };
}

function describedBy(
  field: { readonly hint?: string | undefined; readonly error?: string | undefined },
  ids: { readonly hintId: string; readonly errorId: string },
): string | undefined {
  const parts = [field.hint ? ids.hintId : null, field.error ? ids.errorId : null].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(' ') : undefined;
}

function FieldFrame({ props, ids, children }: { readonly props: FieldBase; readonly ids: ReturnType<typeof useFieldIds>; readonly children: ReactNode }): ReactNode {
  const { t } = useI18n();
  return (
    <div className="field" data-id={`${props.form}-${props.name}-field`}>
      <label className="field-label" htmlFor={ids.id}>
        {props.label}
        {props.required ? null : <span className="field-optional"> ({t('common.optional')})</span>}
      </label>
      {children}
      {props.hint ? (
        <p className="field-hint" id={ids.hintId}>
          {props.hint}
        </p>
      ) : null}
      {props.error ? (
        <p className="field-error" id={ids.errorId} data-id={`${props.form}-${props.name}-error`}>
          {props.error}
        </p>
      ) : null}
    </div>
  );
}

/** While amounts are hidden, a control that holds one is blurred, and clear only while it has focus (being typed in). */
function useBlurredAmounts(holdsAmount: boolean): { readonly className: string; readonly onFocus: () => void; readonly onBlur: () => void } {
  const { visible } = useMoneyVisibility();
  const [focused, setFocused] = useState(false);
  return {
    className: holdsAmount && !visible && !focused ? 'field-control money-blur' : 'field-control',
    onFocus: () => setFocused(true),
    onBlur: () => setFocused(false),
  };
}

type InputType = 'text' | 'date' | 'number' | 'password';

export function TextField(
  props: FieldBase & {
    readonly value: string;
    readonly onChange: (value: string) => void;
    readonly type?: InputType;
    readonly maxLength?: number;
    readonly min?: number;
    readonly max?: number;
    readonly autoComplete?: string;
    /** The id of a <datalist> of suggestions. */
    readonly list?: string;
    /** Free text that may mention amounts: blurred like them while it does. */
    readonly hideAmounts?: boolean;
  },
): ReactNode {
  const ids = useFieldIds(props.name);
  const blurred = useBlurredAmounts(props.hideAmounts === true && mentionsMoney(props.value));
  return (
    <FieldFrame props={props} ids={ids}>
      <input
        id={ids.id}
        name={props.name}
        {...blurred}
        type={props.type ?? 'text'}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        required={props.required}
        maxLength={props.maxLength}
        min={props.min}
        max={props.max}
        autoComplete={props.autoComplete ?? 'off'}
        list={props.list}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={describedBy(props, ids)}
        data-id={`${props.form}-${props.name}`}
      />
    </FieldFrame>
  );
}

export function TextAreaField(
  props: FieldBase & {
    readonly value: string;
    readonly onChange: (value: string) => void;
    readonly maxLength?: number;
    readonly rows?: number;
    /** Free text that may mention amounts: blurred like them while it does. */
    readonly hideAmounts?: boolean;
  },
): ReactNode {
  const ids = useFieldIds(props.name);
  const blurred = useBlurredAmounts(props.hideAmounts === true && mentionsMoney(props.value));
  return (
    <FieldFrame props={props} ids={ids}>
      <textarea
        id={ids.id}
        name={props.name}
        {...blurred}
        rows={props.rows ?? 3}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        required={props.required}
        maxLength={props.maxLength}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={describedBy(props, ids)}
        data-id={`${props.form}-${props.name}`}
      />
    </FieldFrame>
  );
}

export function SelectField(
  props: FieldBase & {
    readonly value: string;
    readonly onChange: (value: string) => void;
    readonly options: readonly { readonly value: string; readonly label: string }[];
  },
): ReactNode {
  const ids = useFieldIds(props.name);
  return (
    <FieldFrame props={props} ids={ids}>
      <select
        id={ids.id}
        name={props.name}
        className="field-control"
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        required={props.required}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={describedBy(props, ids)}
        data-id={`${props.form}-${props.name}`}
      >
        {props.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </FieldFrame>
  );
}

/**
 * A VND amount: accepts "35tr", "35 triệu", "1,2 tỷ", "500k" or digits, and rewrites a readable entry as
 * "35.000.000" when the field loses focus. Validation happens on submit (`parseMoney`). Pass `hint` (the accepted
 * forms, `money.hint`) on a lone field; a form with many amounts says it once instead. While amounts are hidden the
 * typed value is blurred like every other amount, and clear only while the field has focus (being typed in). The
 * value never goes into a title or an aria attribute.
 */
export function MoneyField(props: FieldBase & { readonly value: string; readonly onChange: (value: string) => void }): ReactNode {
  const ids = useFieldIds(props.name);
  const blurred = useBlurredAmounts(true);
  return (
    <FieldFrame props={props} ids={ids}>
      <span className="money-input">
        <input
          id={ids.id}
          name={props.name}
          {...blurred}
          type="text"
          inputMode="text"
          autoComplete="off"
          value={props.value}
          onChange={(event) => props.onChange(event.target.value)}
          onBlur={() => {
            blurred.onBlur();
            const parsed = parseMoney(props.value);
            if (parsed.ok && parsed.value !== null) props.onChange(formatMoney(parsed.value));
          }}
          required={props.required}
          aria-invalid={props.error ? true : undefined}
          aria-describedby={describedBy(props, ids)}
          data-id={`${props.form}-${props.name}`}
        />
        <span className="money-input-unit" aria-hidden="true">
          ₫
        </span>
      </span>
    </FieldFrame>
  );
}

export function CheckboxField(
  props: Omit<FieldBase, 'required'> & { readonly checked: boolean; readonly onChange: (checked: boolean) => void },
): ReactNode {
  const ids = useFieldIds(props.name);
  return (
    <div className="field field-check" data-id={`${props.form}-${props.name}-field`}>
      <input
        id={ids.id}
        name={props.name}
        type="checkbox"
        checked={props.checked}
        onChange={(event) => props.onChange(event.target.checked)}
        aria-describedby={describedBy(props, ids)}
        data-id={`${props.form}-${props.name}`}
      />
      <label className="field-label" htmlFor={ids.id}>
        {props.label}
      </label>
      {props.hint ? (
        <p className="field-hint" id={ids.hintId}>
          {props.hint}
        </p>
      ) : null}
    </div>
  );
}

/** Save and cancel, plus the form-level error (role=alert so it is announced). */
export function FormActions({
  form,
  busy,
  error,
  onCancel,
  saveLabel,
}: {
  readonly form: string;
  readonly busy: boolean;
  readonly error: string | null;
  readonly onCancel?: (() => void) | undefined;
  readonly saveLabel?: string | undefined;
}): ReactNode {
  const { t } = useI18n();
  return (
    <div className="form-actions">
      {error ? (
        <p className="form-error" role="alert" data-id={`${form}-error`}>
          {error}
        </p>
      ) : null}
      <div className="form-buttons">
        <button type="submit" className="shell-btn shell-btn-primary" aria-busy={busy} disabled={busy} data-id={`${form}-save`}>
          {busy ? t('common.saving') : (saveLabel ?? t('common.save'))}
        </button>
        {onCancel ? (
          <button type="button" className="shell-btn btn-secondary" onClick={onCancel} disabled={busy} data-id={`${form}-cancel`}>
            {t('common.cancel')}
          </button>
        ) : null}
      </div>
    </div>
  );
}
