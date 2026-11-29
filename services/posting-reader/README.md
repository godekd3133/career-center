# posting-reader

채용공고 한 건의 원문을 읽어 **주요 업무, 자격요건, 우대사항, 복지, 채용 절차, 회사 소개**로 나눠 돌려주는 작은 서버예요.
커리어센터는 YIO에서 공고 목록을 받지만, 국내 사이트 공고 대부분은 본문이 비어 있어요. 사용자가 공고를 열거나 목표로 고를 때 이 서버가 그 한 건의 원문을 읽어 와요.
그 밖에 회사 채용 사이트에 지금 열린 공고 목록과 공고 본문, 공고를 낸 회사의 홈페이지와 로고, 채용 사이트에 실린 회사 소개도 읽어요.

- 커리어센터, YIO와 코드를 나누지 않는 독립 서버예요 (Node 22 내장 기능만 써요, 의존 패키지 없음).
- 미리 대량으로 모으지 않아요. 공고 원문은 요청이 온 한 건만 읽고, 회사 채용 사이트는 요청이 올 때 공개 공고 목록을 읽어요.
- 읽은 것은 메모리에만 두고 공고 원문은 24시간, 회사 채용 사이트의 공고 목록은 3시간, 그 공고 본문은 24시간, 회사 정보는 7일 동안 다시 써요.

## 읽는 사이트

### 채용공고 원문 (`/v1/posting`)

| 사이트 | 본문 위치 |
|---|---|
| 원티드 | 페이지 데이터의 주요업무, 자격요건, 우대사항 칸 |
| 점핏 | 공고 페이지 |
| 사람인 | 상세 본문 프레임 (`relay/view-detail`) |
| 잡코리아 | 상세 본문 프레임 (`GI_Read_Comt_Ifrm`) |
| 인크루트 | 상세 본문 프레임 (`jobpostcont.asp`, EUC-KR) |

잡플래닛은 자동 읽기를 막고 있어서(403) 읽지 않아요. 커리어센터 서버는 같은 공고가 다른 사이트에 올라와 있으면 그쪽 원문을 읽어요.
본문을 그림으로만 올린 공고는 글 대신 공고 그림 주소를 12장까지 돌려줘요(`imageUrls`). 로고, 아이콘, 워터마크 같은 장식 그림과 가로 200px, 세로 80px보다 작게 적힌 그림은 빼요.
글도 그림도 찾지 못하면 422로 알려 주고, 앱은 본문을 붙여 넣을 칸을 보여 줘요.

### 회사 채용 사이트 (`/v1/company-jobs`, `/v1/career-jobs`, `/v1/company-job`)

대기업 본 채용은 자기 채용 사이트에만 올라오는 경우가 많아서 그 사이트의 공개 공고 목록을 읽어요. 삼성부터 KT 그룹까지 열한 곳과 잡알리오는 `src/careers/sites/`에 사이트마다 파일이 하나씩 있고, 나머지는 `more.ts`와 `foreign.ts`에 모여 있어요. 어느 묶음에 넣을지는 `src/careers/sites.ts`에서 정해요.

| 묶음 | 사이트 |
|---|---|
| 대기업 | 삼성, LG, SK, 현대자동차, 롯데, CJ, 한화, 네이버, 카카오, 쿠팡, KT 그룹, HD현대, 두산, 토스, 스마일게이트, 크래프톤, 당근, 하이브, 무신사, CJ올리브영, 카카오페이, 카카오모빌리티, 11번가, 한글과컴퓨터, 네오위즈 |
| 공공기관 | 잡알리오 |
| 외국계 | Amazon과 Greenhouse, Ashby, Lever, Workday로 채용하는 회사 (`foreign.ts`). 한국 근무 공고만 남겨요 |
| 스타트업 | 그리팅으로 채용하는 회사와 센드버드 (`more.ts`의 `STARTUP_SITES`) |

- 공고 본문까지 읽는 곳은 삼성, LG, SK, 현대자동차, 롯데, CJ, 한화, 네이버, 카카오, 쿠팡, KT 그룹이에요. 다른 사이트는 목록만 읽고, 본문을 물으면 404로 돌려줘요.
- 현대자동차는 화면이 대기열 뒤에 있어 화면 대신 채용 사이트 API로 목록과 본문을 읽어요. 쿠팡은 coupang.jobs가 봇을 막아서 쿠팡이 공고를 올리는 Greenhouse 공개 API로 읽어요.
- 회사 이름으로 찾을 때 대기업 묶음은 계열사 이름이 맞는 공고가 없으면 그룹 공고를 모두 보여 주고, 다른 묶음은 이름이 맞는 공고만 보여 줘요.
- 막혀 있어 넣지 않은 곳도 있어요. 포스코, 넥슨, 우아한형제들, 지방공기업(클린아이)은 robots.txt가 막았고, 기아는 대기열이 있고, 엔씨소프트와 Microsoft는 403으로 막아요. 피플앤잡, Google, Meta, SmartRecruiters는 robots.txt나 이용 조건 때문에 뺐어요. 이 가운데 기아, 포스코, 넥슨, 엔씨소프트, 우아한형제들, Google, Microsoft, Meta 공고는 커리어센터 서버가 묶음별로 둘러볼 때 YIO에서 채워요 (`apps/server/src/yio.ts`의 `BOARD_EXTRA`).

### 회사 정보 (`/v1/homepage`, `/v1/company`)

