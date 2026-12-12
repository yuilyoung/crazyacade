# Pop Pop Arena 캐릭터 모델

무료 Blender 4.3 이상에서 원본을 열면 모모, 노리, 비비, 토토를 개별 컬렉션에서 편집할 수 있습니다. 귓속의 솜, 얼굴과 홍채, 의상, 소품까지 이 프로젝트를 위해 만든 메시와 곡선입니다. [Blender 원본](arena-cast.blend)

| 캐릭터 | 클래식 착장의 실루엣과 소품 |
| --- | --- |
| 모모 | 산호빛 아가미 여섯 갈래와 물방울 볏, 선원 깃과 빨간 스카프를 단 아홀로틀 |
| 노리 | 눈이 솟은 연두색 개구리, 데이지를 꽂은 수련잎 모자와 등에 멘 꽃바구니 |
| 비비 | 한 귀가 접힌 크림색 토끼, 딸기 머리핀과 씨앗 무늬가 있는 앞치마 |
| 토토 | 동그란 귀와 두 갈래 주둥이, 별 배지 모자와 봉투를 넣은 가방을 멘 배달 곰 |

2D 모드는 각 착장의 벡터 원화를 그립니다. 3D 모드는 같은 캐릭터·의상을 입체 메시로 조립합니다. 피팅에서는 선택한 모델 하나를 GLB로 읽어 회전할 수 있고, 전투에서는 Blender에서 미리 구운 4방향 애니메이션을 사용합니다. 한 의상의 초상화는 캐릭터당 384픽셀, 전투 타일은 112픽셀입니다. 고대비 모드에서는 2D 원화를 사용합니다. 3D 경기에서는 첫 자세와 전체 애니메이션을 모두 불러오지 못한 경우에만 2D 원화를 대신 표시합니다.

| 의상 | 입체 소품 |
| --- | --- |
| 선셋 · 민트 | 챙모자와 줄무늬 판초 · 새싹 머리장식과 손잡이·부리가 달린 물뿌리개 |
| 우주 탐험가 · 꿀벌 · 레인코트 | 헬멧 테두리와 공기통 · 겹날개와 더듬이 · 비 모자와 방수 망토 |
| 삼색 · 치즈태비 · 턱시도 | 꽃 장식과 체크 케이프 · 줄무늬 후드와 빵 주머니 · 초승달 모자와 나비넥타이 |

네 동물에 맞는 의상과 머리장식은 기존 머리·어깨·발의 동작을 따라갑니다. [일반 의상](standard_outfits.py) · [고양이 의상](cat_outfits.py)

![게임에 표시되는 네 캐릭터의 아홉 착장. 왼쪽은 2D 원화, 오른쪽은 Blender 모델 초상화입니다.](../../docs/Design/evidence/wardrobe-2d-3d.webp)

옆걸음은 정면에서 좌우로 57도 돌려 굽은 입과 가까운 눈이 함께 보이게 했습니다. 얼굴 아래쪽을 넓히고 몸통을 짧게 잡아 작은 화면에서도 눈, 볼, 입이 한 덩어리로 읽힙니다. 선택 화면에서는 네 친구가 서로 다른 방향으로 고개를 기울이고, 비비는 한 발을 듭니다. [조형 분석과 참고 자료](../../docs/Design/Character-Art-Direction.md)

| Blender 프레임 | 동작 |
| --- | --- |
| 1 | 기본 자세 |
| 2–17 | 두 칸을 이동하는 동안 재생하는 보행 한 주기. 귀와 아가미는 몸보다 살짝 늦게 따라옵니다. |
| 18–19 | 물방울 속에서 양손을 올리고 서로 다른 방향으로 버둥거리는 자세 |
| 20 | 피격 시 눈을 꼭 감고 몸을 뒤로 젖히는 자세 |
| 21 | 구출 시 양손을 높이 들고 고개를 기울이는 자세 |
| 22 | 대기 중 눈깜빡임 |
| 23 | 캐릭터 선택용 초상화 |

동작 줄이기를 켜면 보행과 눈깜빡임을 멈추고, 물방울에 갇혔을 때 18번 자세를 유지합니다.

![네 캐릭터의 이전·개선 초상화와 방향별 이동 및 피격·갇힘·구출 포즈](../../docs/Design/evidence/mascot-portraits-and-poses.webp)

## 편집한 원본을 게임에 반영하기

저장소 루트에서 아래 명령을 실행합니다. Blender와 Python의 Pillow가 필요합니다. 첫 명령은 편집한 장면을 읽어 투명 PNG를 만들고, 두 번째 명령은 웹에서 쓰는 WebP를 갱신합니다.

```sh
blender -b art/characters/arena-cast.blend --python art/characters/bake_sprites.py -- /tmp/poppop-cast
python3 art/characters/pack_sprites.py /tmp/poppop-cast
python3 art/characters/measure_sprite_origins.py
```

패킹 단계는 의상마다 `first-poses.webp`도 만듭니다. 네 캐릭터의 방향별 정지 자세를 원본 시트와 같은 위치에 담고 마지막 줄에 축소한 초상화를 넣습니다. 게임은 전체 동작 시트를 불러오는 동안 이 자세를 표시합니다. 마지막 명령은 각 방향의 대기 자세를 기준으로 피격·감금·구출 동작의 가로 중심과 발끝을 맞춥니다.

의상 하나를 다시 구울 때는 두 명령에 같은 의상 ID를 지정합니다. 다음 명령은 치즈태비를 입힌 편집용 장면과 게임용 시트를 함께 만듭니다.

```sh
blender -b art/characters/arena-cast.blend --python-exit-code 1 --python art/characters/bake_sprites.py -- /tmp/poppop-tabby --skin tabby --model /tmp/tabby.blend
python3 art/characters/pack_sprites.py /tmp/poppop-tabby --skin tabby
python3 art/characters/measure_sprite_origins.py
```

회전 피팅용 GLB는 Blender에 포함된 glTF 2.0 내보내기로 생성합니다. 각 캐릭터의 초상화 포즈에서 보이는 메시만 내보낸 뒤 gltfpack 1.3.0으로 재질별로 합치고 삼각형 수를 줄입니다. 피팅 모델은 오른손 좌표계에서 +Y가 위, +Z가 앞입니다.

```sh
skin=tabby
blender -b art/characters/arena-cast.blend --python-exit-code 1 --python art/characters/export_models.py -- /tmp/poppop-glb --skin "$skin"
npm install --prefix /tmp/poppop-model-tools --no-audit --no-fund gltfpack@1.3.0
mkdir -p "Server/public/assets/characters/models/$skin"
for character in momo nori bibi toto; do
  /tmp/poppop-model-tools/node_modules/.bin/gltfpack -i "/tmp/poppop-glb/$skin/$character.glb" -o "Server/public/assets/characters/models/$skin/$character.glb" -mm -si 0.33 -se 0.008
done
```

최초의 모델을 코드로 다시 만들려면 `blender -b --factory-startup --python art/characters/build_cast.py`를 실행합니다. 이 명령은 같은 위치의 `.blend`를 새로 쓰므로 손으로 편집한 장면은 먼저 별도 이름으로 저장하세요.
