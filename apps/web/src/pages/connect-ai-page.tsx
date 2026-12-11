/**
 * /connect-ai: personal tokens for the person's own AI. Make one (name, read or read and write), see it once with the
 * Claude Code command ready to copy, list the live ones (last four characters, access, last use) and revoke one after
 * an inline confirmation; set how time is logged from Claude Code sessions.
 */
import { useCallback, useState, type ReactNode } from 'react';
import { ApiError } from '../api';
import { errorMessage } from '../career/api-error-message';
import { useLoader } from '../career/use-loader';
import { CareerPage, LoadState } from '../components/career-page';
import { CopyButton } from '../components/copy-button';
import { CheckboxField, FormActions, SelectField, TextField } from '../components/form-fields';
import {
  createToken,
  listTokens,
  mcpAddCommand,
  revokeToken,
  TOKEN_LIFETIMES,
  TOKEN_SCOPES,
  type CreatedToken,
  type TokenInfo,
  type TokenLifetime,
  type TokenScope,
} from '../connect/tokens-api';
import { WorkSyncSettingsCard } from '../connect/work-sync-settings-card';
import { useI18n, type Locale, type Translate } from '../i18n';
import '../styles/connect-ai.css';

const NAME_MAX = 60;

/** A refusal of the token API in words; the token cap has its own sentence. */
function tokenError(error: unknown, t: Translate): string {
  if (error instanceof ApiError && error.code === 'too-many-tokens') {
    const limit = error.extra.limit;
    return t('connectAi.tooMany', { limit: typeof limit === 'number' ? limit : '' });
  }
  return errorMessage(error, t);
}

