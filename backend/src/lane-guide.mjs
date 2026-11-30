// P504: 레인 관리자 안내(atrium guide lane). 글은 lane-guide.md(merger-guide.md와 같은 길). 스킬 글에는 두 줄만 두고 자세한 것은 여기에 둔다.
//   레인을 만들 때(plan new)·넘겨받을 때(plan owner)·관리자가 볼 때(plan show)의 응답과 판이 깨우는 글이 이 안내를 가리킨다.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const LANE_GUIDE_FILE = fileURLToPath(new URL('./lane-guide.md', import.meta.url));
export const LANE_GUIDE_CMD = 'atrium guide lane';
export const LANE_GUIDE_HINT = '굴리는 법: ' + LANE_GUIDE_CMD; // plan show·new·owner 응답 끝 한 줄
export function readLaneGuide(file = LANE_GUIDE_FILE) { try { return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''); } catch (e) { return '(레인 안내 파일을 읽지 못했다: ' + e.message + ')'; } }
