import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeLanguage, analyzeSpeech, tooManyConjunctions, type Morph } from '../src/index.ts';

// Kiwi 0.24 base 모델이 실제로 낸 결과 ("형태/품사/문장 번호")
const parse = (s: string): Morph[] =>
  s.split(' ').map((x) => {
    const [form, tag, sent] = x.split('/');
    return { form, tag, sent: Number(sent) };
  });

// "저는 지난 프로젝트에서 데이터 파이프라인을 맡았는데 처음에는 처리 시간이 너무 길어서 원인을 찾아보니까 쿼리가 중복돼 있어서 그걸 정리하고 캐시를 붙였더니 시간이 절반으로 줄었습니다"
const LONG = parse(
  '저/NP/0 는/JX/0 지나/VV/0 ᆫ/ETM/0 프로젝트/NNG/0 에서/JKB/0 데이터/NNG/0 파이프라인/NNG/0 을/JKO/0 맡/VV/0 었/EP/0 는데/EC/0 처음/NNG/0 에/JKB/0 는/JX/0 처리/NNG/0 시간/NNG/0 이/JKS/0 너무/MAG/0 길/VA/0 어서/EC/0 원인/NNG/0 을/JKO/0 찾아보/VV/0 니까/EC/0 쿼리가/NNG/0 중복/NNG/0 되/XSV/0 어/EC/0 있/VX/0 어서/EC/0 그거/NP/0 ᆯ/JKO/0 정리/NNG/0 하/XSV/0 고/EC/0 캐시/NNP/0 를/JKO/0 붙이/VV/0 었/EP/0 더니/EC/0 시간/NNG/0 이/JKS/0 절반/NNG/0 으로/JKB/0 줄/VV/0 었/EP/0 습니다/EF/0',
);
// "그래서 팀원들과 회의를 했습니다. 그리고 역할을 나눴습니다. 그런데 일정이 밀렸습니다. 그래서 우선순위를 다시 정했습니다. 그리고 결국 마감을 지켰던 거 같아요. 아마 그게 제일 컸던 것같습니다"
const CHAINED = parse(
  '그래서/MAJ/0 팀원/NNG/0 들/XSN/0 과/JKB/0 회의/NNG/0 를/JKO/0 하/VV/0 었/EP/0 습니다/EF/0 ./SF/0 그리고/MAJ/1 역할/NNG/1 을/JKO/1 나누/VV/1 었/EP/1 습니다/EF/1 ./SF/1 그런데/MAJ/2 일정/NNG/2 이/JKS/2 밀리/VV/2 었/EP/2 습니다/EF/2 ./SF/2 그래서/MAJ/3 우선/MAG/3 순위/NNG/3 를/JKO/3 다시/MAG/3 정하/VV/3 었/EP/3 습니다/EF/3 ./SF/3 그리고/MAJ/4 결국/NNG/4 마감/NNG/4 을/JKO/4 지키/VV/4 었/EP/4 던/ETM/4 거/NNB/4 같/VA/4 어요/EF/4 ./SF/4 아마/MAG/5 그것/NP/5 이/JKS/5 제일/MAG/5 크/VA/5 었/EP/5 던/ETM/5 것/NNB/5 같/VA/5 습니다/EF/5',
);
// "그 일을 하게 되었고 포기하지 않았습니다. 잘 모르겠지만 일단은 해 봤습니다"
const AUX = parse(
  '그/MM/0 일/NNG/0 을/JKO/0 하/VV/0 게/EC/0 되/VV/0 었/EP/0 고/EC/0 포기/NNG/0 하/XSV/0 지/EC/0 않/VX/0 었/EP/0 습니다/EF/0 ./SF/0 잘/MAG/1 모르/VV/1 겠/EP/1 지만/EC/1 일단/MAG/1 은/JX/1 하/VX/1 어/EC/1 보/VX/1 었/EP/1 습니다/EF/1',
);

test('연결어미로 길게 이어 간 문장을 센다 (보조용언 앞 "-어 있다"는 빼고)', () => {
  const l = analyzeLanguage(LONG);
  assert.equal(l.sentences, 1);
  assert.equal(l.longSentences, 1);
});

test('"하지 않다", "해 보다"는 문장을 잇는 게 아니다', () => {
  assert.equal(analyzeLanguage(AUX).longSentences, 0);
});

test('접속부사를 세고, 문장마다 붙이면 너무 많다고 본다', () => {
  const l = analyzeLanguage(CHAINED);
  assert.equal(l.sentences, 6);
  assert.equal(l.conjunctionTotal, 5);
  assert.deepEqual(l.conjunctions[0], { word: '그래서', count: 2 });
  assert.equal(tooManyConjunctions(l), false, '문장 수보다 적으면 아직 괜찮다');
  assert.equal(tooManyConjunctions({ ...l, sentences: 5 }), true);
});

test('흐린 말끝을 띄어쓰기와 입말에 상관없이 센다', () => {
  // "거 같아요", "아마", "것같습니다"
  assert.equal(analyzeLanguage(CHAINED).hedgeCount, 3);
  // "잘 모르겠지만", "일단은"
  assert.equal(analyzeLanguage(AUX).hedgeCount, 2);
});

test('형태소가 있으면 흐린 말끝을 그걸로 세고 안내를 낸다', () => {
  const transcript = '그래서 팀원들과 회의를 했습니다. 그리고 역할을 나눴습니다. 그런데 일정이 밀렸습니다. 그래서 우선순위를 다시 정했습니다. 그리고 결국 마감을 지켰던 거 같아요. 아마 그게 제일 컸던 것같습니다';
  const without = analyzeSpeech({ transcript, durationMs: 30000, timeLimitSec: 60 });
  const withMorphs = analyzeSpeech({ transcript, durationMs: 30000, timeLimitSec: 60, morphs: CHAINED });
  assert.equal(withMorphs.hedgeCount, 3);
  assert.ok(withMorphs.hedgeCount > without.hedgeCount, '"거 같아요"와 붙여 쓴 "것같습니다"는 글자 맞추기로는 놓친다');
  assert.equal(withMorphs.language?.conjunctionTotal, 5);
  const long = analyzeSpeech({ transcript: 'x'.repeat(20) + ' 가나다라마바사아자차카타파하', durationMs: 30000, timeLimitSec: 60, morphs: LONG });
  assert.ok(long.notes.some((n) => n.includes('길게 이어 간 문장이 1개')));
});
