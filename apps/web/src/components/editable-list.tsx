/**
 * A list of records with add, edit and delete in place: "Add" opens an empty form above the list, "Edit" swaps an
 * item for its form, "Delete" asks once inline (no browser dialog) before calling the API. Forms call `done` after a
 * successful save; the page reloads its data then.
 *
 * Focus follows the person: an opened form focuses its first field and closing it returns to the Edit or Add button
 * that opened it; Delete moves to the confirm button (the question is announced politely), Cancel back to Delete, and
 * after a deletion focus lands on the next item's first action, or on Add when none is left after it.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { errorMessage } from '../career/api-error-message';
import { useI18n } from '../i18n';

export interface EditableListProps<T> {
  /** data-id prefix, e.g. "position": `position-add`, `position-item`, `position-edit`… */
  readonly name: string;
  readonly items: readonly T[];
  readonly keyOf: (item: T) => string;
  /** Short name of an item for the buttons' accessible names ("Edit <label>"). */
  readonly labelOf: (item: T) => string;
  readonly addLabel: string;
  readonly emptyText: string;
  readonly renderItem: (item: T) => ReactNode;
  /** `edit(key)` closes this form and opens the one of the item with that key (shown once that item is listed). */
  readonly renderForm: (item: T | null, done: () => void, edit: (key: string) => void) => ReactNode;
  readonly onDelete: (item: T) => Promise<void>;
  /** Shown under an item while it is not being edited (e.g. a job's achievements). */
  readonly renderExtra?: ((item: T) => ReactNode) | undefined;
  /** Heading level of nested lists stays the page's business; this only sets the list's class. */
  readonly nested?: boolean | undefined;
}

/**
 * Where focus goes after the next render: the Add button, a button of one item, or the first field of the open form.
 * Elements are found by `data-focus="<name>:<target>"` inside this list, so a nested list never answers for it.
 */
type FocusTarget = string;
const ADD: FocusTarget = 'add';
const FORM: FocusTarget = 'form';
const focusOf = (kind: 'edit' | 'delete' | 'confirm', key: string): FocusTarget => `${kind}:${key}`;

export function EditableList<T>(props: EditableListProps<T>): ReactNode {
  const { t } = useI18n();
  const [editing, setEditing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<{ readonly key: string; readonly message: string } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  /** Asked for by a handler: a new object each time, so the effect runs once per request, after the render it caused. */
  const [focusRequest, setFocusRequest] = useState<{ readonly target: FocusTarget } | null>(null);
  const focusOn = (target: FocusTarget): void => setFocusRequest({ target });
  const { name } = props;
  const focusId = (target: FocusTarget): string => `${name}:${target}`;

  useEffect(() => {
    if (focusRequest === null) return;
    const { target } = focusRequest;
    const element = root.current?.querySelector<HTMLElement>(`[data-focus="${name}:${target}"]`);
    (target === FORM ? element?.querySelector<HTMLElement>('input, select, textarea') : element)?.focus();
  }, [focusRequest, name]);

  const open = (key: string): void => {
    focusOn(FORM);
    setEditing(key);
    setConfirming(null);
  };
  const closeForm = (): void => {
    focusOn(editing === '' || editing === null ? ADD : focusOf('edit', editing));
    setEditing(null);
  };

  const remove = async (item: T, key: string): Promise<void> => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await props.onDelete(item);
      const keys = props.items.map(props.keyOf);
      const next = keys[keys.indexOf(key) + 1];
      focusOn(next === undefined ? ADD : focusOf('edit', next));
      setConfirming(null);
    } catch (error) {
      setDeleteError({ key, message: errorMessage(error, t) });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className={props.nested ? 'records records-nested' : 'records'} data-id={`${name}-list`} ref={root}>
      {editing === '' ? (
        <div className="shell-card editor" data-id={`${name}-new`} data-focus={focusId(FORM)}>
          {props.renderForm(null, closeForm, open)}
        </div>
      ) : (
        <div>
          <button
            type="button"
            className={props.nested ? 'shell-btn btn-secondary btn-small' : 'shell-btn shell-btn-primary'}
            onClick={() => open('')}
            data-focus={focusId(ADD)}
            data-id={`${name}-add`}
          >
            {props.addLabel}
          </button>
        </div>
      )}
      {props.items.length === 0 && editing !== '' ? (
        <p className="records-empty" data-id={`${name}-empty`}>
          {props.emptyText}
        </p>
      ) : null}
      {props.items.length > 0 ? (
        <ul className="record-list">
          {props.items.map((item) => {
            const key = props.keyOf(item);
            const label = props.labelOf(item);
            if (editing === key) {
              return (
                <li key={key} className="shell-card editor" data-id={`${name}-item`} data-focus={focusId(FORM)}>
                  {props.renderForm(item, closeForm, open)}
                </li>
              );
            }
            return (
              <li key={key} className={props.nested ? 'record record-nested' : 'shell-card record'} data-id={`${name}-item`}>
                <div className="record-main">
                  <div className="record-body">{props.renderItem(item)}</div>
                  <div className="record-actions">
                    {confirming === key ? (
                      <>
                        <span className="record-confirm" role="status" aria-live="polite" data-id={`${name}-delete-question`}>
                          {t('common.confirmDelete')}
                        </span>
                        <button
                          type="button"
                          className="shell-btn btn-danger btn-small"
                          onClick={() => void remove(item, key)}
                          disabled={deleting}
                          aria-busy={deleting}
                          data-focus={focusId(focusOf('confirm', key))}
                          data-id={`${name}-delete-confirm`}
                        >
                          {t('common.delete')}
                        </button>
                        <button
                          type="button"
                          className="shell-btn btn-secondary btn-small"
                          onClick={() => {
                            focusOn(focusOf('delete', key));
                            setConfirming(null);
                          }}
                          data-id={`${name}-delete-cancel`}
                        >
                          {t('common.cancel')}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="shell-btn btn-secondary btn-small"
                          onClick={() => open(key)}
                          data-focus={focusId(focusOf('edit', key))}
                          aria-label={t('common.editNamed', { name: label })}
                          data-id={`${name}-edit`}
                        >
                          {t('common.edit')}
                        </button>
                        <button
                          type="button"
                          className="shell-btn btn-secondary btn-small"
                          onClick={() => {
                            focusOn(focusOf('confirm', key));
                            setConfirming(key);
                            setDeleteError(null);
                          }}
                          data-focus={focusId(focusOf('delete', key))}
                          aria-label={t('common.deleteNamed', { name: label })}
                          data-id={`${name}-delete`}
                        >
                          {t('common.delete')}
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {deleteError?.key === key ? (
                  <p className="form-error" role="alert" data-id={`${name}-delete-error`}>
                    {deleteError.message}
                  </p>
                ) : null}
                {props.renderExtra?.(item)}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
