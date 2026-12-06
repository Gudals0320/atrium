// P450: 설정 › 원격 기계 행의 저장소 대응. 이 PC 저장소 뿌리 ↔ 원격 클론 자리(비우면 기본 ~/.atrium-remote/<판>/repos/<이름>.git) ↔ git 밖 데이터 링크(워크트리 안 상대 경로 -> 원격 경로).
//   atrium child <이름> --machine <기계> --worktree <이름>이 이 대응으로 원격에 클론·워크트리를 파고 링크를 건다. 대응이 없는 저장소는 기본 자리·링크 없이 판다.
//   바꾸기는 이 PC 창에서만(휴대폰·웹은 읽기만)
import { useState } from 'react';
import { api } from './api.js';
import { toast } from './store.js';
import { isWeb } from './web.js';
import { parseLinks, linksText, localRootOk, remotePathOk, nextRepos } from './lib/machines.js';

const EMPTY = { local: '', clone: '', links: '', orig: null };

export function MachineRepos({ m, t, busy, run }) {
  const [edit, setEdit] = useState(null); // { local, clone, links(글), orig(고치는 행의 local) }
  const repos = m.repos || [];
  const parsed = edit ? parseLinks(edit.links) : { links: [], bad: [] };
  const localBad = !!edit && !!edit.local.trim() && !localRootOk(edit.local);
  const cloneBad = !!edit && !!edit.clone.trim() && !remotePathOk(edit.clone.trim());
  const save = () => run(async () => {
    let list = edit.orig ? nextRepos(repos, { local: edit.orig }, { drop: true }) : repos;
    list = nextRepos(list, { local: edit.local, clone: edit.clone, links: parsed.links });
    await api.call('machines.repos', { name: m.name, repos: list });
    toast(t('p450.saved', { name: m.name })); setEdit(null);
  });
  const drop = (r) => run(async () => { await api.call('machines.repos', { name: m.name, repos: nextRepos(repos, r, { drop: true }) }); toast(t('p450.dropped', { local: r.local })); });
  return (
    <div className="mt-machine-repos" data-role="machine-repos">
      <div className="mt-machine-repos-head">
        <span className="mt-set-sub">{t('p450.title')}</span>
        {m.git === false && <span className="mt-warn" data-role="machine-no-git">{t('p450.noGit')}</span>}
      </div>
      {repos.length === 0 && <div className="dim" data-role="machine-repos-empty">{t('p450.empty')}</div>}
      {repos.map((r) => (
        <div key={r.local} className="mt-machine-repo" data-role="machine-repo" data-local={r.local}>
          <div className="mono">{r.local} <span className="dim">↔</span> {m.name}:{r.clone || t('p450.cloneDefault')}</div>
          {r.links.map((l) => <div key={l.path} className="dim mono mt-machine-link" data-role="machine-link">{t('p450.link', { path: l.path, target: l.target })}</div>)}
          {!isWeb && <div className="mt-machine-act">
            <button type="button" className="mt-btn small ghost" data-action="machine-repo-edit" disabled={busy} onClick={() => setEdit({ local: r.local, clone: r.clone || '', links: linksText(r.links), orig: r.local })}>{t('p450.edit')}</button>
            <button type="button" className="mt-btn small ghost danger" data-action="machine-repo-drop" disabled={busy} onClick={() => drop(r)}>{t('p450.drop')}</button>
          </div>}
        </div>
      ))}
      {!isWeb && !edit && <button type="button" className="mt-btn small" data-action="machine-repo-add" disabled={busy} onClick={() => setEdit({ ...EMPTY })}>{t('p450.add')}</button>}
      {edit && (
        <div className="mt-machine-repo-edit" data-role="machine-repo-form">
          <label className="mt-set-sub">{t('p450.local')}</label>
          <input type="text" className="mt-set-text mono" data-field="repo-local" value={edit.local} placeholder={t('p450.localPh')} spellCheck={false} autoComplete="off" onChange={(e) => setEdit({ ...edit, local: e.target.value })} />
          {localBad && <div className="warn">{t('p450.localBad')}</div>}
          <label className="mt-set-sub">{t('p450.clone')}</label>
          <input type="text" className="mt-set-text mono" data-field="repo-clone" value={edit.clone} placeholder={t('p450.clonePh')} spellCheck={false} autoComplete="off" onChange={(e) => setEdit({ ...edit, clone: e.target.value })} />
          {cloneBad && <div className="warn">{t('p450.cloneBad')}</div>}
          <label className="mt-set-sub">{t('p450.links')}</label>
          <textarea className="mt-set-text mono" data-field="repo-links" rows={3} value={edit.links} placeholder={t('p450.linksPh')} spellCheck={false} onChange={(e) => setEdit({ ...edit, links: e.target.value })} />
          {parsed.bad.length > 0 && <div className="warn" data-role="repo-links-bad">{t('p450.linksBad', { lines: parsed.bad.join(' · ') })}</div>}
          <div className="dim">{t('p450.linksNote')}</div>
          <div className="mt-machine-act">
            <button type="button" className="mt-btn small primary" data-action="machine-repo-save" disabled={busy || !edit.local.trim() || localBad || cloneBad || parsed.bad.length > 0} onClick={save}>{t('p450.save')}</button>
            <button type="button" className="mt-btn small ghost" onClick={() => setEdit(null)}>{t('common.cancel')}</button>
          </div>
        </div>
      )}
    </div>
  );
}
