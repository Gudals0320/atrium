// 설정 › 음성: 음성 입력의 로컬 전사 엔진(Cohere Transcribe 2)을 설치·지우고 모델·언어를 고른다.
//   설치는 이 PC의 창에서 누를 때만(휴대폰·웹은 상태만 본다). 받을 크기를 먼저 보이고, 진행·취소·실패를 보인다(backend voice-install.mjs).
//   엔진 상태(쉼·불러오는 중·준비됨)는 voice.engine 방송으로 따라간다
//   다듬기(voiceFix, Claude Haiku): 켜고 끄기는 이 PC의 창만(휴대폰·웹은 상태만), 키(ANTHROPIC_API_KEY)가 없으면 켤 수 없다(이미 켜져 있으면 끄기는 된다)
//   맞는 이름(voiceTerms): 다듬기가 쓸 맞는 표기(한 줄에 하나 또는 쉼표). 나가는 글의 내용만 바꾸므로 휴대폰·웹도 고친다. 저장 단추로 판 설정에 둔다
//   이번 달: 다듬기 횟수·입력/출력 토큰·추정 금액(voice.status fix.usage, 백엔드 voice-fix.mjs FixUsage). 지난달 값이 있으면 함께
//   받아쓰는 곳(voiceServer): 이 판의 엔진(own) 또는 이 PC의 공용 음성 서버(shared, backend voice-hub.mjs). 서버가 설치돼 있거나 이미 골랐을 때만 줄을 보인다.
//     shared면 서버가 올린 모델을 보이고(고르지는 못한다) 판 전용 엔진의 모델 줄은 숨긴다. 설치·지우기는 그대로 둔다
import { useEffect, useState } from 'react';
import { api } from './api.js';
import { toast } from './store.js';
import { useT, errText } from './lib/i18n.js';
import { isWeb } from './web.js';
import { SetRow, SetNote, Toggle } from './Settings.jsx';
import { fmtGB, voiceStateKey, showServerRow, hubStateKey, hubReasonKey } from './lib/voice-engine-view.js';
import { fmtUsd, namesCount, NAMES_MAX } from './lib/voice-fix.js';

const MODELS = ['auto', '2b', 'nano'];
const SERVERS = ['own', 'shared'];
const HUB_POLL_MS = 3000; // 공용 음성 서버는 상태를 알려 오지 않는다: 이 쪽이 보이는 동안만 다시 묻는다
const LANGS = ['auto', 'ko', 'en', 'ja', 'zh', 'de', 'fr', 'es', 'it', 'pt', 'nl', 'pl', 'vi', 'ar', 'el'];

