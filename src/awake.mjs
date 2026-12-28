/*
 * Keeps the computer from going to sleep by itself while agents work or wait for quota: asked for by a small program
 * of the system, for as long as it runs. No setting of the computer is changed, the screen may still turn off, and it
 * ends with ACVX. Closing the lid, or sleep you choose yourself, still works.
 */
import { spawn } from 'node:child_process';

/** The program that asks, on this system; null: none known. `pid`: it ends when that one does. */
export function awakeCommand(platform, pid) {
  if (platform === 'win32') {
    return ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `$t = Add-Type -PassThru -Namespace Acvx -Name Awake -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'; if ($t::SetThreadExecutionState(2147483649) -eq 0) { exit 1 }; Wait-Process -Id ${pid} -ErrorAction SilentlyContinue`]];
  }
  if (platform === 'darwin') return ['/usr/bin/caffeinate', ['-i', '-w', String(pid)]];
  if (platform === 'linux') return ['systemd-inhibit', ['--what=sleep:idle', '--who=ACVX', '--why=Agents are working', '--mode=block', 'tail', `--pid=${pid}`, '-f', '/dev/null']];
  return null;
}

export function createAwake({ platform = process.platform, pid = process.pid, run = spawn } = {}) {
  let kid = null;
  let failed = 0; // it ended by itself: not tried for ever
  const end = () => {
    const k = kid; kid = null;
    if (!k) return;
    try { if (platform === 'linux' && k.pid) process.kill(-k.pid); else k.kill(); } catch { /* gone already */ }
  };
  return {
    /** Told again and again what is wanted; returns whether the system is being asked. */
    want(on) {
      if (!on) { failed = 0; end(); return false; }
      const cmd = awakeCommand(platform, pid);
      if (kid || !cmd || failed >= 3) return Boolean(kid);
      const k = run(cmd[0], cmd[1], { stdio: 'ignore', windowsHide: true, detached: platform === 'linux' });
      const over = () => { if (kid === k) { kid = null; failed += 1; } };
      k.on('error', over); k.on('exit', over);
      k.unref?.();
      kid = k;
      return true;
    },
    end,
  };
}
