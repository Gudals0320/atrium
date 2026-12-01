// P504: 레인 관리자 안내(atrium guide lane). 글은 lane-guide.md(merger-guide.md와 같은 길). 스킬 글에는 두 줄만 두고 자세한 것은 여기에 둔다.
//   레인을 만들 때(plan new)·넘겨받을 때(plan owner)·관리자가 볼 때(plan show)의 응답과 판이 깨우는 글이 이 안내를 가리킨다.
// P513: 언어별 두 벌(lane-guide.md = en, lane-guide.ko.md = ko). atrium guide lane은 부른 세션의 언어로 고른다
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { langOf } from './lang.mjs';
import { t as tc } from './texts/plan-cli.mjs';
import { t as tl } from './texts/lane.mjs';

export const LANE_GUIDE_FILES = { en: fileURLToPath(new URL('./lane-guide.md', import.meta.url)), ko: fileURLToPath(new URL('./lane-guide.ko.md', import.meta.url)) };
export const LANE_GUIDE_FILE = LANE_GUIDE_FILES.en;
export const LANE_GUIDE_CMD = 'atrium guide lane';
// plan show·new·owner 응답 끝 한 줄(plan-cli.mjs와 같은 사전)
export const laneGuideHint = (lang) => tc(lang, 'guideHint', { cmd: LANE_GUIDE_CMD });
export const LANE_GUIDE_HINT = laneGuideHint('ko');
// lang(en|ko) 또는 파일 경로
export function readLaneGuide(lang = 'en') {
  const l = langOf(lang);
  const file = lang === 'en' || lang === 'ko' || lang == null ? LANE_GUIDE_FILES[l] : String(lang);
  try { return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''); } catch (e) { return tl(file === LANE_GUIDE_FILES.ko ? 'ko' : 'en', 'guideReadFail', { error: e.message }); }
}
