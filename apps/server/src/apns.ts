import { connect, constants, type ClientHttp2Session } from 'node:http2';
import { createPrivateKey, sign, type KeyObject } from 'node:crypto';
import { readFileSync } from 'node:fs';

/**
 * iOS 앱 푸시 (APNs). 웹 푸시가 닿지 않는 휴대폰 앱에 새 공고 같은 서버 알림을 보낸다.
 * Apple에서 받은 푸시 키(.p8)로 토큰을 만들어 보낸다. 새 라이브러리 없이 http2와 ES256 서명만 쓴다.
 *
 * 환경 변수
 * - APNS_KEY_PATH: .p8 파일 경로 (또는 APNS_KEY에 내용을 그대로)
 * - APNS_KEY_ID, APNS_TEAM_ID: Apple Developer에서 키를 만들 때 나오는 값
 * - APNS_TOPIC: 앱 번들 id (기본 app.careercenter.mobile)
 * 넷 중 키, 키 id, 팀 id가 없으면 APNs는 꺼진 채로 둔다
 */

export type ApnsEnv = 'production' | 'sandbox';
const HOSTS: Record<ApnsEnv, string> = { production: 'https://api.push.apple.com', sandbox: 'https://api.sandbox.push.apple.com' };

/** APNs 기기 토큰: 16진수 64자 (앞으로 길어질 수 있어 200자까지) */
export const APNS_TOKEN_RE = /^[0-9a-fA-F]{64,200}$/;

interface Config {
  key: KeyObject;
  keyId: string;
  teamId: string;
  topic: string;
}

let config: Config | null | undefined;
/** 테스트용: 설정과 연결을 비운다 */
export function resetApns() {
  config = undefined;
  jwt = null;
  for (const s of Object.values(sessions)) s?.close();
  sessions = {};
}

function readConfig(): Config | null {
  if (config !== undefined) return config;
  const keyId = process.env.APNS_KEY_ID?.trim();
  const teamId = process.env.APNS_TEAM_ID?.trim();
  let pem = process.env.APNS_KEY?.replace(/\\n/g, '\n');
  try {
    if (!pem && process.env.APNS_KEY_PATH) pem = readFileSync(process.env.APNS_KEY_PATH, 'utf8');
  } catch (err) {
    console.warn('apns: 키 파일을 읽지 못했어요', (err as Error).message);
  }
  if (!keyId || !teamId || !pem) return (config = null);
  try {
    config = { key: createPrivateKey(pem), keyId, teamId, topic: process.env.APNS_TOPIC?.trim() || 'app.careercenter.mobile' };
  } catch (err) {
    console.warn('apns: 키 형식이 맞지 않아요', (err as Error).message);
    config = null;
  }
  return config;
}

export const apnsEnabled = () => !!readConfig();

let jwt: { token: string; at: number } | null = null;
/** APNs 인증 토큰. Apple은 20분에서 60분 사이에 새로 만들라고 해서 40분마다 바꾼다 */
function authToken(c: Config, now = Date.now()): string {
  if (jwt && now - jwt.at < 40 * 60_000) return jwt.token;
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const input = `${b64({ alg: 'ES256', kid: c.keyId })}.${b64({ iss: c.teamId, iat: Math.floor(now / 1000) })}`;
  const sig = sign('sha256', Buffer.from(input), { key: c.key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  jwt = { token: `${input}.${sig}`, at: now };
  return jwt.token;
}

let sessions: Partial<Record<ApnsEnv, ClientHttp2Session>> = {};
function session(env: ApnsEnv): ClientHttp2Session {
  const cur = sessions[env];
  if (cur && !cur.closed && !cur.destroyed) return cur;
  const s = connect(process.env.APNS_HOST_OVERRIDE || HOSTS[env]);
  s.on('error', () => s.destroy());
  s.on('goaway', () => s.close());
  // 한 시간에 한 번 보내니 연결을 계속 붙잡아 두지 않는다
  s.setTimeout(5 * 60_000, () => s.close());
  sessions[env] = s;
  return s;
}

export interface ApnsMessage {
  title: string;
  body: string;
  /** 알림을 누르면 열 앱 안 주소 (#/inbox 같은) */
  url: string;
  /** 같은 종류 알림을 하나로 묶는 이름 (아직 안 본 앞 알림을 바꾼다) */
  collapseId?: string;
  /** 이 시간(초) 안에 전하지 못하면 버린다 */
  ttl?: number;
}

/** sent: 보냄, gone: 토큰이 더 이상 쓸 수 없음(지운다), wrong-env: 다른 서버(개발용/출시용)의 토큰, error: 이번엔 실패 */
export type ApnsResult = 'sent' | 'gone' | 'wrong-env' | 'error';

export function sendApns(token: string, env: ApnsEnv, msg: ApnsMessage, now = Date.now()): Promise<ApnsResult> {
  const c = readConfig();
  if (!c || !APNS_TOKEN_RE.test(token)) return Promise.resolve('error');
  const payload = JSON.stringify({ aps: { alert: { title: msg.title, body: msg.body }, sound: 'default' }, url: msg.url });
  const headers: Record<string, string> = {
    [constants.HTTP2_HEADER_METHOD]: 'POST',
    [constants.HTTP2_HEADER_PATH]: `/3/device/${token}`,
    authorization: `bearer ${authToken(c, now)}`,
    'apns-topic': c.topic,
    'apns-push-type': 'alert',
    'apns-priority': '10',
    'apns-expiration': String(Math.floor(now / 1000) + (msg.ttl ?? 12 * 3600)),
    'content-type': 'application/json',
  };
  if (msg.collapseId) headers['apns-collapse-id'] = msg.collapseId.slice(0, 64);
  return new Promise((resolve) => {
    let req;
    try {
      req = session(env).request(headers);
    } catch {
      return resolve('error');
    }
    let status = 0;
    let data = '';
    req.setTimeout(15_000, () => req.close(constants.NGHTTP2_CANCEL));
    req.on('response', (h) => (status = Number(h[constants.HTTP2_HEADER_STATUS])));
    req.setEncoding('utf8');
    req.on('data', (d: string) => (data += d));
    req.on('error', () => resolve('error'));
    req.on('close', () => resolve(apnsResult(status, data)));
    req.end(payload);
  });
}

/** APNs 답을 결과로 바꾼다 */
export function apnsResult(status: number, body: string): ApnsResult {
  if (status === 200) return 'sent';
  let reason = '';
  try {
    reason = (JSON.parse(body) as { reason?: string }).reason ?? '';
  } catch {
    /* 본문이 없거나 JSON이 아님 */
  }
  if (status === 410 || reason === 'Unregistered') return 'gone';
  // 개발용으로 만든 앱의 토큰을 출시용 서버에 보내면(또는 반대) BadDeviceToken이 온다
  if (reason === 'BadDeviceToken') return 'wrong-env';
  if (status === 403 || status === 400) console.warn('apns', status, reason);
  return 'error';
}