export function VoiceTab({ settings }) {
  const t = useT();
  const [st, setSt] = useState(null);
  const [pick, setPick] = useState(null); // 설치할 모델(처음은 판이 권하는 것)
  const [sure, setSure] = useState(false);
  const [names, setNames] = useState(null); // 맞는 이름 칸의 고치는 중 값(null = 저장된 값)
  const load = () => api.call('voice.status', {}).then(setSt).catch((e) => toast(t('voiceSet.failed', { error: errText(e) }), 'error'));
  useEffect(() => {
    load();
    const off = api.on('voice.engine', (s) => setSt(s));
    return () => { if (typeof off === 'function') off(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const shared = settings.voiceServer === 'shared';
  useEffect(() => {
    if (!shared) return undefined;
    let timer = null, off = false;
    const next = () => { timer = setTimeout(() => { (document.visibilityState === 'hidden' ? Promise.resolve() : api.call('voice.status', {}).then((s) => { if (!off) setSt(s); }, () => {})).then(() => { if (!off) next(); }); }, HUB_POLL_MS); };
    next();
    return () => { off = true; clearTimeout(timer); };
  }, [shared]);
  if (!st) return <div className="dim">{t('settings.loading')}</div>;
  const job = st.job || {};
  const running = job.state === 'running';
  const want = pick || st.recommended || 'nano';
  const plan = st.plan && st.plan[want];
  const set = async (key, value) => { try { await api.call('settings.set', { key, value }); } catch (e) { toast(t('settings.saveFailed', { error: errText(e) }), 'error'); } };
  const install = async (model) => { setSure(false); try { setSt(await api.call('voice.install', { model })); } catch (e) { toast(t('voiceSet.failed', { error: errText(e) }), 'error'); } };
  const cancel = () => api.call('voice.installCancel', {}).catch(() => {});
  const remove = async () => {
    if (!sure) { setSure(true); return; }
    setSure(false);
    try { setSt(await api.call('voice.remove', {})); toast(t('voiceSet.removed')); } catch (e) { toast(t('voiceSet.failed', { error: errText(e) }), 'error'); }
  };
  const other = st.models && st.models.length === 1 ? (st.models[0] === '2b' ? 'nano' : st.models[0] === 'nano' ? '2b' : null) : null;
  const eng = st.engine || {};
  const hub = shared && st.server === 'shared' ? st.shared : null; // 막 바꾼 때는 옛 상태라 확인 중으로 보인다
  const why = hubReasonKey(hub);
  const langRow = (
    <SetRow id="voiceLanguage" role="voice-language" name={t('voiceSet.langName')} hint={t('voiceSet.langHint')}>
      <select className="mt-set-text" data-field="setting-voiceLanguage" value={settings.voiceLanguage || 'auto'} onChange={(e) => set('voiceLanguage', e.target.value)}>
        {LANGS.map((l) => <option key={l} value={l}>{l === 'auto' ? t('voiceSet.langAuto') : l}</option>)}
      </select>
    </SetRow>
  );
  const where = st.gpu ? t('voiceSet.onGpu', { name: st.gpu }) : t('voiceSet.onCpu');
  return (
    <div className="mt-set-grid mt-voice-set" data-role="voice-settings" data-installed={st.installed ? '1' : '0'} data-job={job.state || 'idle'} data-phase={eng.phase || 'off'}>
      {showServerRow(st, settings) && (
        <SetRow as="div" id="voiceServer" role="voice-server" name={t('voiceSet.serverName')} hint={t('voiceSet.serverHint')} info={t('voiceSet.serverNote')}>
          <span className="mt-seg-lang" role="radiogroup" data-field="setting-voiceServer" data-value={shared ? 'shared' : 'own'}>
            {SERVERS.map((s) => <button key={s} type="button" role="radio" aria-checked={(s === 'shared') === shared} className={'mt-btn small' + ((s === 'shared') === shared ? ' primary' : ' ghost')} data-server={s} onClick={() => set('voiceServer', s)}>{t(`voiceSet.server_${s}`)}</button>)}
          </span>
        </SetRow>
      )}
      {shared && (
        <SetRow as="div" id="voiceHub" role="voice-hub-state" name={t('voiceSet.hubName')} hint={why ? t(why) : t('voiceSet.hubHint')}>
          <span className="mt-voice-set-state" data-role="voice-hub" data-phase={hub ? (hub.running ? hub.phase : 'down') : ''} data-model={(hub && hub.model) || ''} data-reason={(hub && hub.reason) || ''}>{t(hubStateKey(hub))}{hub && hub.phase === 'ready' && ['2b', 'nano'].includes(hub.model) ? ' · ' + t('voiceSet.loaded', { model: t(`voiceSet.model_${hub.model}`), device: hub.device === 'cuda' ? 'GPU' : 'CPU' }) : ''}</span>
        </SetRow>
      )}
      {shared && langRow}
      <SetRow as="div" id="voiceEngine" role="voice-engine-state" name={t(shared ? 'voiceSet.server_own' : 'voiceSet.engine')} hint={where}>
        <span className="mt-voice-set-state" data-role="voice-state">{t(voiceStateKey(st))}{st.installed && st.models && st.models.length ? ' · ' + st.models.map((m) => t(`voiceSet.model_${m}`)).join(', ') : ''}{eng.phase === 'ready' && eng.model ? ' · ' + t('voiceSet.loaded', { model: t(`voiceSet.model_${eng.model}`), device: eng.device === 'cuda' ? 'GPU' : 'CPU' }) : ''}</span>
      </SetRow>
      {st.source === 'env' && <SetNote>{t('voiceSet.fromEnv')}</SetNote>}
      {!st.platformOk && !st.installed && <SetNote>{t('voiceSet.platform')}</SetNote>}
      {running && (
        <SetRow as="div" id="voiceInstall" role="voice-install-progress" name={t('voiceSet.installing')} hint={t(`voiceSet.step_${job.step || 'uv'}`) + (job.step === 'weights' && job.weightsPct != null ? ' ' + job.weightsPct + '%' : '')}>
          <span className="mt-voice-set-progress" data-step={job.step}>{t('voiceSet.stepN', { n: job.stepN || 1, of: job.steps || 6 })}</span>
          {!isWeb && <button type="button" className="mt-btn small" data-action="voice-install-cancel" onClick={cancel}>{t('voiceSet.cancel')}</button>}
        </SetRow>
      )}
      {job.state === 'failed' && job.error && <p className="mt-set-note open" data-role="voice-install-error">{t('voiceSet.errorWas', { error: job.error })}</p>}
      {!st.installed && !running && st.source !== 'fake' && (
        isWeb ? <SetNote>{t('voiceSet.installOnPc')}</SetNote> : <>
          <SetRow as="div" id="voiceInstallModel" role="voice-install-model" name={t('voiceSet.pickModel')} hint={plan ? t('voiceSet.size', { total: fmtGB(plan.total), torch: fmtGB(plan.torch), weights: fmtGB(plan.weights) }) : ''} info={t('voiceSet.sizeNote')}>
            <span className="mt-seg-lang" role="radiogroup" data-field="voice-install-model" data-value={want}>
              {['2b', 'nano'].map((m) => <button key={m} type="button" role="radio" aria-checked={want === m} className={'mt-btn small' + (want === m ? ' primary' : ' ghost')} data-model={m} onClick={() => setPick(m)}>{t(`voiceSet.model_${m}`)}{st.recommended === m ? ' ' + t('voiceSet.recommended') : ''}</button>)}
            </span>
          </SetRow>
          <div className="mt-card-actions left"><button type="button" className="mt-btn primary" data-action="voice-install" disabled={!st.platformOk} onClick={() => install(want)}>{t('voiceSet.install', { size: plan ? fmtGB(plan.total) : '' })}</button></div>
        </>
      )}
      {st.installed && (
        <>
          {!shared && <SetRow as="div" id="voiceModel" role="voice-model" name={t('voiceSet.modelName')} hint={t('voiceSet.modelHint')}>
            <span className="mt-seg-lang" role="radiogroup" data-field="setting-voiceModel" data-value={settings.voiceModel || 'auto'}>
              {MODELS.map((m) => <button key={m} type="button" role="radio" aria-checked={(settings.voiceModel || 'auto') === m} className={'mt-btn small' + ((settings.voiceModel || 'auto') === m ? ' primary' : ' ghost')} data-model={m} disabled={m !== 'auto' && st.models && !st.models.includes(m) && st.source !== 'fake'} onClick={() => set('voiceModel', m)}>{t(`voiceSet.model_${m}`)}</button>)}
            </span>
          </SetRow>}
          {!shared && langRow}
          {!isWeb && st.source === 'install' && !running && (
            <div className="mt-card-actions left">
              {other && <button type="button" className="mt-btn small" data-action="voice-install-other" onClick={() => install(other)}>{t('voiceSet.addModel', { model: t(`voiceSet.model_${other}`), size: st.plan && st.plan[other] ? fmtGB(st.plan[other].weights) : '' })}</button>}
              <button type="button" className={'mt-btn small danger' + (sure ? ' armed' : '')} data-action="voice-remove" onClick={remove}>{sure ? t('voiceSet.removeSure') : t('voiceSet.remove')}</button>
            </div>
          )}
        </>
      )}
      {(() => { // 다듬기
        const fx = st.fix || {};
        const on = !!settings.voiceFix;
        const cant = isWeb || (!on && !fx.key);
        return <>
          <SetRow id="voiceFix" role="voice-fix" name={t('voiceSet.fixName')} hint={isWeb ? t('voiceSet.fixPcOnly') : !fx.key ? t('voiceSet.fixNoKey') : t('voiceSet.fixHint')} info={t('voiceSet.fixNote')}>
            <span data-role="voice-fix-state" data-on={on ? '1' : '0'} data-key={fx.key ? '1' : '0'}><Toggle checked={on} disabled={cant} field="setting-voiceFix" onChange={(v) => set('voiceFix', v)} /></span>
          </SetRow>
          <SetRow as="div" id="voiceTerms" role="voice-terms" name={t('voiceSet.namesName')} hint={t('voiceSet.namesHint', { n: namesCount(names ?? settings.voiceTerms) })} info={t('voiceSet.namesNote')}>
            <textarea className="mt-set-text mono" rows={3} data-field="setting-voiceTerms" maxLength={NAMES_MAX} spellCheck={false} placeholder={t('voiceSet.namesPh')}
              value={names ?? (settings.voiceTerms || '')} onChange={(e) => setNames(e.target.value)} />
            <button type="button" className="mt-btn small" data-action="voice-terms-save" disabled={names == null || names === (settings.voiceTerms || '')}
              onClick={async () => { try { await api.call('settings.set', { key: 'voiceTerms', value: names }); setNames(null); toast(t('voiceSet.namesSaved')); } catch (e) { toast(t('settings.saveFailed', { error: errText(e) }), 'error'); } }}>{t('voiceSet.namesSave')}</button>
          </SetRow>
          {fx.usage && (
            <SetRow as="div" id="voiceFixUsage" role="voice-fix-usage" name={t('voiceSet.usageName')} hint={t('voiceSet.usageHint', { date: fx.usage.priceChecked || '' })}>
              <span data-role="voice-fix-usage-now" data-n={fx.usage.n}>{t('voiceSet.usageLine', { n: fx.usage.n, in: (fx.usage.in || 0).toLocaleString(), out: (fx.usage.out || 0).toLocaleString(), usd: fmtUsd(fx.usage.usd) })}</span>
              {fx.usage.prev && <span className="dim" data-role="voice-fix-usage-prev">{' · ' + t('voiceSet.usagePrev', { n: fx.usage.prev.n, usd: fmtUsd(fx.usage.prev.usd) })}</span>}
            </SetRow>
          )}
        </>;
      })()}
      <SetNote>{t('voiceSet.privacy')}</SetNote>
    </div>
  );
}
