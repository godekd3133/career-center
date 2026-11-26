import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeHref } from '../src/safeHref.ts';

test('http, https 주소만 링크로 쓴다', () => {
  assert.equal(safeHref('https://www.saramin.co.kr/zf_user/jobs/view?rec_idx=1'), 'https://www.saramin.co.kr/zf_user/jobs/view?rec_idx=1');
  assert.equal(safeHref('  http://example.com/a  '), 'http://example.com/a');
  assert.equal(safeHref('HTTPS://Example.com'), 'HTTPS://Example.com');
});

test('코드가 도는 주소와 주소가 아닌 값은 링크로 쓰지 않는다', () => {
  for (const bad of [
    'javascript:alert(1)',
    ' JavaScript:alert(1)',
    'java\tscript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'blob:https://example.com/x',
    'file:///etc/passwd',
    '//evil.example/x',
    'https://',
    'https:// evil.example',
    'example.com/a',
    '',
    '   ',
  ])
    assert.equal(safeHref(bad), undefined, JSON.stringify(bad));
  assert.equal(safeHref(null), undefined);
  assert.equal(safeHref(undefined), undefined);
  assert.equal(safeHref(42 as unknown as string), undefined);
});
