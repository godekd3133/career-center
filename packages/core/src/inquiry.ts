/**
 * 조건 문의 문장: 공고의 근무 시간이 "협의"처럼 흐릴 때, 전화 대신 문자나 이메일로 보낼 정중한 문의 문장.
 * AI 없이 사용자가 고른 것만 넣어 만든다. 지원자 말투는 회사에 보내는 글이라 합니다체로 쓴다.
 */

export type InquiryTopic = 'hours' | 'start' | 'overtime' | 'weekend' | 'remote' | 'contract';
export type InquiryChannel = 'sms' | 'email';

export const INQUIRY_TOPICS: { id: InquiryTopic; label: string; ask: string }[] = [
  { id: 'hours', label: '근무 시간', ask: '하루 근무 시간이 몇 시부터 몇 시까지인지' },
  { id: 'start', label: '출근 시각', ask: '출근 시각을 조금 앞당기거나 늦출 수 있는지' },
  { id: 'overtime', label: '야근', ask: '야근이 있다면 한 달에 어느 정도인지' },
  { id: 'weekend', label: '주말 근무', ask: '주말이나 휴일 근무가 있는지' },
  { id: 'remote', label: '재택', ask: '재택근무를 할 수 있는 날이 있는지' },
  { id: 'contract', label: '고용 형태', ask: '고용 형태(정규직, 계약직)와 수습 기간이 어떻게 되는지' },
];

// 근무 조건 칸 근처에 "협의", "면접 후 결정"처럼 흐리게 적힌 말
const VAGUE = /협의|추후\s*(안내|결정|공지)|면접\s*(시|후)\s*(결정|협의|안내)|회사\s*내규|내규에\s*따름/;
const TOPIC_WORDS: [InquiryTopic, RegExp][] = [
  ['hours', /근무\s*시간|근무\s*요일|근무\s*형태|근로\s*시간|시간\s*협의/],
  ['start', /출근\s*(시간|시각)|출퇴근/],
  ['overtime', /야근|초과\s*근무|연장\s*근무/],
  ['weekend', /주말|휴일\s*근무|토요일/],
  ['remote', /재택|원격/],
  ['contract', /고용\s*형태|근무\s*형태|정규직\s*전환|수습/],
];

/**
 * 공고에서 흐리게 적힌 근무 조건. 그 줄에 "협의" 같은 말과 조건 낱말이 함께 있을 때만 고른다.
 * 미리 골라 두는 데만 쓰고, 보낼지는 사용자가 정한다
 */
export function vagueConditions(postingText: string): InquiryTopic[] {
  const out = new Set<InquiryTopic>();
  const lines = postingText.split(/\n/);
  lines.forEach((line, i) => {
    if (!VAGUE.test(line)) return;
    const own = TOPIC_WORDS.filter(([, re]) => re.test(line));
    // "근무시간" 다음 줄에 "협의 후 결정"만 따로 적힌 공고가 많아서, 그 줄이 짧고 조건 낱말도 "연봉:" 같은 다른 칸 이름도 없으면 앞줄을 본다
    const labeled = /^[^:：]{1,12}[:：]/.test(line.trim());
    const found = own.length || labeled || line.trim().length > 15 ? own : TOPIC_WORDS.filter(([, re]) => re.test(lines[i - 1] ?? ''));
    for (const [topic] of found) out.add(topic);
  });
  return INQUIRY_TOPICS.map((t) => t.id).filter((id) => out.has(id));
}

export interface InquiryArgs {
  company: string;
  role: string;
  topics: InquiryTopic[];
  channel: InquiryChannel;
  /** 보내는 사람 이름. 비어 있으면 괄호 빈칸 */
  name?: string;
  /** 공고에 "협의"로 적혀 있던 조건 (이유 문장을 그에 맞게 쓴다) */
  vague?: InquiryTopic[];
}

/** 문의 문장. 이메일이면 제목도 */
export function inquiryMessage(a: InquiryArgs): { subject: string; body: string } {
  const picked = INQUIRY_TOPICS.filter((t) => a.topics.includes(t.id));
  const name = a.name?.trim() || '(이름)';
  const target = [a.company.trim(), a.role.trim()].filter(Boolean).join(' ');
  const where = target ? `${target} 채용공고` : '채용공고';
  const vague = picked.some((t) => a.vague?.includes(t.id));
  const reason = vague ? '공고에 협의로 적혀 있어서' : '공고만으로는 정확히 알기 어려워서';
  const asks = picked.length ? picked.map((t) => `- ${t.ask}`).join('\n') : '- (궁금한 것)';
  const subject = `[지원 전 문의] ${a.role.trim() || '채용'} 근무 조건 문의드립니다 (${name})`;
  if (a.channel === 'sms') {
    return {
      subject: '',
      body: [
        `안녕하세요. ${where}를 보고 지원을 준비하고 있는 ${name}입니다.`,
        `${reason} 지원 전에 여쭙고 싶은 것이 있습니다.`,
        asks,
        '정확히 알고 지원해야 회사도 저도 시간을 아낄 수 있을 것 같아 문자로 여쭙습니다. 편하실 때 답 주시면 감사하겠습니다.',
      ].join('\n'),
    };
  }
  return {
    subject,
    body: [
      '안녕하세요, 채용 담당자님.',
      `${where}를 보고 지원을 준비하고 있는 ${name}입니다.`,
      '',
      `${reason}, 지원하기 전에 아래 내용을 여쭙고 싶습니다.`,
      asks,
      '',
      '정확히 알고 지원해야 회사도 저도 시간을 아낄 수 있을 것 같아 메일로 먼저 여쭙습니다.',
      '바쁘신 중에 번거롭게 해 드려 죄송합니다. 편하실 때 답장 주시면 감사하겠습니다.',
      '',
      `${name} 드림`,
    ].join('\n'),
  };
}
