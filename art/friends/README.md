# 물가 친구 원화

Blender 4.3에서 편집할 수 있는 오리지널 캐릭터 세 종입니다. 타사 캐릭터 모델, 텍스처, 폰트 이미지를 게임 아틀라스에 사용하지 않았습니다.

| 캐릭터 | 정면 실루엣과 친밀 동작 |
| --- | --- |
| 보송달 · mist-otter | 물빛 장화를 신은 크림색 수달이 유리 이슬방울을 두 발로 꼭 안고 고개를 기울입니다. |
| 새싹팽 · sprout-snail | 살구색 달팽이가 눈자루를 움직이면서 테라코타 등껍질 위 민트 잎을 펼칩니다. |
| 별잠이 · star-ray | 라벤더색 아기 가오리가 접은 날개를 펴고 작은 별을 단 꼬리를 들어 올립니다. |

[waterway-friends.blend](waterway-friends.blend)의 타임라인은 대기(1–3), 이동(4–6), 기쁨(7–9) 자세로 구성됩니다. 모델의 파츠와 각 동작의 키프레임은 모두 장면에서 수정할 수 있습니다. 편집한 장면을 다시 구울 때 저장소 루트에서 다음 명령을 실행합니다.

```sh
blender -b art/friends/waterway-friends.blend -P art/friends/bake.py -- /tmp/waterway-friends
python3 art/friends/pack.py /tmp/waterway-friends --contact
```

두 번째 명령은 Pillow로 384픽셀 도감 초상화와 128픽셀 동행 스프라이트를 각각 WebP 한 장에 저장합니다. 경기장의 표시 크기는 28픽셀입니다. 각 아틀라스의 아래 세 행에는 어둡고 밝은 이중 윤곽선을 덧댄 고대비 버전이 있습니다. 동작 줄이기를 켜면 정지 포즈를 표시합니다. 선택 옵션 `--contact`는 Noto Sans CJK와 DejaVu Sans가 설치된 환경에서 아래 검수 이미지를 함께 갱신합니다.

![물가 친구 세 종의 원화와 실제 경기장 표시 크기](../../docs/Design/evidence/waterway-friends.webp)

최초 조형을 코드에서 다시 구성하려면 `blender -b -P art/friends/build_friends.py`를 실행합니다. 이 명령은 같은 경로의 Blender 장면을 다시 저장하므로 손으로 편집한 원본은 다른 이름으로 보관해 주세요.

이 세 친구의 모델, 동작, 이미지와 비상용 캔버스 그림은 이 프로젝트를 위해 직접 제작했습니다. 외부 스킨을 내려받거나 제삼자의 소재를 사용하지 않았습니다. 서체는 검수용 도판에만 쓰며 원본 폰트 파일을 배포하지 않습니다. Noto Sans CJK는 SIL Open Font License, DejaVu Sans는 DejaVu Fonts License를 따릅니다.
