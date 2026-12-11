/**
 * The work overview as one self-contained HTML file to attach to a report: the same sections and figures as the /work
 * dashboard, no script, no outside resource. Every recorded text is escaped. Colours are the browser's system colours
 * (Canvas, CanvasText, GrayText, Mark) under a light colour scheme, so the file prints cleanly anywhere and carries
 * no colour of its own.
 */
import { formatDate } from '../career/format-date';
import type { Position } from '../career/career-types';
import type { Locale, Translate } from '../i18n';
import type { WorkItem } from './work-items-api';
import type { RiskItem, TimeShare, WorkOverview } from './work-overview';
import { STALLED_DAYS } from './work-overview';
import { formatDuration } from './work-ui';

const ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);

const STYLE = `
:root { color-scheme: light; }
* { box-sizing: border-box; }
body { margin: 0; background: Canvas; color: CanvasText; font: 0.9375rem/1.55 "Be Vietnam Pro", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
main { max-width: 60rem; margin: 0 auto; padding: 2.5rem 1.5rem 3rem; }
header { border-bottom: 2px solid CanvasText; padding-bottom: 1rem; margin-bottom: 1.5rem; }
h1 { margin: 0 0 0.25rem; font-size: 1.75rem; }
h2 { margin: 2rem 0 0.75rem; font-size: 1.125rem; border-bottom: 1px solid GrayText; padding-bottom: 0.25rem; }
p { margin: 0.25rem 0; }
.muted { color: GrayText; }
.stats { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 0.75rem; margin: 0; padding: 0; list-style: none; }
.stats li { border: 1px solid GrayText; border-radius: 0.5rem; padding: 0.625rem 0.75rem; }
.stats strong { display: block; font-size: 1.5rem; }
table { width: 100%; border-collapse: collapse; }
th, td { text-align: left; vertical-align: top; padding: 0.375rem 0.5rem; border-bottom: 1px solid color-mix(in srgb, GrayText 40%, Canvas); }
th { font-size: 0.8125rem; color: GrayText; }
td.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
ul.items { margin: 0; padding-left: 1.25rem; }
ul.items li { margin: 0.375rem 0; }
.tag { display: inline-block; margin-left: 0.375rem; padding: 0 0.375rem; border: 1px solid GrayText; border-radius: 0.25rem; font-size: 0.75rem; }
.tag.risk { background: Mark; color: MarkText; border-color: MarkText; }
footer { margin-top: 2.5rem; font-size: 0.8125rem; color: GrayText; }
@media print { main { padding: 0; } h2 { break-after: avoid; } tr, li { break-inside: avoid; } }
@media (max-width: 40rem) { .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
`;

interface ReportInput {
  readonly overview: WorkOverview;
  readonly positions: readonly Position[];
  readonly t: Translate;
  readonly locale: Locale;
}

