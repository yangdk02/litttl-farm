/* ============ 여기부터 자유롭게 고쳐 쓰세요 ============ */
var CONFIG = {

  // 회원 서버(Firebase) 설정. 비워두면 로컬 개발 저장소로 실행됩니다.
  // 파일 맨 위 안내대로 Firebase에서 받은 값을 넣으면 실제 회원가입과 공유가 켜집니다.
  firebase: { apiKey: "AIzaSyDA5dygbs-8VTtmqHD14E1lEZ5RLAOQNJI", authDomain: "litttl-farm.firebaseapp.com", projectId: "litttl-farm", appId: "1:601887480245:web:fe8b1a73d19ca40c4521fc", firestoreDatabaseId: "ai-studio-litttl-70fd022f-0950-436d-b112-bd924ccec57d", storageBucket: "litttl-farm.firebasestorage.app", messagingSenderId: "601887480245", measurementId: "G-W1YW38ZSGB" },

  // 벼락밭 날씨와 AI 나무 답장 서버 주소
  // Firebase Hosting(정적 호스팅)처럼 /api/diary-reply가 404일 때는 아래 Cloudflare Worker 주소로 자동 연결됩니다.
  weather: { place: "벼락밭", endpoint: "/api/weather" },
  diaryReplyEndpoint: "/api/diary-reply",
  diaryReplyFallbackEndpoint: "https://litttl-farm-api.yangdk02.workers.dev/api/diary-reply",

  // 정식 공개 전에 실제 운영자명과 문의 이메일을 입력합니다.
  legal: { operatorName: "리틀(주)농업회사법인", representative: "양성순", contactEmail: "unclelitttl@gmail.com", effectiveDate: "2026-11-17" },

  // 숲 목록: [이름, 지도에서 왼쪽%, 위%, 너비%, 높이%, 나무 수]
  // 배열 순서는 저장된 나무 식별자와 연결되므로 바꾸지 않습니다.
  forests: [["하루숲",51.5,77.2,31,0,34],["리틀숲",17.5,58.9,31,0,67],["사흘숲",66.5,8,27,0,144],["나흘숲",17.5,40.6,31,0,81],["닷새숲",17.5,77.2,31,0,75],["엿새숲",51.5,58.9,31,0,67],["이레숲",51.5,40.6,31,0,88],["여드레숲",66.5,24.3,27,0,73],["아흐레숲",36.5,8,27,0,97],["열흘숲",6.5,8,27,0,85],["열하루숲",6.5,24.3,27,0,79],["열이틀숲",36.5,24.3,27,0,86]],

  // 게임 숫자
  fruitRegrowSeconds: 60 * 60, // 한 시간에 귤 한 개
  fruitMax: 10,
  bugSeconds: 60 * 60, // 한 시간에 벌레 한 마리
  maxBugs: 5,
  cloudMaxLength: 20,
  messageMaxLength: 100,
  storyMaxLength: 500,
  diaryMaxLength: 2000,
  maxCharacters: 4,          // 나무 한 그루에 함께하는 가족 캐릭터 수

  // 캐릭터 꾸미기 항목. 색은 자유롭게 더하거나 뺄 수 있습니다.
  colors: [["까망","#000000"],["하양","#ffffff"],["돌담","#808080"],["귤","#f26a1b"],["동백","#c9344a"],["바다","#2f78b7"],["유채","#efbe2c"],["풀잎","#4b9657"]],
  hats: [["없음",""],["귤","tangerine"],["밀짚모자","straw"],["털모자","beanie"],["리본","ribbon"],["새싹","sprout"]],
  faces: [["없음",""],["동그란 안경","glasses"],["선글라스","shades"],["목도리","scarf"],["콧수염","mustache"]],

  // 나무의 말 (손그림 속 표현)
  words: { hug: "토닥토닥", care: ["사랑햄수다", "고맙수다", "참 행복하우다", "오늘도 반갑수다", "마음이 따뜻해졌수다", "함께라서 좋수다"] },

  // 욕설·음란 표현 목록. 단어를 더하면 바로 적용됩니다.
  // hard: 띄어쓰기나 기호를 섞어도 잡습니다.
  // soft: 띄어쓰기는 그대로 두고 잡습니다 (평범한 문장을 잘못 잡지 않도록).
  // alone: 그 단어만 따로 쓰였을 때 잡습니다.
  // allow: 잡지 않는 정상 표현.
  banned: {
    hard: ["씨발","씨팔","씨빨","쓰발","쓰벌","ㅆㅂ","ㅅㅂ","ㅂㅅ","ㅄ","병신","븅신","빙신","좆","존나","ㅈㄴ","ㅈ같","지랄","ㅈㄹ","개새끼","개색기","개세끼","개쉐이","십새","씹새","씹년","썅","쌍년","쌍놈","미친놈","미친년","미친새끼","ㅁㅊ","또라이","느금","니애미","니미럴","창녀","걸레년","섹스","쎅스","섹파","야동","딸딸이","자위행위","강간","성폭행","몸캠","내보지","니보지","내자지","니자지","보지털","자지털","fuck","shit","bitch","asshole","bastard","pussy","porn","nigger","tlqkf","qudtls","wlfkf","rotorl"],
    soft: ["시발","시팔","씨바","씹","새끼","개새"],
    alone: ["보지","자지"],
    allow: ["시발점","시발역","시발택시","새끼손가락","새끼발가락","새끼고양이","새끼강아지","새끼오리","씹어","씹는","씹으","씹고","곱씹"]
  }
};
/* ============ 고치는 곳 끝 ============ */
