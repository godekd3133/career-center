import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { docKindOf, docText, DocReadError, fileHeading, splitForImport, xmlParagraphs } from '../src/index.ts';

// ───────── 테스트용 파일 만들기 ─────────

/** 여러 파일짜리 zip. store=true면 압축하지 않는다 */
function zip(files: Record<string, string>, store = false): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text, 'utf8');
    const packed = store ? data : deflateRawSync(data);
    const fname = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(store ? 0 : 8, 8);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(fname.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(store ? 0 : 8, 10);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(fname.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, fname, packed);
    centrals.push(central, fname);
    offset += local.length + fname.length + packed.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, end]));
}

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const docx = (body: string) => zip({ '[Content_Types].xml': '<Types/>', 'word/document.xml': `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${body}</w:body></w:document>` });
const para = (...runs: string[]) => `<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="800"/></w:tabs></w:pPr>${runs.map((r) => `<w:r><w:t xml:space="preserve">${r}</w:t></w:r>`).join('')}</w:p>`;

const hwpxSection = (...paras: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?><hs:sec xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph">${paras
    .map((p) => `<hp:p id="0" paraPrIDRef="0"><hp:run charPrIDRef="0"><hp:t>${p}</hp:t></hp:run></hp:p>`)
    .join('')}</hs:sec>`;

/** 아주 작은 OLE 복합 문서 (512바이트 섹터, 모든 스트림은 미니 스트림 안). paths는 "Storage/Stream" 한 단계까지 */
function ole(streams: Record<string, Uint8Array>): Uint8Array {
  const SEC = 512;
  const MINI = 64;
  const FREE = 0xffffffff;
  const END = 0xfffffffe;
  // 미니 스트림 채우기
  const minis: { path: string; start: number; size: number }[] = [];
  const miniFat: number[] = [];
  const chunks: Buffer[] = [];
  for (const [path, data] of Object.entries(streams)) {
    const n = Math.max(1, Math.ceil(data.length / MINI));
    const start = miniFat.length;
    for (let i = 0; i < n; i++) miniFat.push(i === n - 1 ? END : start + i + 1);
    const padded = Buffer.alloc(n * MINI);
    Buffer.from(data).copy(padded);
    chunks.push(padded);
    minis.push({ path, start, size: data.length });
  }
  const ministream = Buffer.concat(chunks);
  const miniSecs = Math.ceil(ministream.length / SEC);
  // 디렉터리: 0 루트, 그다음 저장소와 스트림
  type E = { name: string; type: number; left: number; right: number; child: number; start: number; size: number };
  const entries: E[] = [{ name: 'Root Entry', type: 5, left: FREE, right: FREE, child: FREE, start: 3, size: ministream.length }];
  const storages = new Map<string, number>();
  const siblings = (parent: E, id: number) => {
    // 형제는 오른쪽으로 이어 붙인다 (읽는 쪽은 트리 모양만 따라간다)
    if (parent.child === FREE) parent.child = id;
    else {
      let e = entries[parent.child];
      while (e.right !== FREE) e = entries[e.right];
      e.right = id;
    }
  };
  for (const m of minis) {
    const parts = m.path.split('/');
    let parent = entries[0];
    if (parts.length === 2) {
      let sid = storages.get(parts[0]);
      if (sid === undefined) {
        sid = entries.length;
        entries.push({ name: parts[0], type: 1, left: FREE, right: FREE, child: FREE, start: 0, size: 0 });
        siblings(entries[0], sid);
        storages.set(parts[0], sid);
      }
      parent = entries[sid];
    }
    const id = entries.length;
    entries.push({ name: parts[parts.length - 1], type: 2, left: FREE, right: FREE, child: FREE, start: m.start, size: m.size });
    siblings(parent, id);
  }
  while (entries.length % 4) entries.push({ name: '', type: 0, left: FREE, right: FREE, child: FREE, start: 0, size: 0 });
  const dirSecs = entries.length / 4;
  // 섹터 배치: 0 FAT, 1 미니 FAT, 2.. 디렉터리, 그 뒤 미니 스트림
  const dirStart = 2;
  const miniStart = dirStart + dirSecs;
  entries[0].start = miniStart;
  const fat = new Array(SEC / 4).fill(FREE);
  fat[0] = 0xfffffffd;
  fat[1] = END;
  for (let i = 0; i < dirSecs; i++) fat[dirStart + i] = i === dirSecs - 1 ? END : dirStart + i + 1;
  for (let i = 0; i < miniSecs; i++) fat[miniStart + i] = i === miniSecs - 1 ? END : miniStart + i + 1;

  const header = Buffer.alloc(SEC, 0);
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(header);
  header.writeUInt16LE(0x3e, 24);
  header.writeUInt16LE(3, 26);
  header.writeUInt16LE(0xfffe, 28);
  header.writeUInt16LE(9, 30);
  header.writeUInt16LE(6, 32);
  header.writeUInt32LE(1, 44);
  header.writeUInt32LE(dirStart, 48);
  header.writeUInt32LE(4096, 56);
  header.writeUInt32LE(1, 60);
  header.writeUInt32LE(1, 64);
  header.writeUInt32LE(END, 68);
  header.writeUInt32LE(0, 72);
  for (let i = 0; i < 109; i++) header.writeUInt32LE(i === 0 ? 0 : FREE, 76 + i * 4);

  const fatSec = Buffer.alloc(SEC);
  fat.forEach((x, i) => fatSec.writeUInt32LE(x >>> 0, i * 4));
  const miniFatSec = Buffer.alloc(SEC, 0xff);
  miniFat.forEach((x, i) => miniFatSec.writeUInt32LE(x >>> 0, i * 4));
  const dir = Buffer.alloc(dirSecs * SEC);
  entries.forEach((e, i) => {
    const off = i * 128;
    if (e.name) {
      const name = Buffer.from(`${e.name}\0`, 'utf16le');
      name.copy(dir, off);
      dir.writeUInt16LE(name.length, off + 64);
    }
    dir[off + 66] = e.type;
    dir[off + 67] = 1;
    dir.writeUInt32LE(e.left >>> 0, off + 68);
    dir.writeUInt32LE(e.right >>> 0, off + 72);
    dir.writeUInt32LE(e.child >>> 0, off + 76);
    dir.writeUInt32LE(e.start >>> 0, off + 116);
    dir.writeUInt32LE(e.size, off + 120);
  });
  const ms = Buffer.alloc(miniSecs * SEC);
  ministream.copy(ms);
  return new Uint8Array(Buffer.concat([header, fatSec, miniFatSec, dir, ms]));
}

/** 한글 레코드 하나 */
const record = (tag: number, body: Buffer) => {
  const h = Buffer.alloc(4);
  h.writeUInt32LE((tag | (body.length << 20)) >>> 0);
  return Buffer.concat([h, body]);
};
const u16 = (...codes: number[]) => {
  const b = Buffer.alloc(codes.length * 2);
  codes.forEach((c, i) => b.writeUInt16LE(c, i * 2));
  return b;
};
/** 문단 글자: 글자는 그대로, {tab}은 탭 제어(8글자), {table}은 표 제어(8글자) */
const paraText = (s: string) =>
  Buffer.concat(
    s.split(/(\{tab\}|\{table\})/).map((part) =>
      part === '{tab}' ? u16(9, 0, 0, 0, 0, 0, 0, 9) : part === '{table}' ? u16(11, 0x6c62, 0x7420, 0, 0, 0, 0, 11) : Buffer.from(part, 'utf16le'),
    ),
  );
function hwp(paras: string[], props = 1): Uint8Array {
  const header = Buffer.alloc(256);
  header.write('HWP Document File', 0, 'ascii');
  header.writeUInt32LE(0x05000300, 32);
  header.writeUInt32LE(props, 36);
  const body = Buffer.concat(paras.flatMap((p) => [record(66, Buffer.alloc(22)), record(67, Buffer.concat([paraText(p), u16(13)]))]));
  return ole({ FileHeader: header, 'BodyText/Section0': props & 1 ? deflateRawSync(body) : body, 'DocInfo': Buffer.alloc(8) });
}

const kindOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return 'ok';
  } catch (e) {
    return e instanceof DocReadError ? e.kind : `other: ${(e as Error).message}`;
  }
};

// ───────── docx ─────────

test('docx는 문단마다 줄을 바꾸고 탭, 줄바꿈, 특수 문자를 살린다', async () => {
  const bytes = docx(
    para('토끼전자 ', '자기소개서') +
      `<w:p><w:r><w:t>1. 지원&#xA0;동기</w:t><w:tab/><w:t>(500자)</w:t></w:r></w:p>` +
      `<w:p><w:r><w:t>저는 카페에서 일했습니다.</w:t><w:br/><w:t>"손님 &amp; 메뉴"를 바꿨습니다.</w:t></w:r></w:p>` +
      `<w:tbl><w:tr><w:tc>${para('표 안 글')}</w:tc></w:tr></w:tbl>`,
  );
  assert.equal(await docText('docx', bytes), '토끼전자 자기소개서\n1. 지원 동기\t(500자)\n저는 카페에서 일했습니다.\n"손님 & 메뉴"를 바꿨습니다.\n표 안 글');
});

