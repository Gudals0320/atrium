// P447: 설정 › 원격 기계. ssh가 닿는 리눅스 PC(Tailscale 등)를 등록하면 판이 그 기계의 판 전용 hc에 붙어 AGY 세션을 노드로 띄운다.
//   행: 이름, ssh 대상(사용자 ~/.ssh/config의 Host 별칭 그대로), 상태(연결됨·잇는 중·다시 잇는 중·오류), 기계 정보(OS·CPU·agy), 원격 hc 버전(고정 버전과 다르면 올리기),
//   통로 포트, 판 세션 수, 원격 폴더. 판은 ssh 키를 만들거나 옮기지 않고, 호스트 키·비밀번호를 묻는 연결은 받지 않는다(터미널에서 한 번 붙어 확인하라고 안내).
//   지우기는 판 세션이 없을 때만, 원격 hc 끄기는 고를 때만(원격 폴더는 지우지 않는다). 바꾸기는 이 PC 창에서만(휴대폰·웹은 읽기만)
import { useEffect, useState } from 'react';
import { api } from './api.js';
import { toast } from './store.js';
import { useT, errText } from './lib/i18n.js';
import { isWeb } from './web.js';
import { machineNameOk, machineStateWord, sshHelpOf, remoteCliView } from './lib/machines.js'; // P449: 판 명령 줄
import { MachineRepos } from './MachineRepos.jsx'; // P450: 저장소 대응
import { MachinePaths } from './MachinePaths.jsx'; // P454: 경로 대응

