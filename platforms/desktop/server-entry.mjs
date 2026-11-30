// 데스크톱 앱용 서버 시작점. build-server.mjs가 이 파일에서부터 서버를 한 파일로 묶는다.
// 서버는 자기 파일 위치에서 웹 빌드(../../web/dist)를 찾는데, 묶인 파일은 자리가 달라서 여기서 CC_WEB_DIST를 따로 붙인다.
// 서버는 process.argv[1]이 자기 파일일 때 스스로 듣기 시작한다. main.cjs가 이 묶음 파일을 argv[1]로 넘겨 띄운다.
import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app } from '../../apps/server/src/index.ts';

const webDist = process.env.CC_WEB_DIST;
if (webDist && existsSync(join(webDist, 'index.html'))) {
  app.use(express.static(webDist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(join(webDist, 'index.html')));
}
