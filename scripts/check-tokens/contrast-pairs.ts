/**
 * Catalogue of text/background pairs of the app's light and dark themes (apps/web/src/styles/tokens.css). Pairs
 * mirror how the shared shell (app-shell.css) and app.css combine the tokens: every text colour on every background
 * it is put on, the solid buttons, tinted notices and the UI borders.
 */

/** A colour reference: a token, or a token mixed into another (srgb). */
export type ColorRef =
	| string
	| { mix: string; percent: number; into: string; label: string };

export interface ContrastPair {
	fg: ColorRef;
	bg: ColorRef;
	kind: "text" | "ui";
}

/** Background tint of notices: `color-mix(in srgb, X 12%, surface)` (app.css .notice). */
function tint(token: string, percent = 12): ColorRef {
	return {
		mix: token,
		percent,
		into: "--c-surface",
		label: `${token}@${percent}%`,
	};
}

/** Every background text sits on: the page, cards, subtle panels. */
const BACKGROUNDS = ["--c-bg", "--c-surface", "--c-surface-subtle"];

/** Text colours allowed on any of them (links and the eyebrow use the primary). */
const TEXT_ON_ANY_BACKGROUND = ["--c-text", "--c-text-muted", "--c-primary"];

export const CONTRAST_PAIRS: readonly ContrastPair[] = [
	...TEXT_ON_ANY_BACKGROUND.flatMap((fg): ContrastPair[] =>
		BACKGROUNDS.map((bg): ContrastPair => ({ fg, bg, kind: "text" })),
	),
	{ fg: "--c-on-primary", bg: "--c-primary-solid", kind: "text" },
	{ fg: "--c-on-primary", bg: "--c-primary-solid-hover", kind: "text" },
	// Notice body text on its tint.
	{ fg: "--c-text", bg: tint("--c-warning"), kind: "text" },
	{ fg: "--c-text", bg: tint("--c-primary"), kind: "text" },
	// Field and card borders, icons, the focus colour.
	{ fg: "--c-border-strong", bg: "--c-surface", kind: "ui" },
	{ fg: "--c-border-strong", bg: "--c-surface-subtle", kind: "ui" },
	{ fg: "--c-icon-muted", bg: "--c-bg", kind: "ui" },
	{ fg: "--c-primary", bg: "--c-bg", kind: "ui" },
	{ fg: "--c-accent", bg: "--c-surface", kind: "ui" },
	// Form errors (field and form messages) on cards and the page.
	...BACKGROUNDS.map((bg): ContrastPair => ({ fg: "--c-error", bg, kind: "text" })),
	// Badges: primary text on its tint.
	{ fg: "--c-primary", bg: tint("--c-primary"), kind: "text" },
	// Income chart lines and points on the chart card.
	{ fg: "--c-primary", bg: "--c-surface", kind: "ui" },
	{ fg: "--c-chart-salary", bg: "--c-surface", kind: "ui" },
	{ fg: "--c-warning", bg: "--c-surface", kind: "ui" },
];