export function MachinesTab() {
  const t = useT();
  const [list, setList] = useState(null);
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [test, setTest] = useState(null);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(null); // { name, stopHc } 지우기 확인
  const [upSure, setUpSure] = useState(null); // { name, live } 올리기 확인
  const load = () => api.call('machines.list', {}).then(setList).catch((e) => toast(t('p447.failed', { error: errText(e) }), 'error'));
  useEffect(() => {
    load();
    const off = api.on('machines.status', (v) => setList(v));
    return () => { if (typeof off === 'function') off(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const nm = name.trim(), tg = target.trim();
  const nameBad = !!nm && !machineNameOk(nm);
  const run = async (fn) => { setBusy(true); try { return await fn(); } catch (e) { toast(t('p447.failed', { error: errText(e) }), 'error'); return null; } finally { setBusy(false); } };
  const doTest = () => run(async () => { setTest({ pending: true }); const r = await api.call('machines.test', { target: tg }); setTest(r); });
  const add = () => run(async () => { await api.call('machines.add', { name: nm, target: tg }); toast(t('p447.added', { name: nm })); setName(''); setTarget(''); setTest(null); load(); });
  const remove = (m) => run(async () => { const r = await api.call('machines.remove', { name: m.name, stopHc: !!(sure && sure.stopHc) }); setSure(null); toast(r.stopped ? t('p447.removedStopped', { name: m.name }) : t('p447.removed', { name: m.name })); load(); });
  const upgrade = (m, confirm = false) => run(async () => {
    try { await api.call('machines.upgrade', { name: m.name, confirm }); setUpSure(null); toast(t('p447.upgraded', { name: m.name })); }
    catch (e) { if (e.key === 'p447.err.machineBusy' || /machineBusy/.test(e.message)) { setUpSure({ name: m.name, live: (e.vars && e.vars.live) || null }); return; } throw e; }
  });
  const reconnect = (m) => run(async () => { await api.call('machines.reconnect', { name: m.name }); });
  if (!list) return <div className="dim">{t('settings.loading')}</div>;
  return (
    <div className="mt-machines" data-role="machines-tab">
      {list.length === 0 && <div className="dim" data-role="machines-empty">{t('p447.empty')}</div>}
      {list.map((m) => {
        const word = machineStateWord(m);
        const help = sshHelpOf(m.error);
        const cli = remoteCliView(m); // P449
        return (
          <div key={m.name} className="mt-machine" data-machine={m.name} data-state={word}>
            <div className="mt-machine-head">
              <b className="mono">{m.name}</b>
              <span className="dim mono">ssh {m.target}</span>
              <span className={`mt-machine-state ${word}`} data-role="machine-state">{t(`p447.st.${word}`)}</span>
              {m.sessions > 0 && <span className="dim">{t('p447.sessions', { n: m.sessions })}</span>}
            </div>
            {m.info && <div className="mt-machine-info dim" data-role="machine-info">{[m.info.os, m.info.arch, m.info.cpus ? t('p447.cpus', { n: m.info.cpus }) : null, m.info.cpu].filter(Boolean).join(' · ')} · {m.info.agy ? t('p447.agyYes') : <span className="warn">{t('p447.agyNo')}</span>}</div>}
            <div className="mt-machine-info dim">
              {t('p447.hc', { v: m.hcVersion || '—', pin: m.pinVersion })}{m.tunnel && m.tunnel.port ? ` · ${t('p447.tunnel', { port: m.tunnel.port })}` : ''} · <span className="mono">{m.remoteDir}</span>
            </div>
            {cli && <div className={`mt-machine-info ${cli.state === 'error' ? 'mt-warn' : 'dim'}`} data-role="machine-cli" data-cli={cli.state} data-link={cli.link}>{cli.state === 'error' ? t('p449.cliError', { error: cli.error || '?' }) : t('p449.cli', { state: t(`p449.st.${cli.state}`), node: cli.node || '—', link: t(`p449.link.${cli.link}`), remote: cli.remotePort || '—', local: cli.localPort || '—' })}</div>}
            {m.versionMismatch && <div className="mt-warn" data-role="machine-mismatch">{t('p447.mismatch', { v: m.hcVersion, pin: m.pinVersion })}</div>}
            {m.error && <div className="mt-warn" data-role="machine-error">{t(`p447.fail.${help ? m.error : 'other'}`, { target: m.target, error: m.error })}{help && <div className="mono mt-machine-cmd">ssh {m.target}</div>}{m.hint && <div data-role="machine-case-hint">{t('p453.caseHint', { alias: m.hint.alias, target: m.hint.target })}</div>}</div>}
            <MachinePaths m={m} t={t} busy={busy} run={run} />
            <MachineRepos m={m} t={t} busy={busy} run={run} />
            {upSure && upSure.name === m.name && <div className="mt-warn" data-role="machine-upgrade-confirm">{t('p447.upgradeBusy', { n: upSure.live || '?' })} <button type="button" className="mt-btn small danger" data-action="machine-upgrade-force" disabled={busy} onClick={() => upgrade(m, true)}>{t('p447.upgradeAnyway')}</button> <button type="button" className="mt-btn small ghost" onClick={() => setUpSure(null)}>{t('common.cancel')}</button></div>}
            {sure && sure.name === m.name && (
              <div className="mt-machine-confirm" data-role="machine-remove-confirm">
                <label><input type="checkbox" data-field="machine-stop-hc" checked={!!sure.stopHc} onChange={(e) => setSure({ ...sure, stopHc: e.target.checked })} /> {t('p447.stopHc')}</label>
                <div className="dim">{t('p447.keepDir', { dir: m.remoteDir })}</div>
                <button type="button" className="mt-btn small danger" data-action="machine-remove-sure" disabled={busy} onClick={() => remove(m)}>{t('p447.removeSure')}</button>
                <button type="button" className="mt-btn small ghost" onClick={() => setSure(null)}>{t('common.cancel')}</button>
              </div>
            )}
            {!isWeb && <div className="mt-machine-act">
              <button type="button" className="mt-btn small" data-action="machine-reconnect" disabled={busy} onClick={() => reconnect(m)}>{t('p447.reconnect')}</button>
              {m.versionMismatch && <button type="button" className="mt-btn small" data-action="machine-upgrade" disabled={busy} onClick={() => upgrade(m)}>{t('p447.upgrade', { pin: m.pinVersion })}</button>}
              <button type="button" className="mt-btn small danger" data-action="machine-remove" disabled={busy || m.sessions > 0} title={m.sessions > 0 ? t('p447.removeHasSessions') : undefined} onClick={() => setSure({ name: m.name, stopHc: false })}>{t('p447.remove')}</button>
            </div>}
          </div>
        );
      })}
      {isWeb ? <div className="dim" data-role="machines-pc-only">{t('p447.pcOnly')}</div> : (
        <div className="mt-machine-add" data-role="machines-add">
          <div className="mt-set-sub">{t('p447.addTitle')}</div>
          <div className="mt-keys-add-row">
            <input type="text" className="mt-set-text mono" data-field="machine-name" value={name} placeholder={t('p447.namePh')} spellCheck={false} autoComplete="off" maxLength={24} onChange={(e) => setName(e.target.value.toLowerCase())} />
            <input type="text" className="mt-set-text mono" data-field="machine-target" value={target} placeholder={t('p447.targetPh')} spellCheck={false} autoComplete="off" maxLength={200} onChange={(e) => { setTarget(e.target.value); setTest(null); }} />
            <button type="button" className="mt-btn small" data-action="machine-test" disabled={busy || !tg} onClick={doTest}>{t('p447.test')}</button>
            <button type="button" className="mt-btn small primary" data-action="machine-add" disabled={busy || !nm || nameBad || !tg} onClick={add}>{t('p447.add')}</button>
          </div>
          {nameBad && <div className="mt-ln-secret warn" data-role="machine-name-bad">{t('p447.nameBad')}</div>}
          {test && !test.pending && (test.ok
            ? <div className="mt-ok" data-role="machine-test-ok">{t('p447.testOk', { os: test.info.os, arch: test.info.arch, cpus: test.info.cpus || '?', agy: test.info.agy ? t('p447.agyYes') : t('p447.agyNo'), hc: test.info.hcVersion || t('p447.hcNone') })}</div>
            : <div className="mt-warn" data-role="machine-test-fail">{t(`p447.fail.${sshHelpOf(test.failure) ? test.failure : 'other'}`, { target: tg, error: test.failure || '' })}{sshHelpOf(test.failure) && <div className="mono mt-machine-cmd">ssh {tg}</div>}{test.hint && <div data-role="machine-case-hint">{t('p453.caseHint', { alias: test.hint.alias, target: test.hint.target })}</div>}{test.detail ? <div className="dim mono">{test.detail}</div> : null}</div>)}
          {test && test.pending && <div className="dim">{t('p447.testing')}</div>}
        </div>
      )}
      <div className="mt-keys-note dim" data-role="machines-note">{t('p447.note')}</div>
      <div className="mt-keys-note dim">{t('p447.noteAgy')}</div>
    </div>
  );
}
