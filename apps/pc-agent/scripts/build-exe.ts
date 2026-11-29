// dist/hanhtrinh-agent.exe as a Node single executable application (SEA): the bundle as a blob injected into a copy
// of a Windows node.exe. Run after scripts/bundle.ts (`pnpm build:exe` does both).
//
//   pnpm --filter @hanhtrinh/pc-agent build:exe                       # on Windows: copies the running node.exe
//   pnpm --filter @hanhtrinh/pc-agent build:exe -- /path/to/node.exe  # any OS: a node.exe of the SAME version as
//                                                                     # the node running this script
// NODE_EXE=/path/to/node.exe works too. The blob format is tied to the Node version that writes it, so the node.exe
// and the node running the build must match exactly.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';

const SENTINEL_FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';
const BUNDLE = 'dist/hanhtrinh-agent.cjs';
const BLOB = 'dist/sea-prep.blob';
const OUTPUT = 'dist/hanhtrinh-agent.exe';

function fail(message: string): never {
  console.error(`build-exe: ${message}`);
  process.exit(1);
}

function targetNodeExe(): string {
  const given = process.argv.slice(2).find((arg) => arg !== '--') ?? process.env.NODE_EXE;
  if (given) return given;
  if (process.platform === 'win32') return process.execPath;
  return fail('not on Windows: pass the path to a Windows node.exe (argument or NODE_EXE)');
}

const nodeExe = targetNodeExe();
if (!existsSync(nodeExe)) fail(`${nodeExe} not found`);
if (!existsSync(BUNDLE)) fail(`${BUNDLE} missing, run scripts/bundle.ts first`);

const exeBytes = readFileSync(nodeExe);
if (exeBytes.subarray(0, 2).toString('latin1') !== 'MZ') fail(`${nodeExe} is not a Windows executable`);
// node.exe carries its version in the PE version resource (UTF-16) and in the binary text; warn when neither matches.
const version = process.versions.node;
if (!exeBytes.includes(Buffer.from(version, 'utf16le')) && !exeBytes.includes(Buffer.from(`v${version}`, 'latin1'))) {
  console.warn(`build-exe: could not confirm ${nodeExe} is Node ${version}; a different version will not start the blob`);
}

execFileSync(process.execPath, ['--experimental-sea-config', 'sea-config.json'], { stdio: 'inherit' });
rmSync(OUTPUT, { force: true });
copyFileSync(nodeExe, OUTPUT);
const postject = createRequire(import.meta.url).resolve('postject/dist/cli.js');
execFileSync(process.execPath, [postject, OUTPUT, 'NODE_SEA_BLOB', BLOB, '--sentinel-fuse', SENTINEL_FUSE, '--overwrite'], {
  stdio: 'inherit',
});
rmSync(BLOB, { force: true });
// The copy keeps node.exe's Authenticode signature, now invalid; Windows still runs it (unsigned-style warning only).
console.log(`build-exe: ${OUTPUT} (Node ${version})`);