export function workReportHtml({ overview, positions, t, locale }: ReportInput): string {
  const days = overview.range;
  const date = (iso: string): string => escapeHtml(formatDate(iso, locale));
  const text = (value: string | null, fallback: string): string => escapeHtml(value ?? fallback);
  const title = (item: WorkItem): string => text(item.title, t('work.unreadable'));
  const job = (id: string | null): string | null => {
    const p = id === null ? undefined : positions.find((x) => x.id === id);
    return p ? `${p.title}, ${p.company}` : null;
  };
  const meta = (item: WorkItem): string => {
    const parts = [item.project, job(item.positionId), item.dueOn ? t('work.dueMeta', { date: formatDate(item.dueOn, locale) }) : null].filter(
      (part): part is string => part !== null,
    );
    return parts.length > 0 ? ` <span class="muted">· ${escapeHtml(parts.join(' · '))}</span>` : '';
  };
  const itemLine = (item: WorkItem): string =>
    `<li><strong>${title(item)}</strong>${meta(item)}${item.blocker ? `<br><span class="muted">${escapeHtml(t('work.report.blocker', { text: item.blocker }))}</span>` : ''}</li>`;
  const list = (items: readonly WorkItem[], empty: string): string => (items.length === 0 ? `<p class="muted">${escapeHtml(empty)}</p>` : `<ul class="items">${items.map(itemLine).join('')}</ul>`);
  const riskTags = (risk: RiskItem): string =>
    risk.reasons
      .map((reason) => {
        const label =
          reason === 'blocked' ? t('work.risk.blocked') : reason === 'late' ? t('work.risk.late', { days: risk.daysLate ?? 0 }) : t('work.risk.stalled', { days: STALLED_DAYS });
        return `<span class="tag risk">${escapeHtml(label)}</span>`;
      })
      .join('');
  const shareTable = (heading: string, shares: readonly TimeShare[], none: string): string =>
    shares.length === 0
      ? ''
      : `<table><thead><tr><th>${escapeHtml(heading)}</th><th class="num">${escapeHtml(t('work.ov.range', { days }))}</th><th class="num">%</th></tr></thead><tbody>${shares
          .map((share) => `<tr><td>${text(share.label, none)}</td><td class="num">${escapeHtml(formatDuration(share.minutes, t))}</td><td class="num">${Math.round(share.share * 100)}%</td></tr>`)
          .join('')}</tbody></table>`;
  const { counts } = overview;
  const focus = overview.focus.length > 0 ? overview.focus : overview.suggestedFocus;

  const stat = (label: string, value: string): string => `<li><span class="muted">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></li>`;

  return `<!DOCTYPE html>
<html lang="${escapeHtml(locale)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(`${t('work.report.title')} ${overview.today}`)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<header>
<h1>${escapeHtml(t('work.report.title'))}</h1>
<p class="muted">${escapeHtml(t('work.report.generated', { date: formatDate(overview.today, locale) }))} · ${escapeHtml(
    t('work.report.period', { from: formatDate(overview.rangeStart, locale), to: formatDate(overview.today, locale) }),
  )}</p>
</header>
<ul class="stats">
${stat(t('work.stat.doing'), String(counts.doing))}
${stat(t('work.stat.focus'), String(counts.focus))}
${stat(t('work.stat.atRisk'), String(counts.atRisk))}
${stat(t('work.stat.followUps'), String(counts.openFollowUps))}
${stat(t('work.stat.time', { days }), formatDuration(overview.totalMinutes, t))}
</ul>

<h2>${escapeHtml(t('work.ov.projects'))}</h2>
${
  overview.projects.length === 0
    ? `<p class="muted">${escapeHtml(t('work.ov.projectsEmpty'))}</p>`
    : `<table><thead><tr><th>${escapeHtml(t('work.project'))}</th><th class="num">${escapeHtml(t('work.stat.doing'))}</th><th class="num">${escapeHtml(t('work.status.paused'))}</th><th class="num">${escapeHtml(t('work.stat.atRisk'))}</th><th class="num">${escapeHtml(t('work.ov.range', { days }))}</th></tr></thead><tbody>${overview.projects
        .map(
          (project) =>
            `<tr><td>${text(project.name, t('work.ov.noProject'))}</td><td class="num">${project.doing}</td><td class="num">${project.paused}</td><td class="num">${project.atRisk}</td><td class="num">${escapeHtml(formatDuration(project.minutes, t))}</td></tr>`,
        )
        .join('')}</tbody></table>`
}

<h2>${escapeHtml(t('work.ov.focus'))}</h2>
${overview.focus.length === 0 && focus.length > 0 ? `<p class="muted">${escapeHtml(t('work.ov.suggested'))}</p>` : ''}
${list(focus, t('work.ov.focusEmpty'))}

<h2>${escapeHtml(t('work.ov.inProgress'))}</h2>
${list(overview.inProgress, t('work.ov.inProgressEmpty'))}

<h2>${escapeHtml(t('work.ov.risk'))}</h2>
${
  overview.atRisk.length === 0
    ? `<p class="muted">${escapeHtml(t('work.ov.riskEmpty'))}</p>`
    : `<ul class="items">${overview.atRisk
        .map(
          (risk) =>
            `<li><strong>${title(risk.item)}</strong>${riskTags(risk)}${meta(risk.item)}${risk.item.blocker ? `<br><span class="muted">${escapeHtml(t('work.report.blocker', { text: risk.item.blocker }))}</span>` : ''}</li>`,
        )
        .join('')}</ul>`
}

<h2>${escapeHtml(t('work.ov.time'))} · ${escapeHtml(t('work.ov.range', { days }))}</h2>
${
  overview.totalMinutes === 0
    ? `<p class="muted">${escapeHtml(t('work.ov.timeEmpty', { days }))}</p>`
    : `<p>${escapeHtml(t('work.ov.total', { duration: formatDuration(overview.totalMinutes, t) }))}</p>
${shareTable(t('work.ov.byPosition'), overview.timeByPosition, t('work.ov.noPosition'))}
${shareTable(t('work.ov.byProject'), overview.timeByProject, t('work.ov.noProject'))}`
}

<h2>${escapeHtml(t('work.ov.followUps'))}</h2>
${
  overview.openFollowUps.length === 0
    ? `<p class="muted">${escapeHtml(t('work.ov.followUpsEmpty'))}</p>`
    : `<table><thead><tr><th>${escapeHtml(t('work.fu.kind'))}</th><th>${escapeHtml(t('work.fu.fieldTitle'))}</th><th>${escapeHtml(t('work.fu.happenedOn'))}</th><th>${escapeHtml(t('work.fu.dueOn'))}</th></tr></thead><tbody>${overview.openFollowUps
        .map(
          ({ followUp, overdue, itemTitle }) =>
            `<tr><td>${escapeHtml(t(`work.fu.kind.${followUp.kind}`))}</td><td>${text(followUp.title, t('work.fu.unreadable'))}${itemTitle ? `<br><span class="muted">${escapeHtml(itemTitle)}</span>` : ''}${followUp.note ? `<br><span class="muted">${escapeHtml(followUp.note)}</span>` : ''}</td><td>${date(followUp.happenedOn)}</td><td>${followUp.dueOn ? date(followUp.dueOn) : ''}${overdue ? `<span class="tag risk">${escapeHtml(t('work.ov.overdue'))}</span>` : ''}</td></tr>`,
        )
        .join('')}</tbody></table>`
}

<footer>${escapeHtml(t('work.report.footer'))}</footer>
</main>
</body>
</html>
`;
}

/** Saves the report as `bao-cao-cong-viec-<date>.html` through a temporary link. */
export function downloadHtml(html: string, fileName: string): void {
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
