// P454: 찾은 대응(설정 › 원격 기계 행의 "찾기")에 쓰는 이 PC 쪽 읽기. 관리자 없이 되는 길만 쓴다
//   listShares()  이 PC SMB 공유 [{ name, path }](PowerShell Get-SmbShare, 읽기만). 못 읽으면 빈 목록
//   localHosts()  이 PC 주소·이름(원격 마운트의 서버가 이 PC인지 맞춘다)
import os from 'node:os';
import { execFile } from 'node:child_process';

const PS = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-SmbShare | Select-Object Name,Path | ConvertTo-Json -Compress";
export function parseShares(text) {
  let v;
  try { v = JSON.parse(String(text || '').trim() || '[]'); } catch { return []; }
  return (Array.isArray(v) ? v : [v]).filter((x) => x && x.Name && x.Path).map((x) => ({ name: String(x.Name), path: String(x.Path) }));
}
export function listShares({ timeoutMs = 15000 } = {}) {
  if (process.platform !== 'win32') return Promise.resolve([]);
  return new Promise((res) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS], { encoding: 'utf8', windowsHide: true, timeout: timeoutMs }, (err, out) => res(err ? [] : parseShares(out))));
}
export function localHosts() {
  const out = new Set();
  try { const h = os.hostname(); if (h) { out.add(h.toLowerCase()); out.add(h.toLowerCase().split('.')[0]); } } catch {}
  try { for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a && a.address && !a.internal) out.add(String(a.address).toLowerCase()); } catch {}
  return [...out];
}
