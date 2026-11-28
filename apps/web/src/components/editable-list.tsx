/**
 * A list of records with add, edit and delete in place: "Add" opens an empty form above the list, "Edit" swaps an
 * item for its form, "Delete" asks once inline (no browser dialog) before calling the API. Forms call `done` after a
 * successful save; the page reloads its data then.
 */
import { useState, type ReactNode } from 'react';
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
  readonly renderForm: (item: T | null, done: () => void) => ReactNode;
  readonly onDelete: (item: T) => Promise<void>;
  /** Shown under an item while it is not being edited (e.g. a job's achievements). */
  readonly renderExtra?: ((item: T) => ReactNode) | undefined;
  /** Heading level of nested lists stays the page's business; this only sets the list's class. */
  readonly nested?: boolean | undefined;
}

export function EditableList<T>(props: EditableListProps<T>): ReactNode {
  const { t } = useI18n();
  const [editing, setEditing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<{ readonly key: string; readonly message: string } | null>(null);
  const { name } = props;
  const done = (): void => setEditing(null);

  const remove = async (item: T, key: string): Promise<void> => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await props.onDelete(item);
      setConfirming(null);
    } catch (error) {
      setDeleteError({ key, message: errorMessage(error, t) });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className={props.nested ? 'records records-nested' : 'records'} data-id={`${name}-list`}>
      {editing === '' ? (
        <div className="shell-card editor" data-id={`${name}-new`}>
          {props.renderForm(null, done)}
        </div>
      ) : (
        <div>
          <button type="button" className={props.nested ? 'shell-btn btn-secondary btn-small' : 'shell-btn shell-btn-primary'} onClick={() => setEditing('')} data-id={`${name}-add`}>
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
                <li key={key} className="shell-card editor" data-id={`${name}-item`}>
                  {props.renderForm(item, done)}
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
                        <span className="record-confirm">{t('common.confirmDelete')}</span>
                        <button
                          type="button"
                          className="shell-btn btn-danger btn-small"
                          onClick={() => void remove(item, key)}
                          disabled={deleting}
                          aria-busy={deleting}
                          data-id={`${name}-delete-confirm`}
                        >
                          {t('common.delete')}
                        </button>
                        <button type="button" className="shell-btn btn-secondary btn-small" onClick={() => setConfirming(null)} data-id={`${name}-delete-cancel`}>
                          {t('common.cancel')}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="shell-btn btn-secondary btn-small"
                          onClick={() => {
                            setEditing(key);
                            setConfirming(null);
                          }}
                          aria-label={t('common.editNamed', { name: label })}
                          data-id={`${name}-edit`}
                        >
                          {t('common.edit')}
                        </button>
                        <button
                          type="button"
                          className="shell-btn btn-secondary btn-small"
                          onClick={() => {
                            setConfirming(key);
                            setDeleteError(null);
                          }}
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
