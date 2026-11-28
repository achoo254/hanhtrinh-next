/**
 * The app's design tokens: its light and dark colours in apps/web/src/styles/tokens.css, imported after the shared
 * tokens of @achoo254/app-shell (apps/web/src/main.tsx). The literal scan skips this one file; the contrast check
 * reads it.
 */
import { fileURLToPath } from "node:url";

export const TOKENS_FILE = fileURLToPath(new URL("../../apps/web/src/styles/tokens.css", import.meta.url));
