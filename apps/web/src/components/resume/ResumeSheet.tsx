import type { CSSProperties } from 'react';
import type { ResumeBlock, ResumeDoc, ResumeEntry, ResumeTemplateId } from '@cc/core';
import './resume.css';

/**
 * 이력서 한 장. 템플릿마다 CSS(rv-t-<id>)와 배치(한 단, 두 단, 표, 칸)가 다르다.
 * 종이처럼 늘 밝은 색으로 그리고, 화면, 인쇄, PDF 캡처에서 같은 모양을 쓴다.
 */
export function ResumeSheet({ doc, template, accent, id }: { doc: ResumeDoc; template: ResumeTemplateId; accent: string; id?: string }) {
  const style = { '--rv-accent': accent } as CSSProperties;
  const cls = `rv-sheet rv-t-${template}`;
  if (template === 'standard') return <StandardSheet doc={doc} className={cls} style={style} id={id} />;
  if (template === 'twocol') {
    const side = doc.sections.filter((s) => s.kind === 'tags');
    const main = doc.sections.filter((s) => s.kind !== 'tags');
    return (
      <article className={cls} style={style} id={id}>
        <aside className="rv-side">
          {doc.photo && <img className="rv-photo" src={doc.photo} alt="" />}
          <Contacts doc={doc} />
          {side.map((s) => (
            <Section key={s.key} block={s} />
          ))}
        </aside>
        <div className="rv-main">
          <Head doc={doc} noPhoto noContacts />
          {main.map((s) => (
            <Section key={s.key} block={s} />
          ))}
        </div>
      </article>
    );
  }
  return (
    <article className={cls} style={style} id={id}>
      <Head doc={doc} />
      <div className="rv-body">
        {doc.sections.map((s) => (
          <Section key={s.key} block={s} />
        ))}
      </div>
    </article>
  );
}

function Contacts({ doc }: { doc: ResumeDoc }) {
  if (!doc.contacts.length) return null;
  return (
    <dl className="rv-contacts">
      {doc.contacts.map((c) => (
        <div key={c.label}>
          <dt>{c.label}</dt>
          <dd>{c.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Head({ doc, noPhoto, noContacts }: { doc: ResumeDoc; noPhoto?: boolean; noContacts?: boolean }) {
  return (
    <header className="rv-head">
      {!noPhoto && doc.photo && <img className="rv-photo" src={doc.photo} alt="" />}
      <div className="rv-who">
        <h1 className="rv-name">{doc.name || '이름'}</h1>
        {doc.headline && <p className="rv-headline">{doc.headline}</p>}
        {!noContacts && <Contacts doc={doc} />}
      </div>
    </header>
  );
}

function Entry({ e }: { e: ResumeEntry }) {
  return (
    <div className="rv-entry">
      <div className="rv-entry-head">
        <strong>{e.title}</strong>
        {e.meta && <span className="rv-meta">{e.meta}</span>}
      </div>
      {e.bullets.length > 0 && (
        <ul>
          {e.bullets.map((b, i) => (
            <li key={i}>{b}</li>
          ))}
        </ul>
      )}
      {e.link && <span className="rv-link">{e.link}</span>}
    </div>
  );
}

function Section({ block }: { block: ResumeBlock }) {
  return (
    <section className={`rv-sec rv-sec-${block.key} ${block.wide ? 'rv-wide' : ''}`}>
      <h2>{block.title}</h2>
      {block.kind === 'text' && <p className="rv-text">{block.text}</p>}
      {block.kind === 'tags' && (
        <ul className="rv-tags">
          {block.tags.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      )}
      {block.kind === 'entries' && block.entries.map((e, i) => <Entry key={i} e={e} />)}
    </section>
  );
}

/** 표준형: 사진 칸과 인적 사항 표, 섹션마다 표 */
function StandardSheet({ doc, className, style, id }: { doc: ResumeDoc; className: string; style: CSSProperties; id?: string }) {
  return (
    <article className={className} style={style} id={id}>
      <h1 className="rv-title">이 력 서</h1>
      <table className="rv-table rv-personal">
        <tbody>
          <tr>
            <td className="rv-photo-cell" rowSpan={Math.max(2, doc.contacts.length + 2)}>
              {doc.photo ? <img className="rv-photo" src={doc.photo} alt="" /> : <span>사진</span>}
            </td>
            <th>이름</th>
            <td>{doc.name}</td>
          </tr>
          <tr>
            <th>지원 분야</th>
            <td>{doc.headline}</td>
          </tr>
          {doc.contacts.map((c) => (
            <tr key={c.label}>
              <th>{c.label}</th>
              <td>{c.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {doc.sections.map((s) => (
        <section key={s.key} className="rv-sec">
          <h2>{s.title}</h2>
          {s.kind === 'text' && (
            <table className="rv-table">
              <tbody>
                <tr>
                  <td className="rv-text">{s.text}</td>
                </tr>
              </tbody>
            </table>
          )}
          {s.kind === 'tags' && (
            <table className="rv-table">
              <tbody>
                <tr>
                  <td>{s.tags.join(', ')}</td>
                </tr>
              </tbody>
            </table>
          )}
          {s.kind === 'entries' && (
            <table className="rv-table">
              <thead>
                <tr>
                  <th className="rv-col-period">기간</th>
                  <th className="rv-col-title">{s.key === 'education' ? '학교와 전공' : '내용'}</th>
                  <th>{s.key === 'education' ? '비고' : '한 일과 결과'}</th>
                </tr>
              </thead>
              <tbody>
                {s.entries.map((e, i) => {
                  const [org, period] = splitMeta(e.meta);
                  return (
                    <tr key={i}>
                      <td className="rv-col-period">{period}</td>
                      <td className="rv-col-title">
                        <strong>{e.title}</strong>
                        {org && <div className="rv-meta">{org}</div>}
                      </td>
                      <td>
                        {e.bullets.map((b, k) => (
                          <div key={k}>{b}</div>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      ))}
    </article>
  );
}

/** "동네 카페, 2023.03~2023.12"를 소속과 기간으로. 기간처럼 보이는 쪽(숫자로 시작)을 기간 칸에 */
function splitMeta(meta: string): [string, string] {
  const parts = meta.split(', ');
  const period = parts.filter((x) => /^\d|^\s*(19|20)\d{2}|년|월/.test(x));
  const rest = parts.filter((x) => !period.includes(x));
  return [rest.join(', '), period.join(', ')];
}
