# Pop Pop Arena 캐릭터 모델

[arena-cast.blend](arena-cast.blend)를 무료 Blender 4.3 이상에서 열면 모모, 노리, 비비, 토토를 각각의 컬렉션에서 편집할 수 있습니다. 머리, 모자, 가방, 표정, 손과 장화까지 이 프로젝트에서 직접 만든 메시와 곡선입니다. 몸통과 사지의 피벗에 애니메이션 키가 있습니다. 타임라인의 1번 프레임은 기본 자세, 2–9번은 좌우 보행 한 주기, 10–11번은 갇힌 자세, 12번은 피격, 13번은 구출 자세입니다.

게임은 이 장면에서 렌더링한 정면·오른쪽·뒤·왼쪽 WebP 스프라이트를 클래식 착장에 사용합니다. 타이틀과 캐릭터 선택 화면은 고해상도 초상화 한 장을 공유합니다. 전투에서는 등장한 캐릭터의 시트만 한 번씩 읽습니다. 고대비 모드, 전용 코스튬과 이미지 로드 실패 시에는 기존 벡터 렌더러가 동작합니다.

## 편집한 원본을 게임에 반영하기

저장소 루트에서 아래 명령을 실행합니다. Blender와 Python의 Pillow가 필요합니다. 첫 명령은 편집한 장면을 읽어 투명 PNG를 만들고, 두 번째 명령은 웹에서 쓰는 WebP를 갱신합니다.

```sh
blender -b art/characters/arena-cast.blend --python art/characters/bake_sprites.py -- /tmp/poppop-cast
python3 art/characters/pack_sprites.py /tmp/poppop-cast
```

최초의 모델을 코드로 다시 만들려면 `blender -b --factory-startup --python art/characters/build_cast.py`를 실행합니다. 이 명령은 같은 위치의 `.blend`를 새로 쓰므로 손으로 편집한 장면은 먼저 별도 이름으로 저장하세요.

![네 캐릭터의 클래식 착장](../../Server/public/assets/characters/portraits.webp)