공고 주소를 주면 그 공고 페이지나 회사 소개 페이지에서 홈페이지, 로고, 규모(기업구분, 사원 수)를 읽어요. 원티드는 회사 페이지를, 잡코리아는 기업 검색으로 찾은 회사 페이지를 읽어요. 잡코리아와 사람인 페이지에서는 업종, 대표자, 설립일, 주소, 사업 내용, 매출액도 함께 읽어요.
회사 이름만 주면 잡코리아와 사람인 기업 검색에서 이름이 똑같은 회사를 찾아요. 사이트마다 이름만 같은 다른 회사일 수 있어서, 사이트별로 읽은 회사 소개는 `factSets`에 따로 담아요.

## 예의

- `CareerCenterBot/0.1` 이름으로 읽고, 사이트의 `robots.txt`가 막은 주소는 읽지 않아요. 회사 채용 사이트의 목록 API도 같은 규칙을 따라요.
- 같은 사이트에는 요청 사이에 2초 간격을 둬요 (`READER_GAP_MS`).
- 사이트가 막으면(403, 429) 우회하지 않고 실패로 돌려줘요.
- 위에 적은 사이트의 https 주소만 읽고, 다른 주소로 넘겨 보내면 그 주소도 다시 확인해요. 받는 글이 너무 크면 도중에 끊어요.

## API

서버에 `READER_TOKEN`을 넣었으면 모든 `/v1` 요청에 `Authorization: Bearer <READER_TOKEN>`이 필요해요 (없거나 틀리면 401).

```
GET /health

GET /v1/posting?url=<공고 주소>
→ 200 { posting: { url, source, title, sections, text, images, imageUrls, postingText } }
→ 400 주소가 틀렸거나 https가 아님, 422 지원하지 않는 사이트나 본문 없음, 451 사이트가 막음, 404 마감

GET /v1/company-jobs?company=<회사 이름>
→ 200 { results: [{ site, jobs }] }

GET /v1/career-jobs?group=<대기업|공공기관|외국계|스타트업>&q=<검색어>
→ 200 { jobs, sites: [{ id, label, group, count, ready }] }

GET /v1/company-job?id=<사이트 id>-<원래 id>        예: samsung-23324
→ 200 { detail: { text, images } }, 404 본문 없음

GET /v1/homepage?url=<공고 주소>
GET /v1/company?name=<회사 이름>
→ 200 { homepage, logo, size, employees, facts, factSets }
```

- `sections`는 `duties`, `requirements`, `preferred`, `benefits`, `process`, `intro` 칸이에요. `postingText`는 칸을 둘 이상 찾으면 `[주요 업무]` 같은 머리말을 붙여 한 글로 묶은 것이고, 아니면 본문 전체예요. 그림만 있는 공고면 비어 있어요.
- `/v1/career-jobs`는 `group`을 비우면 모든 묶음을 봐요. 처음 읽는 데 12초가 넘는 사이트는 `ready: false`로 빼고 돌려주고, 뒤에서 계속 읽어 다음 요청 때 넣어요.
- 공고 한 건(`jobs`의 한 줄)은 `{ id, company, title, career, field, location, employment, startDate, deadline, url }`이고, `/v1/career-jobs`에서는 `site`와 `group`이 더 붙어요. 커리어센터 서버는 이 id 앞에 `career-`를 붙여 앱에 넘기고, 상세를 열 때 떼어 `/v1/company-job`에 물어요.

## 커리어센터 서버에서 쓰는 곳

`apps/server/src/yio.ts`와 `apps/server/src/company/sources.ts`가 불러요. 커리어센터 서버 `.env`에 `READER_ORIGIN`이 없으면 부르지 않아요.

- `/v1/posting`: 본문이 빈 공고의 상세, 목표의 공고 원문 화면 (`GET /api/jobs/original`)
- `/v1/company-jobs`, `/v1/career-jobs`: 공고 검색, 채용공고 화면의 '회사 채용 사이트에서 바로 보기' (`GET /api/jobs/careers`), 맞춤 추천
- `/v1/company-job`: id가 `career-`로 시작하는 공고의 상세
- `/v1/homepage`, `/v1/company`: 회사 로고와 홈페이지, 공고 상세 회사 정보 카드의 채용 사이트 회사 소개. 공고 목록에 나온 회사의 정보와 로고를 미리 받아 둘 때(`apps/server/src/warm/`)도 부르는데, 이때는 기본으로 하루 60번까지만 불러요.

앱에서 공고가 어떻게 흘러가는지는 [채용공고 흐름](../../docs/wiki/채용공고-흐름.md)에 있어요.

## 개발

```bash
npm run dev      # 루트에서 npm install 한 뒤, services/posting-reader에서 (기본 포트 4420, PORT로 바꿔요)
npm test         # 루트의 npm test에도 들어 있어요
```

`READER_TOKEN` 없이 켜면 토큰을 묻지 않아요. 로컬 개발에서만 이렇게 써요.
로컬 커리어센터 서버에 붙이려면 `.env`에 `READER_ORIGIN=http://localhost:4420`을 넣어요.

## Azure 배포

다시 실행하면 코드만 새로 올려요.
이름과 지역은 `RG`, `LOCATION`, `PLAN`, `APP` 환경 변수로 바꿀 수 있어요.
스크립트가 끝에 실제 `READER_ORIGIN`을 알려 줘요. 커리어센터 서버 `.env`에 이렇게 넣어요.

```
```

무료 요금제는 한동안 요청이 없으면 잠들어서, 첫 요청이 20초 넘게 걸릴 수 있어요. 그래서 커리어센터 서버가 켜질 때와 10분마다 `/health`를 불러 깨워 둬요.
