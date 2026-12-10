// Deletes the files a job left in ComfyUI: once its result is safely on the server, the outputs its own /history
// entry lists under output/artgen and the input image it uploaded; when it fails, the input image and the outputs its
// /history lists by then; when its lease is lost, the input image only. Safety first, because the folders are shared
// with other tools on the PC:
// - the folders are fixed absolute paths (an override is checked hard and turns cleanup off when wrong, never falls
//   back to another folder);
// - a file is deleted only when its exact name came from ComfyUI for this job and matches the agent's own naming;
// - only `unlink` of one regular file: no recursive delete, no glob, no path built from an unchecked value.
import { lstat, unlink } from 'node:fs/promises';
import path from 'node:path';
import type { OutputFile, UploadedImage } from './comfy';
import { describeError } from './http';
import { logError, logInfo } from './log';

export const DEFAULT_COMFY_OUTPUT_DIR = 'C:\\AI\\ComfyUI_windows_portable\\ComfyUI\\output\\artgen';
export const DEFAULT_COMFY_INPUT_DIR = 'C:\\AI\\ComfyUI_windows_portable\\ComfyUI\\input';

/** The subfolder of ComfyUI's output folder the agent's workflows save into (`filename_prefix: "artgen/…"`). */
const OUTPUT_SUBFOLDER = 'artgen';

/** Save-node names of workflows/klein-edit and workflows/wan-i2v: `<prefix>_<5-digit counter>_.<ext>`. */
export const OUTPUT_NAME = /^(klein-edit|wan)_\d{5}_\.(png|webp|jpg|mp4|webm)$/;

/**
 * `<server>-<job uuid>-<attempt>.<ext>` (server `hanhtrinh` or `tieude`), the name runJob uploads under. ComfyUI's /upload/image renames a clash to
 * `<stem> (<n>)<ext>` (server.py store_image_upload) only when `overwrite` is not set; the agent sends
 * `overwrite=true`, so the suffix should never appear, but it is the only other form ComfyUI can answer with.
 */
export const INPUT_NAME = /^(?:hanhtrinh|tieude)-[0-9a-f-]{36}-\d+(?: \(\d+\))?\.(png|jpe?g|webp)$/;

export interface CleanupDirs {
  /** Absolute, resolved path of ComfyUI's output/artgen folder. */
  outputDir: string;
  /** Absolute, resolved path of ComfyUI's input folder. */
  inputDir: string;
}

export type CleanupDirsResult = { ok: true; dirs: CleanupDirs } | { ok: false; reason: string };

/** Checks one folder: absolute, an existing real directory (not a symlink), ending in the expected segments. */
async function checkDir(key: string, raw: string, segments: readonly string[]): Promise<string | { reason: string }> {
  if (raw === '') return { reason: `${key} rỗng` };
  if (!path.isAbsolute(raw)) return { reason: `${key} không phải đường dẫn tuyệt đối` };
  const resolved = path.resolve(raw);
  const suffix = segments.map((s) => `${path.sep}${s}`).join('');
  if (!resolved.endsWith(suffix)) return { reason: `${key} phải kết thúc bằng ${suffix}` };
  try {
    const stat = await lstat(resolved);
    if (stat.isSymbolicLink()) return { reason: `${key} là symlink` };
    if (!stat.isDirectory()) return { reason: `${key} không phải thư mục` };
  } catch (err) {
    return { reason: `${key} không đọc được: ${describeError(err)}` };
  }
  return resolved;
}

/**
 * The two folders cleanup may touch: the fixed defaults, or `COMFY_OUTPUT_DIR` / `COMFY_INPUT_DIR` from the
 * environment (tests, another machine). Anything wrong turns cleanup off as a whole.
 */
export async function resolveCleanupDirs(env: NodeJS.ProcessEnv): Promise<CleanupDirsResult> {
  const rawOutput = env.COMFY_OUTPUT_DIR !== undefined ? env.COMFY_OUTPUT_DIR.trim() : DEFAULT_COMFY_OUTPUT_DIR;
  const rawInput = env.COMFY_INPUT_DIR !== undefined ? env.COMFY_INPUT_DIR.trim() : DEFAULT_COMFY_INPUT_DIR;
  const outputDir = await checkDir('COMFY_OUTPUT_DIR', rawOutput, ['output', OUTPUT_SUBFOLDER]);
  if (typeof outputDir !== 'string') return { ok: false, reason: outputDir.reason };
  const inputDir = await checkDir('COMFY_INPUT_DIR', rawInput, ['input']);
  if (typeof inputDir !== 'string') return { ok: false, reason: inputDir.reason };
  return { ok: true, dirs: { outputDir, inputDir } };
}

/** Why a file name is refused, or null when it is a bare name of the expected form. */
function refuseName(name: string, pattern: RegExp): string | null {
  if (name === '') return 'tên rỗng';
  if (path.basename(name) !== name || /[/\\:]/.test(name) || name.includes('..')) return 'tên chứa đường dẫn';
  if (!pattern.test(name)) return 'tên không khớp mẫu của agent';
  return null;
}

/**
 * Deletes `dir\name` when `name` is a bare name matching `pattern` and the path is one regular file directly in
 * `dir`. Returns whether it deleted; never throws (a failed delete is only logged).
 */
export async function deleteFileIn(dir: string, name: string, pattern: RegExp): Promise<boolean> {
  const refused = refuseName(name, pattern);
  if (refused !== null) {
    logError(`không xoá file trong ${dir}: ${refused} (${JSON.stringify(name)})`);
    return false;
  }
  const full = path.join(dir, name);
  if (!path.isAbsolute(full) || path.dirname(full) !== dir) {
    logError(`không xoá ${full}: không nằm ngay trong ${dir}`);
    return false;
  }
  try {
    const stat = await lstat(full);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      logError(`không xoá ${full}: không phải file thường`);
      return false;
    }
    await unlink(full);
  } catch (err) {
    logError(`không xoá được ${full}: ${describeError(err)}`);
    return false;
  }
  logInfo(`đã xoá ${full}`);
  return true;
}

/** Deletes the outputs a prompt's own /history entry listed, when they sit under output/artgen. Never throws. */
export async function cleanupOutputs(dirs: CleanupDirs, outputs: readonly OutputFile[]): Promise<void> {
  for (const file of outputs) {
    if (file.type !== 'output' || file.subfolder !== OUTPUT_SUBFOLDER) {
      logInfo(`không xoá output ${JSON.stringify(file.filename)}: thư mục con ${JSON.stringify(file.subfolder)} không phải ${OUTPUT_SUBFOLDER}`);
      continue;
    }
    await deleteFileIn(dirs.outputDir, file.filename, OUTPUT_NAME);
  }
}

/** Deletes the input image a job uploaded, under the name ComfyUI answered with. Never throws. */
export async function cleanupInput(dirs: CleanupDirs, input: UploadedImage): Promise<void> {
  if (input.subfolder !== '') {
    logInfo(`không xoá ảnh đầu vào ${JSON.stringify(input.name)}: nằm trong thư mục con ${JSON.stringify(input.subfolder)}`);
    return;
  }
  await deleteFileIn(dirs.inputDir, input.name, INPUT_NAME);
}

/**
 * After a successful result upload: deletes this prompt's own outputs under output/artgen and the input image this
 * job uploaded. Files elsewhere are left alone and logged. Never throws.
 */
export async function cleanupJobFiles(dirs: CleanupDirs, input: UploadedImage, outputs: readonly OutputFile[]): Promise<void> {
  await cleanupOutputs(dirs, outputs);
  await cleanupInput(dirs, input);
}
