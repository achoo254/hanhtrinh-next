// One line per event with an ISO time; the tray appends stdout and stderr to the agent log file.

export function logInfo(message: string): void {
  process.stdout.write(`${new Date().toISOString()} ${message}\n`);
}

export function logError(message: string): void {
  process.stderr.write(`${new Date().toISOString()} LỖI ${message}\n`);
}
