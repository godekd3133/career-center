import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';
import type { IncomingMessage } from 'node:http';

/**
 * 바깥 주소를 안전하게 가져오기 (SSRF 막기).
 * - https만 가져온다
 * - 이름을 풀어 나온 주소가 사설, 루프백, 링크 로컬 같은 내부 주소면 연결하지 않는다.
 *   연결할 때 쓰는 주소를 그 자리에서 확인하므로, 확인한 뒤 DNS 답을 바꾸는 수법도 막힌다
 * - 리다이렉트는 따라가지 않고 직접 받아서, 갈 곳마다 같은 확인을 다시 한다
 * - 받는 도중에 크기 한도를 넘으면 바로 끊는다 (content-length를 믿지 않는다)
 */

export class BlockedUrlError extends Error {}
export class TooLargeError extends Error {}

const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8], // 이 네트워크
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // CGNAT
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // 링크 로컬 (클라우드 메타데이터 주소 포함)
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4], // 멀티캐스트
  ['240.0.0.0', 4], // 예약, 브로드캐스트
] as const)
  blocked.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001:db8::', 32],
  ['fc00::', 7], // 고유 로컬
  ['fe80::', 10], // 링크 로컬
  ['fec0::', 10],
  ['ff00::', 8], // 멀티캐스트
] as const)
  blocked.addSubnet(net, prefix, 'ipv6');

/** IPv6 안에 담긴 IPv4 (::ffff:a.b.c.d, ::a.b.c.d, 64:ff9b::a.b.c.d)를 꺼낸다 */
function embeddedV4(ip: string): string | null {
  const m = ip.toLowerCase().match(/^(?:::ffff:(?:0:)?|::|64:ff9b::)(.+)$/);
  if (!m) return null;
  const rest = m[1];
  if (isIP(rest) === 4) return rest;
  const hex = rest.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (!hex) return null;
  const hi = parseInt(hex[1], 16);
  const lo = parseInt(hex[2], 16);
  return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
}

/** 바깥에서 닿을 수 없는(닿으면 안 되는) 주소인가. IP가 아니면 막는다 */
export function isPrivateIp(raw: string): boolean {
  const ip = raw.replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  const v = isIP(ip);
  if (v === 4) return blocked.check(ip, 'ipv4');
  if (v === 6) {
    const v4 = embeddedV4(ip);
    if (v4) return blocked.check(v4, 'ipv4');
    return blocked.check(ip, 'ipv6');
  }
  return true;
}

type Lookup = typeof dnsLookup;
type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/** 이름을 풀되, 내부 주소가 하나라도 섞여 있으면 실패로 돌려준다 (연결 직전에 쓰인다) */
export function guardedLookup(resolve: Lookup = dnsLookup) {
  return (hostname: string, options: { all?: boolean; family?: number }, cb: LookupCallback) => {
    resolve(hostname, { ...options, all: true }, (err, addrs) => {
      if (err) return cb(err, []);
      const list = addrs as LookupAddress[];
      if (!list.length || list.some((a) => isPrivateIp(a.address))) {
        return cb(Object.assign(new BlockedUrlError(`내부 주소로는 연결하지 않아요: ${hostname}`), { code: 'EBLOCKED' }), []);
      }
      if (options.all) cb(null, list);
      else cb(null, list[0].address, list[0].family);
    });
  };
}

/** 주소 자체로 막을 수 있는 것: https가 아님, 내부 IP를 바로 적음, 사용자 정보나 특이한 포트 */
export function checkUrl(raw: string | URL): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new BlockedUrlError('주소가 올바르지 않아요.');
  }
  if (u.protocol !== 'https:') throw new BlockedUrlError('https 주소만 가져와요.');
  if (u.username || u.password) throw new BlockedUrlError('사용자 정보가 든 주소는 가져오지 않아요.');
  if (u.port && u.port !== '443') throw new BlockedUrlError('기본 포트가 아닌 주소는 가져오지 않아요.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && isPrivateIp(host)) throw new BlockedUrlError('내부 주소는 가져오지 않아요.');
  if (/^(localhost|.*\.localhost|.*\.local|.*\.internal)$/i.test(host)) throw new BlockedUrlError('내부 주소는 가져오지 않아요.');
  return u;
}