test('압축하지 않은 zip도 읽는다', async () => {
  const bytes = zip({ 'word/document.xml': `<w:document ${W}><w:body>${para('그대로 담긴 글')}</w:body></w:document>` }, true);
  assert.equal(await docText('docx', bytes), '그대로 담긴 글');
});

test('지운 글(w:delText)과 필드 코드는 넣지 않는다', () => {
  assert.equal(xmlParagraphs(`<w:p><w:r><w:delText>지운 말</w:delText><w:instrText>PAGE</w:instrText><w:t>남은 말</w:t></w:r></w:p>`), '남은 말');
});

// ───────── hwpx ─────────

test('hwpx는 구역 순서대로 문단을 읽는다', async () => {
  const bytes = zip({
    mimetype: 'application/hwp+zip',
    'Contents/section10.xml': hwpxSection('열한 번째 구역'),
    'Contents/section0.xml': hwpxSection('거북상사 자기소개서', '성장 과정'),
    'Contents/section2.xml': hwpxSection('세 번째 구역 &lt;끝&gt;'),
    'Contents/header.xml': '<hh:head><hp:t>머리 설정</hp:t></hh:head>',
  });
  assert.equal(await docText('hwpx', bytes), '거북상사 자기소개서\n성장 과정\n\n세 번째 구역 <끝>\n\n열한 번째 구역');
});

