// 설정 › 연결 › 바깥 입구. 이 PC에서 도는 바깥 프로그램이 /entry로 판 세션을 읽고 글을 넣는 입구를 만들고 끈다.
//   목록은 이름·범위·켬·연결 수·마지막 사용과 최근 동사·오류 기록(entry.list, 토큰 없음). 토큰은 만들 때·새 토큰 때 응답으로 한 번만 오고 창 상태에만 잠깐 둔다.
//   만들기·끄기·지우기·새 토큰은 이 PC의 창만(entry.* pcOnly). 웹·휴대폰은 안내만 보인다.
import { useEffect, useState } from 'react';
import { api } from './api.js';
import { toast } from './store.js';
import { useT, errText, fmtDateTime } from './lib/i18n.js';
import { isWeb } from './web.js';

const GROUPS = ['read', 'send', 'answer', 'wake'];
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;

export function EntriesTab() {
  const t = useT();
  const [view, setView] = useState(null);
  const [wss, setWss] = useState([]);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(null); // 지우기 두 번 누름(입구 ID)
  const [open, setOpen] = useState(null); // 기록을 펼친 입구 ID
  const [shown, setShown] = useState(null); // { name, token, tokenPath } 한 번 보이는 토큰
  const [name, setName] = useState('');
  const [all, setAll] = useState(true);
  const [picked, setPicked] = useState([]);
  const [groups, setGroups] = useState(['read', 'send']);
  const [header, setHeader] = useState(true);
  const [tokenFile, setTokenFile] = useState(false);
  const load = () => api.call('entry.list', {}).then(setView).catch((e) => toast(t('entry.failed', { error: errText(e) }), 'error'));
  useEffect(() => {
    if (isWeb) return undefined;
    load();
    api.call('workspace.list', {}).then((r) => setWss(Array.isArray(r) ? r : (r && r.workspaces) || [])).catch(() => {}); // { workspaces, current }
    const off = api.on('entries.updated', (d) => setView((v) => (v ? { ...v, entries: d.entries } : v)));
    return () => { if (typeof off === 'function') off(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (isWeb) return <div className="mt-keys-note dim" data-role="entries-pc-only">{t('entry.pcOnly')}</div>;
  if (!view) return <div className="dim">{t('settings.loading')}</div>;
  const wsName = (k) => { const w = wss.find((x) => x.key === k); return w ? w.label || w.name : k; };
  const scopeText = (sc) => `${sc.workspaces === 'all' ? t('entry.allWs') : sc.workspaces.map(wsName).join(', ')}${t('entry.subs')} · ${sc.verbs.map((g) => t(`entry.groups.${g}`)).join(', ') || '-'}`;
  const run = async (fn, ok) => { setBusy(true); try { const r = await fn(); if (ok) ok(r); load(); return r; } catch (e) { toast(t('entry.failed', { error: errText(e) }), 'error'); return null; } finally { setBusy(false); } };
  const nm = name.trim();
  const nameBad = !!nm && !NAME_RE.test(nm);
  const create = () => run(() => api.call('entry.create', { name: nm, scope: { workspaces: all ? 'all' : picked, verbs: groups }, header, tokenFile }), (r) => {
    setShown({ name: r.entry.name, token: r.token, tokenPath: r.tokenPath || null }); setName(''); toast(t('entry.created', { name: r.entry.name }));
  });
  const toggle = (e) => run(() => api.call('entry.update', { entry: e.id, enabled: !e.enabled }), () => toast(t(e.enabled ? 'entry.disabled' : 'entry.enabled', { name: e.name })));
  const rotate = (e) => run(() => api.call('entry.rotate', { entry: e.id }), (r) => { setShown({ name: e.name, token: r.token, tokenPath: r.tokenPath || null }); toast(t('entry.rotated', { name: e.name })); });
  const remove = (e) => { if (sure !== e.id) { setSure(e.id); return; } setSure(null); run(() => api.call('entry.delete', { entry: e.id, confirm: true }), () => toast(t('entry.removed', { name: e.name }))); };
  const copy = async () => { try { await navigator.clipboard.writeText(shown.token); toast(t('entry.copied')); } catch (e) { toast(t('entry.failed', { error: errText(e) }), 'error'); } };
  const flip = (xs, x) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
  return (
    <div className="mt-keys mt-entries" data-role="entries-tab">
      {shown && (
        <div className="mt-entry-token" data-role="entry-token">
          <div className="mt-set-sub">{t('entry.tokenTitle', { name: shown.name })}</div>
          <code className="mono" data-field="entry-token-value">{shown.token}</code>
          <div className="mt-keys-note">{t('entry.tokenOnce')}</div>
          {shown.tokenPath && <div className="mt-keys-note dim mono" data-role="entry-token-path">{t('entry.tokenPath', { path: shown.tokenPath })}</div>}
          <div className="mt-keys-add-row">
            <button type="button" className="mt-btn small" data-action="entry-copy" onClick={copy}>{t('entry.copy')}</button>
            <button type="button" className="mt-btn small primary" data-action="entry-token-close" onClick={() => setShown(null)}>{t('entry.close')}</button>
          </div>
        </div>
      )}
      {view.entries.length ? (
        <table className="mt-keys-table" data-role="entries-list">
          <thead><tr><th>{t('entry.colName')}</th><th>{t('entry.colScope')}</th><th>{t('entry.colState')}</th><th>{t('entry.colUsed')}</th><th /></tr></thead>
          <tbody>
            {view.entries.map((e) => (
              <EntryRow key={e.id} e={e} t={t} busy={busy} sure={sure === e.id} open={open === e.id} scope={scopeText(e.scope)}
                onToggle={() => toggle(e)} onRotate={() => rotate(e)} onRemove={() => remove(e)} onLog={() => setOpen(open === e.id ? null : e.id)} />
            ))}
          </tbody>
        </table>
      ) : <div className="mt-keys-note dim" data-role="entries-empty">{t('entry.empty')}</div>}
      <div className="mt-keys-add" data-role="entry-add">
        <div className="mt-set-sub">{t('entry.addTitle')}</div>
        <div className="mt-keys-add-row">
          <input type="text" className="mt-set-text mono" data-field="entry-name" value={name} placeholder={t('entry.namePh')} spellCheck={false} autoComplete="off" maxLength={40} onChange={(e) => setName(e.target.value)} />
          <button type="button" className="mt-btn small primary" data-action="entry-create" disabled={busy || !nm || nameBad || (!all && !picked.length)} onClick={create}>{t('entry.create')}</button>
        </div>
        <div className="mt-entry-opts">
          <label><input type="radio" name="entry-ws" data-field="entry-ws-all" checked={all} onChange={() => setAll(true)} /> {t('entry.wsAll')}</label>
          <label><input type="radio" name="entry-ws" data-field="entry-ws-pick" checked={!all} onChange={() => setAll(false)} /> {t('entry.wsPick')}</label>
          {!all && (
            <div className="mt-entry-wss" data-role="entry-ws-list">
              {wss.map((w) => <label key={w.key}><input type="checkbox" data-ws={w.key} checked={picked.includes(w.key)} onChange={() => setPicked(flip(picked, w.key))} /> {w.label || w.name}</label>)}
            </div>
          )}
        </div>
        <div className="mt-entry-opts">
          {GROUPS.map((g) => <label key={g} title={t(`entry.groupHint.${g}`)}><input type="checkbox" data-group={g} checked={groups.includes(g)} onChange={() => setGroups(flip(groups, g))} /> {t(`entry.groups.${g}`)}</label>)}
        </div>
        <div className="mt-entry-opts">
          <label><input type="checkbox" data-field="entry-header" checked={header} onChange={() => setHeader(!header)} /> {t('entry.header')}</label>
          <label><input type="checkbox" data-field="entry-token-file" checked={tokenFile} onChange={() => setTokenFile(!tokenFile)} /> {t('entry.tokenFile')}</label>
        </div>
      </div>
      <div className="mt-keys-note dim" data-role="entry-how">{t('entry.how', { port: view.port, version: view.version })}</div>
    </div>
  );
}

function EntryRow({ e, t, busy, sure, open, scope, onToggle, onRotate, onRemove, onLog }) {
  return (
    <>
      <tr data-entry={e.name} data-enabled={e.enabled ? '1' : '0'}>
        <td className="mono">{e.name}</td>
        <td className="mt-keys-uses">{scope}</td>
        <td><span className={`mt-keys-state ${e.enabled ? 'saved' : 'none'}`}>{e.enabled ? t('entry.on') : t('entry.off')}</span>{e.connected ? <span className="dim"> · {t('entry.connected', { n: e.connected })}</span> : null}</td>
        <td className="dim">{e.lastUsedAt ? fmtDateTime(e.lastUsedAt, { dateStyle: 'short', timeStyle: 'short' }) : ''}</td>
        <td className="mt-keys-act">
          <button type="button" className="mt-btn small" data-action="entry-log" onClick={onLog}>{open ? t('entry.hideLog') : t('entry.log')}</button>
          <button type="button" className="mt-btn small" data-action="entry-toggle" disabled={busy} onClick={onToggle}>{e.enabled ? t('entry.disable') : t('entry.enable')}</button>
          <button type="button" className="mt-btn small" data-action="entry-rotate" disabled={busy} onClick={onRotate}>{t('entry.rotate')}</button>
          <button type="button" className={`mt-btn small danger${sure ? ' armed' : ''}`} data-action="entry-remove" disabled={busy} onClick={onRemove}>{sure ? t('entry.removeSure') : t('entry.remove')}</button>
        </td>
      </tr>
      {open && (
        <tr data-role="entry-log" data-entry={e.name}><td colSpan={5}>
          {(e.log || []).length ? (
            <ul className="mt-entry-log">{[...e.log].reverse().map((x, i) => <li key={i} className={x.error ? 'err' : ''}><span className="dim">{fmtDateTime(x.at, { timeStyle: 'medium' })}</span> <span className="mono">{x.what}</span>{x.detail ? <span className="dim"> {x.detail}</span> : null}{x.error ? <span className="warn"> {t('entry.logError', { code: x.error })}</span> : null}</li>)}</ul>
          ) : <span className="dim">{t('entry.noLog')}</span>}
        </td></tr>
      )}
    </>
  );
}
