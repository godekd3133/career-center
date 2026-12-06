import { kv } from '../lib/kv.ts';
import { clearLocalData } from '../lib/store.ts';
import * as dev from './dev/people.ts';
import { buildDevPersona } from './dev/seed.ts';
import * as jiwon from './people.ts';
import * as nahan from './nahan/people.ts';
import { buildNahanPersona } from './nahan/seed.ts';
import { buildPersona as buildJiwon } from './seed.ts';
import './persona.css';

/**
 * 페르소나 시연 환경 (VITE_CC_PERSONA=1로 띄운 개발 서버에서만 main.tsx가 동적으로 불러온다. 일반 빌드에는 들어가지 않는다).
 * 기록 저장소를 연 뒤, 앱을 그리기 전에 부른다. 비어 있으면 김지원의 기록을 심고, 화면 위에 작은 띠를 단다.
 */

const MARK = 'cc.persona.v1';
// VITE_CC_PERSONA=dev면 신입 백엔드 이도윤, nahan이면 영업관리 나한이, 1이면 마케팅 김지원
const KIND = import.meta.env.VITE_CC_PERSONA;
const { PERSONA_NAME, HAMSTER_NAME } = KIND === 'dev' ? dev : KIND === 'nahan' ? nahan : jiwon;
const buildPersona = KIND === 'dev' ? buildDevPersona : KIND === 'nahan' ? buildNahanPersona : buildJiwon;

async function seed() {
  const { kv: values } = buildPersona(new Date());
  for (const [key, value] of Object.entries(values)) kv.setItem(key, JSON.stringify(value));
  kv.setItem(MARK, new Date().toISOString());
  await kv.flush();
  try {
    // 시연 중에 보관함 켜기 안내 창이 뜨지 않게 이미 두 번 물은 것으로 둔다
    localStorage.setItem('cc.syncNudge.v1', JSON.stringify({ times: 99, lastAt: 999 }));
  } catch {
    /* 저장하지 못하면 안내 창이 한 번 뜰 뿐이다 */
  }
}

async function reseed() {
  if (!window.confirm('지금 기록을 지우고 시연용 데이터를 다시 채울까요?')) return;
  clearLocalData();
  await kv.flush();
  await seed();
  window.location.hash = '#/today';
  window.location.reload();
}

function band() {
  // README용 화면을 찍을 때(?shot)는 띠를 달지 않는다
  if (document.getElementById('persona-band') || new URLSearchParams(location.search).has('shot')) return;
  const el = document.createElement('div');
  el.id = 'persona-band';
  const text = document.createElement('span');
  text.textContent = `시연용 데이터예요. ${PERSONA_NAME}님과 햄스터 ${HAMSTER_NAME}의 3주 기록이에요.`;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = '시연용 데이터 다시 채우기';
  btn.addEventListener('click', () => void reseed());
  el.append(text, btn);
  document.body.prepend(el);
  document.documentElement.classList.add('persona');
}

export async function startPersona() {
  // 처음 열 때만 심는다. 시연 중에 바꾼 기록은 그대로 둔다
  if (kv.getItem('cc.profile.v1') === null && kv.getItem('cc.goals.v1') === null) await seed();
  if (document.body) band();
  else document.addEventListener('DOMContentLoaded', band);
}
