# LITTTL. FARM. 백엔드 구성

이 폴더에는 `LITTTL. FARM.`의 Firestore 보안 규칙과 **Cloudflare Workers(무료 플랜)용 API 서버(`worker.js`)**가 들어 있습니다.

## 주요 파일

- `firestore.rules`: 회원, 나무, 구름, 일기, 응원, 공유 관리자 권한(`admins`, `adminRequests`), 전체 공지(`notices`) 데이터 접근 규칙입니다. (프로젝트 루트의 `firestore.rules`와 항상 동일한 내용으로 유지합니다.)
- `firebase.json`: `back/` 폴더 기준으로 규칙을 단독 배포할 때 사용하는 설정입니다.
- `worker.js`: 서귀포 보성리 벼락밭 기상 중계(`/api/weather`)와 **무료 Gemini API 기반 AI 일기 답장(`/api/diary-reply`)**을 처리하는 Cloudflare Worker 스크립트입니다.
- `wrangler.toml`: Cloudflare Worker 자동 배포 설정입니다. (`wrangler.toml.example`은 참고용 예시)

실제 서비스 데이터는 소스 코드에 저장하지 않고 Firebase Authentication과 Cloud Firestore에 보관하며, 기상 API 응답이나 일기 답장 요청은 별도 DB에 저장하지 않습니다.

---

## Firebase Hosting(`litttl-farm.web.app`)에서 AI 일기 답장 무료로 연결하기

Firebase Hosting은 정적 파일만 배포되므로, 신용카드 등록 없이 무료로 운영하려면 **Cloudflare Workers(무료 플랜)** + **Google AI Studio 무료 Gemini API(`gemini-3.1-flash-lite`)**를 연결합니다.

### 1단계. 무료 Gemini API 키 발급받기
1. [Google AI Studio API 키 페이지](https://aistudio.google.com/apikey)에 Google 계정으로 로그인합니다.
2. **`API 키 만들기`** 버튼을 눌러 무료 프로젝트용 API 키를 생성하고 복사해 둡니다. (무료 등급 할당량 내 비용 0원)

### 2단계. Cloudflare Worker 무료 배포하기 (카드 등록 불필요)

#### 방법 A. 웹 화면에서 복붙만으로 배포하기 (가장 쉬움)
1. [Cloudflare 대시보드](https://dash.cloudflare.com/)에 무료 가입 후 로그인합니다.
2. 왼쪽 메뉴에서 **`Compute (Workers)` → `Workers & Pages`**로 들어가 **`Create`** → **`Create Worker`**(또는 `Start with Hello World!`)를 누릅니다.
3. Worker 이름을 `litttl-farm-api` 등으로 정하고 **`Deploy`**를 누른 뒤, **`Edit code`** 화면으로 들어갑니다.
4. 기존 코드를 모두 지우고 이 폴더의 **`back/worker.js` 파일 내용 전체를 복사해 붙여넣은 뒤** 오른쪽 위 **`Deploy`**를 누릅니다.
5. Worker 관리 화면 상단의 **`Settings` → `Variables and Secrets`**로 이동해 **`+ Add`**를 누릅니다.
   - Type: **`Secret`** 선택 (외부에 노출되지 않도록 암호화 저장)
   - Variable name: `GEMINI_API_KEY`
   - Value: 1단계에서 복사한 Gemini API 키 붙여넣기
   - **`Deploy`**로 저장합니다.
6. Worker 상단에 표시된 주소(예: `https://litttl-farm-api.내계정.workers.dev`)를 복사하고, 브라우저에서 해당 주소를 열어 `{"ok":true,"service":"litttl-farm-api",...}`가 나오면 성공입니다.

#### 방법 B. GitHub 저장소 연결로 자동 배포하기 (수작업 최소화)
이미 `back/wrangler.toml`과 `.github/workflows/cloudflare-worker-deploy.yml`이 준비되어 있으므로, 아래 두 방식 중 하나만 연결하면 이후 `back/worker.js`가 GitHub `main` 브랜치에 올라갈 때마다 자동으로 배포됩니다.

1. **Cloudflare 대시보드에서 바로 GitHub 연결 (가장 쉬움, 토큰 등록 불필요)**
   - Cloudflare 대시보드 → **`Workers & Pages`** → **`litttl-farm-api`** → **`Settings`** → **`Build`**(또는 `Git integration`) → **`Connect`** 선택
   - GitHub 저장소(`yangdk02/litttl-farm`), 브랜치 **`main`**, **Root directory(경로)**를 **`back`**으로 지정해 연결합니다.
   - 기존 **`Settings → Variables and Secrets`**에 등록된 `GEMINI_API_KEY`는 그대로 유지됩니다.
2. **GitHub Actions 워크플로(`.github/workflows/cloudflare-worker-deploy.yml`) 사용**
   - GitHub 저장소의 **`Settings → Secrets and variables → Actions`**에 아래 두 개의 Secret을 추가합니다.
     - `CLOUDFLARE_API_TOKEN` (Cloudflare `My Profile → API Tokens → Create Token → Edit Cloudflare Workers` 템플릿으로 발급)
     - `CLOUDFLARE_ACCOUNT_ID` (Cloudflare Workers 오른쪽 사이드바의 `Account ID`)

#### 방법 C. 터미널(`wrangler`)로 수동 배포하기
```bash
cd back
npx wrangler login
npx wrangler secret put GEMINI_API_KEY
npx wrangler deploy
```

### 3단계. 프론트엔드 설정(`front/js/config.js`)에 Worker 주소 연결하기
1. 프로젝트의 `front/js/config.js` 파일을 엽니다.
2. `diaryReplyEndpoint` 값을 방금 만든 Worker 주소 뒤에 `/api/diary-reply`를 붙인 주소로 바꿉니다. (원하시면 `weather.endpoint`도 같은 방식으로 `/api/weather`를 넣을 수 있습니다.)
   ```js
   weather: { place: "벼락밭", endpoint: "https://litttl-farm-api.내계정.workers.dev/api/weather" },
   diaryReplyEndpoint: "https://litttl-farm-api.내계정.workers.dev/api/diary-reply",
   ```
3. 프로젝트 루트에서 검증 후 Firebase Hosting을 다시 배포합니다.
   ```bash
   npm run lint
   npm test
   npm run build
   npm run check:deploy
   npm run deploy
   ```

이제 `litttl-farm.web.app` 호스팅 화면에서 일기를 작성해도 Cloudflare Worker와 무료 Gemini API를 통해 나무의 답장이 정상 도착합니다.

---

## Firestore 보안 규칙 단독 배포

프로젝트 루트에서 `npm run deploy`를 실행하거나, 이 폴더에서 아래 명령으로 보안 규칙만 배포합니다.

```bash
firebase deploy --only firestore:rules
```