test('hwpx 문단 안의 탭과 줄바꿈', () => {
  assert.equal(xmlParagraphs('<hp:p><hp:run><hp:t>앞<hp:tab width="4000" leader="0"/>뒤<hp:lineBreak/>다음 줄</hp:t></hp:run></hp:p>'), '앞\t뒤\n다음 줄');
});

test('암호를 건 hwpx는 locked', async () => {
  const bytes = zip({ 'Contents/section0.xml': 'xx', 'META-INF/manifest.xml': '<odf:manifest><odf:file-entry><odf:encryption-data/></odf:file-entry></odf:manifest>' });
  assert.equal(await kindOf(docText('hwpx', bytes)), 'locked');
});

// ───────── hwp ─────────

test('hwp 5 본문을 풀어 문단을 읽고 탭과 표 제어 문자는 건너뛴다', async () => {
  const bytes = hwp(['토끼전자 지원 동기', '저는{tab}카페에서{table} 일했습니다.', '']);
  assert.equal(await docText('hwp', bytes), '토끼전자 지원 동기\n저는\t카페에서 일했습니다.');
});

test('압축하지 않은 hwp도 읽는다', async () => {
  assert.equal(await docText('hwp', hwp(['압축 없음'], 0)), '압축 없음');
});

test('암호 문서와 배포용 문서는 까닭을 알려 준다', async () => {
  assert.equal(await kindOf(docText('hwp', hwp(['비밀'], 1 | 2))), 'locked');
  assert.equal(await kindOf(docText('hwp', hwp(['배포'], 1 | 4))), 'distribution');
});

test('망가진 파일과 빈 문서', async () => {
  assert.equal(await kindOf(docText('hwp', new Uint8Array(600))), 'broken');
  assert.equal(await kindOf(docText('docx', new TextEncoder().encode('그냥 글'))), 'broken');
  assert.equal(await kindOf(docText('docx', docx('<w:p></w:p>'))), 'empty');
  // 확장자는 docx인데 속은 OLE(암호를 건 워드 파일)
  assert.equal(await kindOf(docText('docx', ole({ EncryptionInfo: new Uint8Array(10), EncryptedPackage: new Uint8Array(10) }))), 'locked');
});

// ───────── 여러 파일 묶기 ─────────

test('파일 종류와 머리줄', () => {
  assert.equal(docKindOf('자소서.HWP'), 'hwp');
  assert.equal(docKindOf('a.hwpx'), 'hwpx');
  assert.equal(docKindOf('a.docx'), 'docx');
  assert.equal(docKindOf('a.doc'), null);
  assert.equal(fileHeading('2024 하반기/토끼전자_자기소개서_최종.hwp'), '[파일: 토끼전자 자기소개서 최종]');
});

test('긴 글은 파일 머리줄 앞에서 먼저 나눈다', () => {
  const a = `[파일: 토끼전자]\n${'가'.repeat(60)}`;
  const b = `[파일: 거북상사]\n${'나'.repeat(60)}`;
  const c = `[파일: 다람쥐]\n${'다'.repeat(8)}`;
  const parts = splitForImport([a, b, c].join('\n\n'), 100);
  assert.equal(parts.length, 2);
  assert.equal(parts[0], a);
  assert.equal(parts[1], `${b}\n\n${c}`);
  assert.ok(parts.every((p) => p.length <= 100));
  // 한 파일이 너무 길면 빈 줄에서 자른다
  const long = `[파일: 큰 파일]\n${'라'.repeat(70)}\n\n${'마'.repeat(70)}`;
  const cut = splitForImport(long, 100);
  assert.equal(cut.length, 2);
  assert.ok(cut[1].startsWith('마'));
  assert.deepEqual(splitForImport('짧은 글', 100), ['짧은 글']);
  assert.deepEqual(splitForImport('  ', 100), []);
});
