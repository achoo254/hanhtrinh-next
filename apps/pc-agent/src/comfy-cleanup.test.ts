import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { OutputFile } from './comfy';
import { type CleanupDirs, INPUT_NAME, OUTPUT_NAME, cleanupJobFiles, deleteFileIn, resolveCleanupDirs } from './comfy-cleanup';

const JOB_INPUT = 'hanhtrinh-3f2b6c1e-8a4d-4e7b-9c0f-1a2b3c4d5e6f-1.png';
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((r) => rm(r, { recursive: true, force: true })));
});

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'pc-agent-cleanup-'));
  roots.push(root);
  return root;
}

/** A ComfyUI-like tree with the given files in output/artgen and input. */
async function tree(outputs: string[], inputs: string[]): Promise<CleanupDirs> {
  const root = await tempRoot();
  const outputDir = path.join(root, 'output', 'artgen');
  const inputDir = path.join(root, 'input');
  await mkdir(outputDir, { recursive: true });
  await mkdir(inputDir, { recursive: true });
  for (const name of outputs) await writeFile(path.join(outputDir, name), 'x');
  for (const name of inputs) await writeFile(path.join(inputDir, name), 'x');
  return { outputDir, inputDir };
}

const out = (filename: string, subfolder = 'artgen'): OutputFile => ({ filename, subfolder, type: 'output' });

describe('resolveCleanupDirs', () => {
  it('accepts existing output/artgen and input folders given by env', async () => {
    const dirs = await tree([], []);
    const result = await resolveCleanupDirs({ COMFY_OUTPUT_DIR: dirs.outputDir, COMFY_INPUT_DIR: dirs.inputDir });
    expect(result).toEqual({ ok: true, dirs });
  });

  it.each([
    ['empty output', { COMFY_OUTPUT_DIR: '', COMFY_INPUT_DIR: 'IN' }, 'rỗng'],
    ['blank input', { COMFY_OUTPUT_DIR: 'OUT', COMFY_INPUT_DIR: '   ' }, 'rỗng'],
    ['relative output', { COMFY_OUTPUT_DIR: path.join('output', 'artgen'), COMFY_INPUT_DIR: 'IN' }, 'tuyệt đối'],
    ['output not ending in output/artgen', { COMFY_OUTPUT_DIR: 'ROOT/output', COMFY_INPUT_DIR: 'IN' }, 'kết thúc'],
    ['input not ending in input', { COMFY_OUTPUT_DIR: 'OUT', COMFY_INPUT_DIR: 'ROOT/output' }, 'kết thúc'],
    ['missing output folder', { COMFY_OUTPUT_DIR: 'ROOT/gone/output/artgen', COMFY_INPUT_DIR: 'IN' }, 'không đọc được'],
  ])('turns cleanup off for %s', async (_label, raw, reason) => {
    const dirs = await tree([], []);
    const root = path.dirname(path.dirname(dirs.outputDir));
    const fill = (v: string): string => (v === 'OUT' ? dirs.outputDir : v === 'IN' ? dirs.inputDir : v.replace('ROOT', root));
    const result = await resolveCleanupDirs({ COMFY_OUTPUT_DIR: fill(raw.COMFY_OUTPUT_DIR), COMFY_INPUT_DIR: fill(raw.COMFY_INPUT_DIR) });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain(reason);
  });

  it('turns cleanup off when the folder is a file', async () => {
    const root = await tempRoot();
    await mkdir(path.join(root, 'output'), { recursive: true });
    await writeFile(path.join(root, 'output', 'artgen'), 'x');
    await mkdir(path.join(root, 'input'));
    const result = await resolveCleanupDirs({ COMFY_OUTPUT_DIR: path.join(root, 'output', 'artgen'), COMFY_INPUT_DIR: path.join(root, 'input') });
    expect(result).toEqual({ ok: false, reason: 'COMFY_OUTPUT_DIR không phải thư mục' });
  });

  it('turns cleanup off when the folder is a symlink or junction', async () => {
    const real = await tree([], []);
    const root = await tempRoot();
    await mkdir(path.join(root, 'output'));
    await symlink(real.outputDir, path.join(root, 'output', 'artgen'), 'junction');
    const result = await resolveCleanupDirs({ COMFY_OUTPUT_DIR: path.join(root, 'output', 'artgen'), COMFY_INPUT_DIR: real.inputDir });
    expect(result).toEqual({ ok: false, reason: 'COMFY_OUTPUT_DIR là symlink' });
  });
});