function formatMoment(iso: string, locale: Locale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function CreatedTokenCard({ created, onDone }: { readonly created: CreatedToken; readonly onDone: () => void }): ReactNode {
  const { t } = useI18n();
  const command = mcpAddCommand(window.location.origin, created.token);
  return (
    <section className="shell-card editor token-created" data-id="token-created" aria-labelledby="token-created-title">
      <h2 className="card-title" id="token-created-title">
        {t('connectAi.created.title', { name: created.info.name })}
      </h2>
      <p className="notice notice-warning" data-id="token-once">
        {t('connectAi.created.once')}
      </p>
      <div className="secret-block">
        <h3 className="secret-label">{t('connectAi.created.command')}</h3>
        <pre className="secret-text" data-id="token-command">
          <code>{command}</code>
        </pre>
        <p className="field-hint">{t('connectAi.created.commandHint')}</p>
        <CopyButton text={command} label={t('connectAi.copyCommand')} id="copy-command" />
      </div>
      <div className="secret-block">
        <h3 className="secret-label">{t('connectAi.created.token')}</h3>
        <pre className="secret-text" data-id="token-value">
          <code>{created.token}</code>
        </pre>
        <CopyButton text={created.token} label={t('connectAi.copyToken')} id="copy-token" />
      </div>
      <div>
        <button type="button" className="shell-btn shell-btn-primary" onClick={onDone} data-id="token-created-done">
          {t('connectAi.created.done')}
        </button>
      </div>
    </section>
  );
}

function CreateTokenForm({ onCreated }: { readonly onCreated: (created: CreatedToken) => void }): ReactNode {
  const { t } = useI18n();
  const form = 'token-form';
  const [name, setName] = useState('');
  const [scope, setScope] = useState<TokenScope>('read_write');
  // Amounts are private: a token sees them only when ticked here.
  const [money, setMoney] = useState(false);
  const [lifetime, setLifetime] = useState<TokenLifetime>('90');
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    const trimmed = name.trim();
    setNameError(trimmed === '' ? t('common.required') : undefined);
    setFormError(trimmed === '' ? t('error.checkFields') : null);
    if (trimmed === '') return;
    setBusy(true);
    try {
      const created = await createToken({ name: trimmed, scope, money, lifetime });
      setName('');
      onCreated(created);
    } catch (error) {
      setFormError(tokenError(error, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="shell-card editor record-form"
      data-id={form}
      aria-labelledby="token-form-title"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h2 className="card-title" id="token-form-title">
        {t('connectAi.create.title')}
      </h2>
      <div className="form-grid">
        <TextField form={form} name="name" label={t('connectAi.name')} hint={t('connectAi.nameHint')} value={name} onChange={setName} required maxLength={NAME_MAX} error={nameError} />
        <SelectField
          form={form}
          name="scope"
          label={t('connectAi.scope')}
          hint={t('connectAi.scopeHint')}
          value={scope}
          onChange={(value) => setScope(TOKEN_SCOPES.find((s) => s === value) ?? 'read_write')}
          required
          options={TOKEN_SCOPES.map((value) => ({ value, label: t(`connectAi.scope.${value}`) }))}
        />
        <SelectField
          form={form}
          name="lifetime"
          label={t('connectAi.lifetime')}
          hint={t('connectAi.lifetimeHint')}
          value={lifetime}
          onChange={(value) => setLifetime(TOKEN_LIFETIMES.find((l) => l === value) ?? '90')}
          required
          options={TOKEN_LIFETIMES.map((value) => ({ value, label: t(`connectAi.lifetime.${value}`) }))}
        />
        <CheckboxField form={form} name="money" label={t('connectAi.money')} hint={t('connectAi.moneyHint')} checked={money} onChange={setMoney} />
      </div>
      <FormActions form={form} busy={busy} error={formError} saveLabel={t('connectAi.create.submit')} />
    </form>
  );
}

function TokenItem({ token, onRevoked }: { readonly token: TokenInfo; readonly onRevoked: () => void }): ReactNode {
  const { t, locale } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const revoke = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await revokeToken(token.id);
      onRevoked();
    } catch (failure) {
      setError(tokenError(failure, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="shell-card record" data-id="token-item">
      <div className="record-main">
        <div className="record-body">
          <p className="record-title">
            {token.name} <span className={token.scope === 'read' ? 'badge badge-muted' : 'badge'}>{t(`connectAi.scope.${token.scope}`)}</span>
            {token.money ? (
              <>
                {' '}
                <span className="badge" data-id="token-money">
                  {t('connectAi.list.money')}
                </span>
              </>
            ) : null}
          </p>
          <p className="record-meta">
            <span data-id="token-ending">{t('connectAi.list.ending', { last4: token.last4 })}</span>
            <span>{t('connectAi.list.created', { date: formatMoment(token.createdAt, locale) })}</span>
            <span data-id="token-expires">
              {token.expiresAt === null ? t('connectAi.list.neverExpires') : t('connectAi.list.expires', { date: formatMoment(token.expiresAt, locale) })}
            </span>
            <span data-id="token-last-used">
              {token.lastUsedAt === null ? t('connectAi.list.neverUsed') : t('connectAi.list.lastUsed', { date: formatMoment(token.lastUsedAt, locale) })}
            </span>
          </p>
        </div>
        <div className="record-actions">
          {confirming ? (
            <>
              <span className="record-confirm">{t('connectAi.revokeConfirm')}</span>
              <button type="button" className="shell-btn btn-danger btn-small" onClick={() => void revoke()} disabled={busy} aria-busy={busy} data-id="token-revoke-confirm">
                {t('connectAi.revoke')}
              </button>
              <button type="button" className="shell-btn btn-secondary btn-small" onClick={() => setConfirming(false)} data-id="token-revoke-cancel">
                {t('common.cancel')}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="shell-btn btn-secondary btn-small"
              onClick={() => setConfirming(true)}
              aria-label={t('connectAi.revokeNamed', { name: token.name })}
              data-id="token-revoke"
            >
              {t('connectAi.revoke')}
            </button>
          )}
        </div>
      </div>
      {error ? (
        <p className="form-error" role="alert" data-id="token-revoke-error">
          {error}
        </p>
      ) : null}
    </li>
  );
}

export function ConnectAiPage(): ReactNode {
  const { t } = useI18n();
  const load = useCallback(() => listTokens(), []);
  const { loaded, reload } = useLoader(load);
  const [created, setCreated] = useState<CreatedToken | null>(null);

  return (
    <CareerPage id="connect-ai" title={t('connect.title')} lede={t('connectAi.lede')}>
      {created ? (
        <CreatedTokenCard created={created} onDone={() => setCreated(null)} />
      ) : (
        <CreateTokenForm
          onCreated={(made) => {
            setCreated(made);
            reload();
          }}
        />
      )}
      <section className="records" aria-labelledby="token-list-title" data-id="token-list">
        <h2 className="section-title" id="token-list-title">
          {t('connectAi.list.title')}
        </h2>
        {loaded.state !== 'ready' ? (
          <LoadState loaded={loaded} onRetry={reload} />
        ) : loaded.data.length === 0 ? (
          <p className="records-empty" data-id="token-list-empty">
            {t('connectAi.list.empty')}
          </p>
        ) : (
          <ul className="record-list">
            {loaded.data.map((token) => (
              <TokenItem key={token.id} token={token} onRevoked={reload} />
            ))}
          </ul>
        )}
      </section>
      <WorkSyncSettingsCard />
      <p className="page-lede">{t('connect.how')}</p>
    </CareerPage>
  );
}
