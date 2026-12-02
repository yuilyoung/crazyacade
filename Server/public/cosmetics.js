// Original cosmetic choices shared by the browser and server allowlists.
// Descriptions are presentation only: no catalog entry changes game mechanics.
const catalog = entries => Object.freeze(entries.map(entry => Object.freeze(entry)));

export const CHARACTERS = catalog([
  { id: 'momo', label: '모모', description: '산호빛 아가미에 빨간 스카프를 맨 아홀로틀 물길 안내원' },
  { id: 'nori', label: '노리', description: '수련잎 모자를 쓰고 작은 꽃바구니를 멘 개구리 꽃집 주인' },
  { id: 'bibi', label: '비비', description: '한쪽 귀에 딸기 핀을 단 롭이어 토끼 과자 장인' },
  { id: 'toto', label: '토토', description: '남색 모자와 편지 가방이 잘 어울리는 꿀빛 우편 배달 곰' },
]);

export const SKINS = catalog([
  { id: 'classic', label: '클래식', description: '탐험 조끼, 매듭 스카프와 별 단추' },
  { id: 'sunset', label: '선셋', description: '노을 줄무늬 판초, 챙모자와 조개 장식' },
  { id: 'mint', label: '민트', description: '잎사귀 모자, 원예 앞치마와 작은 물뿌리개' },
  { id: 'astronaut', label: '우주 탐험가', description: '투명 우주 헬멧, 공기통과 계기판 우주복' },
  { id: 'bee', label: '꿀벌', description: '더듬이, 두 날개와 노랑 검정 벌무늬' },
  { id: 'raincoat', label: '레인코트', description: '물방울 후드, 방수 망토와 장화' },
  { id: 'tabby', label: '치즈태비', description: '반죽처럼 포근한 제빵사 모자와 빵 자수 앞치마, 이마에 새긴 M자 줄무늬' },
  { id: 'tuxedo', label: '턱시도 고양이', description: '초승달 우편모와 민트 나비넥타이, 하얀 양말을 신은 밤하늘 우체부' },
  { id: 'cat', label: '삼색 고양이', description: '꽃송이 귀 장식과 세이지색 체크 케이프, 금방울을 단 크림빛 삼색 고양이' },
]);

export const ORB_SKINS = catalog([
  { id: 'bubble', label: '물방울', description: '반짝이는 둥근 물방울' },
  { id: 'star', label: '별방울', description: '다섯 갈래 별을 품은 물방울' },
  { id: 'duck', label: '오리방울', description: '부리와 작은 날개가 달린 오리 물방울' },
  { id: 'lantern', label: '반딧불 등롱', description: '청록빛 유리 안에 금빛 반딧불을 담은 작은 캠핑 등롱' },
  { id: 'nautilus', label: '산호 소라', description: '복숭아빛 껍데기에 나선 무늬를 두른 바닷속 소라' },
  { id: 'saturn', label: '고리별', description: '비스듬한 금빛 고리가 감싸는 보랏빛 작은 행성' },
  { id: 'camera', label: '파도 필름', description: '민트색 가죽과 물빛 렌즈로 꾸민 작은 필름 카메라' },
  { id: 'moon-jelly', label: '달빛 해파리', description: '라일락빛 갓 안에 초승달을 품고 진주 촉수를 살랑이는 해파리 등불' },
]);

export const ITEM_STYLES = catalog([
  { id: 'classic', label: '클래식', description: '장비 배지 · 공통 능력 기호' },
  { id: 'candy', label: '캔디', description: '사탕 포장 · 공통 능력 기호' },
  { id: 'garden', label: '가든', description: '꽃잎과 잎사귀 · 공통 능력 기호' },
]);