describe('deleteFileIn', () => {
  it.each(['', '../klein-edit_00001_.png', 'sub/klein-edit_00001_.png', 'sub\\klein-edit_00001_.png', 'C:klein-edit_00001_.png', 'klein-edit_00001_..png'])(
    'refuses the name %j',
    async (name) => {
      const dirs = await tree(['klein-edit_00001_.png'], []);
      expect(await deleteFileIn(dirs.outputDir, name, OUTPUT_NAME)).toBe(false);
      expect(await readdir(dirs.outputDir)).toEqual(['klein-edit_00001_.png']);
    },
  );

  it.each(['other_00001_.png', 'klein-edit_0001_.png', 'klein-edit_00001_.gif', 'klein-edit_00001_.png.bak'])(
    'refuses an output name outside the agent pattern: %s',
    async (name) => {
      const dirs = await tree([name], []);
      expect(await deleteFileIn(dirs.outputDir, name, OUTPUT_NAME)).toBe(false);
      expect(await readdir(dirs.outputDir)).toEqual([name]);
    },
  );

  it('matches the input names the agent uploads and the clash form ComfyUI can answer with', () => {
    expect(INPUT_NAME.test(JOB_INPUT)).toBe(true);
    expect(INPUT_NAME.test('hanhtrinh-3f2b6c1e-8a4d-4e7b-9c0f-1a2b3c4d5e6f-12 (1).jpeg')).toBe(true);
    expect(INPUT_NAME.test('tieude-3f2b6c1e-8a4d-4e7b-9c0f-1a2b3c4d5e6f-1.png')).toBe(true);
    expect(INPUT_NAME.test('hanhtrinh-job-1-1.png')).toBe(false);
    expect(INPUT_NAME.test('portrait.png')).toBe(false);
  });

  it('refuses a directory with a matching name', async () => {
    const dirs = await tree([], []);
    await mkdir(path.join(dirs.outputDir, 'wan_00001_.mp4'));
    expect(await deleteFileIn(dirs.outputDir, 'wan_00001_.mp4', OUTPUT_NAME)).toBe(false);
    expect(await readdir(dirs.outputDir)).toEqual(['wan_00001_.mp4']);
  });

  it('refuses a symlink with a matching name and keeps its target', async (ctx) => {
    const dirs = await tree([], ['target.png']);
    try {
      await symlink(path.join(dirs.inputDir, 'target.png'), path.join(dirs.outputDir, 'klein-edit_00002_.png'), 'file');
    } catch (err) {
      // Windows without Developer Mode or admin rights cannot create file symlinks.
      if (typeof err === 'object' && err !== null && 'code' in err && err.code === 'EPERM') ctx.skip();
      throw err;
    }
    expect(await deleteFileIn(dirs.outputDir, 'klein-edit_00002_.png', OUTPUT_NAME)).toBe(false);
    expect(await readdir(dirs.outputDir)).toEqual(['klein-edit_00002_.png']);
    expect(await readdir(dirs.inputDir)).toEqual(['target.png']);
  });

  it('returns false for a file that is already gone', async () => {
    const dirs = await tree([], []);
    expect(await deleteFileIn(dirs.outputDir, 'wan_00009_.mp4', OUTPUT_NAME)).toBe(false);
  });
});

describe('cleanupJobFiles', () => {
  it('deletes only the listed artgen outputs and the bare uploaded input', async () => {
    const dirs = await tree(['klein-edit_00627_.png', 'klein-edit_00001_.png'], [JOB_INPUT, 'other.png']);
    await cleanupJobFiles(dirs, { name: JOB_INPUT, subfolder: '' }, [out('klein-edit_00627_.png')]);
    expect(await readdir(dirs.outputDir)).toEqual(['klein-edit_00001_.png']);
    expect(await readdir(dirs.inputDir)).toEqual(['other.png']);
  });

  it('leaves outputs of another subfolder or type and an input inside a subfolder', async () => {
    const dirs = await tree(['wan_00001_.mp4', 'wan_00002_.mp4'], [JOB_INPUT]);
    await cleanupJobFiles(dirs, { name: JOB_INPUT, subfolder: 'hanhtrinh' }, [
      out('wan_00001_.mp4', ''),
      out('wan_00001_.mp4', 'artgen/sub'),
      { filename: 'wan_00002_.mp4', subfolder: 'artgen', type: 'temp' },
    ]);
    expect((await readdir(dirs.outputDir)).sort()).toEqual(['wan_00001_.mp4', 'wan_00002_.mp4']);
    expect(await readdir(dirs.inputDir)).toEqual([JOB_INPUT]);
  });
});
