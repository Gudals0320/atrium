#!/usr/bin/env node
// P444: 판이 런처의 "넣을 키"를 세션에 넣는 감싸개. 판(hc 터미널)이 이렇게 띄운다:
//   node atrium-keys-run.mjs --keys-dir <data>/keys --keys A,B -- <원래 argv...>
// 보관함 암호문(<keys-dir>/<이름>.bin, DPAPI 현재 사용자)을 PowerShell 한 번으로 풀어 자식 env에만 넣고 원래 명령을 띄운다.
//   값은 argv·파일·화면·로그에 남기지 않는다. 없는 키·못 푼 키는 빼고 띄운다(판이 띄울 때 없는 이름을 따로 알린다).
//   자식은 콘솔을 그대로 받는다(stdio inherit: TUI가 TTY를 본다). Ctrl+C·Ctrl+Break는 같은 콘솔의 모든 프로세스에 가므로
//   감싸개는 그것을 무시하고 자식이 끝나기를 기다린다. 종료 코드는 자식의 것 그대로.
//   .cmd·.bat은 hc와 같은 규칙(key-run.mjs batchCommandLine)으로 cmd.exe에 넘긴다.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { unprotectMany } from '../src/dpapi.mjs';
import { resolveCommand, isBatch, batchCommandLine } from '../src/key-run.mjs';

process.on('SIGINT', () => {});
process.on('SIGBREAK', () => {});
const fail = (msg, code = 1) => { try { process.stderr.write(`atrium-keys-run: ${msg}\n`); } catch {} process.exit(code); };

const all = process.argv.slice(2);
const sep = all.indexOf('--');
if (sep < 0 || sep === all.length - 1) fail('usage: atrium-keys-run --keys-dir <dir> --keys A,B -- <command> [args]', 2);
const head = all.slice(0, sep);
const argv = all.slice(sep + 1);
const opt = (f) => { const i = head.indexOf(f); return i >= 0 ? String(head[i + 1] || '') : ''; };
const dir = opt('--keys-dir');
const names = opt('--keys').split(',').filter((n) => /^[A-Z_][A-Z0-9_]{0,63}$/.test(n));

const env = { ...process.env };
if (dir && names.length) {
  const found = names.map((n) => { try { return [n, fs.readFileSync(path.join(dir, `${n}.bin`), 'utf8').trim()]; } catch { return [n, '']; } }).filter(([, b]) => b);
  if (found.length) {
    let vals = [];
    try { vals = await unprotectMany(found.map(([, b]) => b)); } catch (e) { process.stderr.write(`atrium-keys-run: could not decrypt keys (${e.code || 'error'}); starting without them\n`); }
    found.forEach(([n], i) => { const v = vals[i] && vals[i].trim(); if (v && !/[\r\n\0]/.test(v)) env[n] = v; });
  }
}

const exe = resolveCommand(argv[0], env);
if (!exe) fail(`command not found: ${argv[0]}`, 127);
let child;
try {
  if (isBatch(exe)) {
    const sysRoot = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
    const cmdExe = path.join(sysRoot, 'System32', 'cmd.exe');
    child = spawn(cmdExe, ['/e:ON', '/v:OFF', '/d', '/c', batchCommandLine(exe, argv.slice(1))], { stdio: 'inherit', env, windowsVerbatimArguments: true });
  } else child = spawn(exe, argv.slice(1), { stdio: 'inherit', env });
} catch (e) { fail(`${argv[0]}: ${e.code === 'bad_batch' ? e.message : e.code || 'spawn failed'}`); }
child.on('error', (e) => fail(`${argv[0]}: ${e.code || 'spawn failed'}`));
child.on('exit', (code, sig) => process.exit(code ?? (sig ? 1 : 0)));
