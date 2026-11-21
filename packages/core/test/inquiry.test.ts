import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inquiryMessage, vagueConditions } from '../src/index.ts';

test('vagueConditions: 근무 조건 줄에 협의 같은 말이 함께 있을 때만', () => {
  assert.deepEqual(vagueConditions('근무시간: 협의\n근무지: 서울 강남구'), ['hours']);
  assert.deepEqual(vagueConditions('■ 근무 요일/시간\n협의 후 결정'), ['hours'], '다음 줄에 협의만 적혀 있어도 본다');
  assert.deepEqual(vagueConditions('출근시간 면접 후 결정, 주말 근무 협의'), ['start', 'weekend']);
  assert.deepEqual(vagueConditions('근무시간: 09:00~18:00\n연봉: 회사 내규에 따름'), [], '연봉 줄의 내규는 근무 조건이 아니다');
  assert.deepEqual(vagueConditions('경력 3년 이상이면 우대'), []);
});

test('inquiryMessage: 고른 것만 넣고, 협의로 적혔으면 그렇다고 말한다', () => {
  const sms = inquiryMessage({ company: '한빛세무회계', role: '회계 사무원', topics: ['hours', 'overtime'], channel: 'sms', name: '박은정', vague: ['hours'] });
  assert.equal(sms.subject, '');
  assert.match(sms.body, /한빛세무회계 회계 사무원 채용공고를 보고 지원을 준비하고 있는 박은정입니다/);
  assert.match(sms.body, /공고에 협의로 적혀 있어서/);
  assert.match(sms.body, /하루 근무 시간/);
  assert.match(sms.body, /야근/);
  assert.doesNotMatch(sms.body, /재택|주말/);
  assert.match(sms.body, /회사도 저도 시간을 아낄 수 있을 것 같아/);

  const mail = inquiryMessage({ company: '한빛세무회계', role: '회계 사무원', topics: ['start'], channel: 'email' });
  assert.match(mail.subject, /\[지원 전 문의\] 회계 사무원 근무 조건 문의드립니다 \(\(이름\)\)/);
  assert.match(mail.body, /공고만으로는 정확히 알기 어려워서/);
  assert.match(mail.body, /\(이름\) 드림$/);
  assert.doesNotMatch(mail.body, /·/);
});
