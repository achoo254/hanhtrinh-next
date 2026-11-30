/**
 * Amounts are blurred until the person reveals them, and the choice lasts only for this browser tab's session
 * (sessionStorage): a new tab or a reopened browser starts hidden again. A hidden amount is also hidden from screen
 * readers: the blurred digits are aria-hidden and the accessible text says "hidden". Signing out forgets the choice, so
 * the next person in this tab starts hidden.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAccount } from '../account';
import { useI18n } from '../i18n';
import { formatMoney } from '../money';
import { mentionsMoney, splitAmounts } from '../money-text';

export const MONEY_VISIBLE_KEY = 'money-visible';

function storedVisible(): boolean {
  try {
    return window.sessionStorage.getItem(MONEY_VISIBLE_KEY) === '1';
  } catch {
    // Storage blocked (privacy mode): stay hidden.
    return false;
  }
}

interface MoneyVisibility {
  readonly visible: boolean;
  toggle(): void;
}

const MoneyVisibilityContext = createContext<MoneyVisibility | null>(null);

function forgetVisible(): void {
  try {
    window.sessionStorage.removeItem(MONEY_VISIBLE_KEY);
  } catch {
    // Storage blocked: nothing was remembered.
  }
}

export function MoneyVisibilityProvider({ children }: { readonly children: ReactNode }): ReactNode {
  const [visible, setVisible] = useState(storedVisible);
  const signedOut = useAccount().me?.signedIn === false;
  // Signed out: hide again, here and in the tab's storage.
  if (signedOut && visible) setVisible(false);
  useEffect(() => {
    if (signedOut) forgetVisible();
  }, [signedOut]);
  const toggle = useCallback(() => {
    setVisible((current) => {
      const next = !current;
      try {
        if (next) window.sessionStorage.setItem(MONEY_VISIBLE_KEY, '1');
        else forgetVisible();
      } catch {
        // Not remembered when storage is blocked; the toggle still works for this page.
      }
      return next;
    });
  }, []);
  const value = useMemo(() => ({ visible, toggle }), [visible, toggle]);
  return <MoneyVisibilityContext value={value}>{children}</MoneyVisibilityContext>;
}

export function useMoneyVisibility(): MoneyVisibility {
  const value = useContext(MoneyVisibilityContext);
  if (!value) throw new Error('useMoneyVisibility outside MoneyVisibilityProvider');
  return value;
}

/** An amount while hidden: drawn blurred (so the layout does not jump) but read as "hidden". */
function HiddenAmount({ text }: { readonly text: string }): ReactNode {
  const { t } = useI18n();
  return (
    <span className="money money-hidden" data-id="money-hidden">
      <span className="money-blur" aria-hidden="true">
        {text}
      </span>
      <span className="shell-sr-only">{t('money.hidden')}</span>
    </span>
  );
}

/**
 * Free text with its amounts hidden like `Money`, the words around them still readable. `context`: the whole text
 * this one is a piece of, when it is (see money-text.ts).
 */
export function TextWithAmounts({ text, context = text }: { readonly text: string; readonly context?: string }): ReactNode {
  const { visible } = useMoneyVisibility();
  if (visible) return text;
  return splitAmounts(text, mentionsMoney(context)).map((part, i) => (part.amount ? <HiddenAmount key={i} text={part.text} /> : part.text));
}

/**
 * One amount in VND. `value` null: "—", or "unreadable" when the server could not decrypt it.
 */
export function Money({ value, unreadable = false, short }: { readonly value: number | null; readonly unreadable?: boolean; readonly short?: string }): ReactNode {
  const { t } = useI18n();
  const { visible } = useMoneyVisibility();
  if (value === null) {
    return unreadable ? (
      <span className="money money-unreadable" data-id="money-unreadable">
        {t('money.unreadable')}
      </span>
    ) : (
      <span className="money">—</span>
    );
  }
  const text = short ?? `${formatMoney(value)} ₫`;
  if (visible) return <span className="money">{text}</span>;
  return <HiddenAmount text={text} />;
}

/** The reveal/hide switch; its label says what a press does. */
export function MoneyToggle(): ReactNode {
  const { t } = useI18n();
  const { visible, toggle } = useMoneyVisibility();
  return (
    <button type="button" className="shell-btn btn-secondary" onClick={toggle} data-id="money-toggle">
      {visible ? t('money.hide') : t('money.show')}
    </button>
  );
}
