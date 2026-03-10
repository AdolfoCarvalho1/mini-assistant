import path from 'node:path';
import { spawn } from 'node:child_process';

export const runtime = 'nodejs';

function escapePowerShell(value: string) {
  return value.replace(/'/g, "''");
}

export async function POST() {
  const powershellPath = path.join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );

  const scriptPath = path.join(process.cwd(), 'scripts', 'stop-local.ps1');
  const launchCommand = `Start-Process -FilePath '${escapePowerShell(powershellPath)}' -ArgumentList @('-ExecutionPolicy','Bypass','-File','${escapePowerShell(scriptPath)}','-FromWeb') -WindowStyle Hidden`;

  const child = spawn(
    powershellPath,
    ['-NoProfile', '-NonInteractive', '-Command', launchCommand],
    {
      cwd: process.cwd(),
      stdio: 'ignore',
      windowsHide: true,
    },
  );

  child.unref();

  return Response.json({ ok: true });
}
