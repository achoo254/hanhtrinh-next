/**
 * Pieces the /work pages share: the tabs between the overview, the tasks and the follow-ups, how a duration reads, and
 * the badges that say an item is today's focus, blocked or late.
 */
import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import { formatDate } from '../career/format-date';
import { useI18n, type Locale, type MessageKey, type Translate } from '../i18n';
import type { WorkItem } from './work-items-api';
import { hoursAndMinutes } from './work-overview';

const TABS: readonly { readonly path: string; readonly label: MessageKey; readonly id: string }[] = [
  { path: '/work', label: 'work.tab.overview', id: 'work-tab-overview' },
  { path: '/work/items', label: 'work.tab.items', id: 'work-tab-items' },
  { path: '/work/follow-ups', label: 'work.tab.followUps', id: 'work-tab-follow-ups' },
];

export function WorkTabs(): ReactNode {
  const { t } = useI18n();
  return (
    <nav aria-label={t('work.tabs.label')}>
      <ul className="work-tabs" data-id="work-tabs">
        {TABS.map((tab) => (
          <li key={tab.path}>
            <NavLink to={tab.path} end className="work-tab" data-id={tab.id}>
              {t(tab.label)}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** "2 giờ 15 phút", "45 phút", "3 giờ". */
export function formatDuration(totalMinutes: number, t: Translate): string {
  const { hours, minutes } = hoursAndMinutes(totalMinutes);
  const parts = [hours > 0 ? t('work.hours', { count: hours }) : null, minutes > 0 || hours === 0 ? t('work.minutes', { count: minutes }) : null];
  return parts.filter((part): part is string => part !== null).join(' ');
}

/** How long ago an ISO timestamp was: "vừa xong", "5 phút trước", "2 giờ trước", "hôm qua", then the date after a week. */
export function formatAgo(timestamp: string, now: number, locale: Locale, t: Translate): string {
  const minutes = Math.floor((now - Date.parse(timestamp)) / 60_000);
  if (minutes < 1) return t('work.ov.justNow');
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  if (minutes < 60) return relative.format(-minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return relative.format(-hours, 'hour');
  const days = Math.floor(hours / 24);
  // Lower-cased: Vietnamese names some days with a capital ("Hôm qua"), and this reads inside a sentence.
  if (days < 7) return relative.format(-days, 'day').toLocaleLowerCase(locale);
  return formatDate(timestamp.slice(0, 10), locale);
}

/** Focus, blocked and late badges of an unfinished item. */
export function WorkBadges({ item, today }: { readonly item: WorkItem; readonly today: string }): ReactNode {
  const { t, locale } = useI18n();
  if (item.status === 'done') return null;
  const late = item.dueOn !== null && item.dueOn < today;
  if (item.focusOn !== today && item.blocker === null && !late) return null;
  return (
    <span className="work-badges">
      {item.focusOn === today ? (
        <span className="badge" data-id="work-badge-focus">
          {t('work.focusBadge')}
        </span>
      ) : null}
      {item.blocker !== null ? (
        <span className="badge badge-risk" data-id="work-badge-blocked">
          {t('work.blockedBadge')}
        </span>
      ) : null}
      {late && item.dueOn !== null ? (
        <span className="badge badge-warn" data-id="work-badge-late">
          {t('work.dueMeta', { date: formatDate(item.dueOn, locale) })}
        </span>
      ) : null}
    </span>
  );
}