/** 한 번의 요청 결과 (리다이렉트를 따라가지 않은 것) */
export interface Hop {
  status: number;
  headers: Record<string, string | undefined>;
  body: AsyncIterable<Uint8Array>;
  /** 남은 본문을 버리고 연결을 닫는다 */
  close(): void;
}
export type Transport = (url: URL, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Hop>;

/** 기본 전송: node:https + 연결 직전 주소 확인 */
export const httpsTransport: Transport = (url, init) =>
  new Promise((resolve, reject) => {
    const req = request(url, { method: 'GET', headers: init.headers, lookup: guardedLookup() as never, signal: init.signal }, (res: IncomingMessage) => {
      const headers: Record<string, string | undefined> = {};
      for (const [k, v] of Object.entries(res.headers)) headers[k] = Array.isArray(v) ? v.join(', ') : v;
      resolve({ status: res.statusCode ?? 0, headers, body: res, close: () => res.destroy() });
    });
    req.on('error', reject);
    req.end();
  });

export interface SafeFetchOptions {
  accept?: string;
  userAgent?: string;
  /** 본문 최대 크기 (바이트) */
  maxBytes: number;
  timeoutMs?: number;
  maxRedirects?: number;
  /** 갈 수 있는 이름인지. 주면 첫 주소와 리다이렉트로 가는 곳마다 다시 확인한다 */
  allowHost?: (hostname: string) => boolean;
  transport?: Transport;
}
export interface SafeResponse {
  status: number;
  type: string;
  body: Buffer;
  finalUrl: string;
}

const REDIRECT = new Set([301, 302, 303, 307, 308]);

/**
 * 바깥 주소를 가져온다. 막힌 주소면 BlockedUrlError, 너무 크면 TooLargeError.
 * 2xx가 아니어도 본문 없이 상태만 돌려준다.
 */
export async function safeFetch(raw: string, opts: SafeFetchOptions): Promise<SafeResponse> {
  const transport = opts.transport ?? httpsTransport;
  const signal = AbortSignal.timeout(opts.timeoutMs ?? 8000);
  const headers: Record<string, string> = { 'Accept-Encoding': 'identity' };
  if (opts.accept) headers.Accept = opts.accept;
  if (opts.userAgent) headers['User-Agent'] = opts.userAgent;
  const allowed = (u: URL) => {
    if (opts.allowHost && !opts.allowHost(u.hostname.toLowerCase())) throw new BlockedUrlError('받지 않는 주소예요.');
    return u;
  };
  let url = allowed(checkUrl(raw));
  for (let hops = 0; ; hops++) {
    const res = await transport(url, { headers, signal });
    if (REDIRECT.has(res.status)) {
      res.close();
      const loc = res.headers.location;
      if (!loc) throw new BlockedUrlError('갈 곳이 없는 리다이렉트예요.');
      if (hops >= (opts.maxRedirects ?? 3)) throw new BlockedUrlError('리다이렉트가 너무 많아요.');
      url = allowed(checkUrl(new URL(loc, url)));
      continue;
    }
    const type = res.headers['content-type'] ?? '';
    if (res.status < 200 || res.status >= 300) {
      res.close();
      return { status: res.status, type, body: Buffer.alloc(0), finalUrl: url.toString() };
    }
    if (Number(res.headers['content-length'] || 0) > opts.maxBytes) {
      res.close();
      throw new TooLargeError('응답이 너무 커요.');
    }
    const chunks: Buffer[] = [];
    let size = 0;
    try {
      for await (const chunk of res.body) {
        size += chunk.length;
        if (size > opts.maxBytes) throw new TooLargeError('응답이 너무 커요.');
        chunks.push(Buffer.from(chunk));
      }
    } finally {
      res.close();
    }
    return { status: res.status, type, body: Buffer.concat(chunks), finalUrl: url.toString() };
  }
}
