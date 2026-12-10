// P454: 설정 › 원격 기계 행의 경로 대응. 이 PC 폴더 ↔ 그 기계의 폴더(읽기 전용 여부).
//   이 PC 부모가 --cwd 없이 띄운 원격 하위는 부모 폴더가 여기 걸리면 그 원격 폴더에서 뜨고, 원격 세션의 atrium me가 부모 폴더의 원격 경로를 보인다.
//   "찾기"는 그 기계의 SMB 마운트(서버가 이 PC)와 이 PC 공유를 맞춰 찾은 대응을 보이기만 하고, 사람이 행마다 더한다. 바꾸기는 이 PC 창에서만(휴대폰·웹은 읽기만)
import { useState } from 'react';
import { api } from './api.js';
import { toast } from './store.js';
import { isWeb } from './web.js';
import { localRootOk, remoteAbsOk, nextPaths, samePath } from './lib/machines.js';

const EMPTY = { local: '', remote: '', ro: false, orig: null };

export function MachinePaths({ m, t, busy, run }) {
  const [edit, setEdit] = useState(null); // { local, remote, ro, orig(고치는 행의 local) }
  const [found, setFound] = useState(null); // null | { pending } | { found: [...] }
  const paths = m.paths || [];
  const localBad = !!edit && !!edit.local.trim() && !localRootOk(edit.local);
  const remoteBad = !!edit && !!edit.remote.trim() && !remoteAbsOk(edit.remote.trim());
  const saveList = async (list, msg) => { await api.call('machines.paths', { name: m.name, paths: list }); toast(msg); };
  const save = () => run(async () => {
    let list = edit.orig ? nextPaths(paths, { local: edit.orig }, { drop: true }) : paths;
    list = nextPaths(list, edit);
    await saveList(list, t('p454.saved', { name: m.name })); setEdit(null);
  });
  const drop = (r) => run(() => saveList(nextPaths(paths, r, { drop: true }), t('p454.dropped', { local: r.local })));
  const addFound = (f) => run(async () => {
    await saveList(nextPaths(paths, f), t('p454.saved', { name: m.name }));
    setFound((x) => (x && x.found ? { ...x, found: x.found.map((y) => (y === f ? { ...y, added: true } : y)) } : x));
  });
  const find = () => run(async () => { setFound({ pending: true }); try { setFound(await api.call('machines.findPaths', { name: m.name })); } catch (e) { setFound(null); throw e; } });
  const has = (f) => f.added || paths.some((p) => samePath(p.local, f.local) && p.remote === f.remote);
  return (
    <div className="mt-machine-repos mt-machine-paths" data-role="machine-paths">
      <div className="mt-machine-repos-head"><span className="mt-set-sub">{t('p454.title')}</span></div>
      {paths.length === 0 && <div className="dim" data-role="machine-paths-empty">{t('p454.empty')}</div>}
      {paths.map((r) => (
        <div key={r.local} className="mt-machine-repo" data-role="machine-path" data-local={r.local}>
          <div className="mono">{r.local} <span className="dim">↔</span> {m.name}:{r.remote}{r.ro ? <span className="dim"> {t('p454.roTag')}</span> : null}</div>
          {!isWeb && <div className="mt-machine-act">
            <button type="button" className="mt-btn small ghost" data-action="machine-path-edit" disabled={busy} onClick={() => setEdit({ local: r.local, remote: r.remote, ro: !!r.ro, orig: r.local })}>{t('p454.edit')}</button>
            <button type="button" className="mt-btn small ghost danger" data-action="machine-path-drop" disabled={busy} onClick={() => drop(r)}>{t('p454.drop')}</button>
          </div>}
        </div>
      ))}
      {!isWeb && !edit && <div className="mt-machine-act">
        <button type="button" className="mt-btn small" data-action="machine-path-add" disabled={busy} onClick={() => setEdit({ ...EMPTY })}>{t('p454.add')}</button>
        <button type="button" className="mt-btn small" data-action="machine-path-find" disabled={busy || !m.connected} title={m.connected ? t('p454.findTip') : t('p454.findOffline')} onClick={find}>{t('p454.find')}</button>
      </div>}
      {found && found.pending && <div className="dim" data-role="machine-paths-finding">{t('p454.finding')}</div>}
      {found && found.found && (
        <div className="mt-machine-found" data-role="machine-paths-found">
          {found.found.length === 0 ? <div className="dim" data-role="machine-paths-found-none">{t('p454.foundNone', { mounts: found.mounts, shares: found.shares })}</div> : <div className="dim">{t('p454.foundHead')}</div>}
          {found.found.map((f) => (
            <div key={f.local + '|' + f.remote} className="mt-machine-repo" data-role="machine-path-found" data-local={f.local}>
              <div className="mono">{f.local} <span className="dim">↔</span> {m.name}:{f.remote}{f.ro ? <span className="dim"> {t('p454.roTag')}</span> : null}</div>
              <div className="dim">{t('p454.foundFrom', { share: f.share, server: f.server })}</div>
              {!isWeb && <div className="mt-machine-act">
                {has(f) ? <span className="dim" data-role="machine-path-found-added">{t('p454.foundAdded')}</span>
                  : <button type="button" className="mt-btn small primary" data-action="machine-path-found-add" disabled={busy} onClick={() => addFound(f)}>{t('p454.foundAdd')}</button>}
              </div>}
            </div>
          ))}
        </div>
      )}
      {edit && (
        <div className="mt-machine-repo-edit" data-role="machine-path-form">
          <label className="mt-set-sub">{t('p454.local')}</label>
          <input type="text" className="mt-set-text mono" data-field="path-local" value={edit.local} placeholder={t('p454.localPh')} spellCheck={false} autoComplete="off" onChange={(e) => setEdit({ ...edit, local: e.target.value })} />
          {localBad && <div className="warn">{t('p454.localBad')}</div>}
          <label className="mt-set-sub">{t('p454.remote')}</label>
          <input type="text" className="mt-set-text mono" data-field="path-remote" value={edit.remote} placeholder={t('p454.remotePh')} spellCheck={false} autoComplete="off" onChange={(e) => setEdit({ ...edit, remote: e.target.value })} />
          {remoteBad && <div className="warn">{t('p454.remoteBad')}</div>}
          <label><input type="checkbox" data-field="path-ro" checked={!!edit.ro} onChange={(e) => setEdit({ ...edit, ro: e.target.checked })} /> {t('p454.ro')}</label>
          <div className="mt-machine-act">
            <button type="button" className="mt-btn small primary" data-action="machine-path-save" disabled={busy || !edit.local.trim() || !edit.remote.trim() || localBad || remoteBad} onClick={save}>{t('p454.save')}</button>
            <button type="button" className="mt-btn small ghost" onClick={() => setEdit(null)}>{t('common.cancel')}</button>
          </div>
        </div>
      )}
      <div className="dim" data-role="machine-paths-note">{t('p454.note')}</div>
    </div>
  );
}
