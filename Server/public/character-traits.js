// Character choice affects casual item matches. Costumes and merchandise have no gameplay stats.
export const CHARACTER_TRAITS = Object.freeze({
  momo: { name: '세 번째 파도', description: '세 번째로 놓는 물폭탄마다 물줄기가 1칸 더 뻗어요. 최대 7칸이에요.' },
  nori: { name: '수련잎 우산', description: '아군을 구하면 나와 그 아군이 1초 동안 물줄기를 견뎌요.' },
  bibi: { name: '딸기 뜀박질', description: '아이템을 주우면 2초 동안 이동이 빨라져요. 대시와 속도는 같아요.' },
  toto: { name: '다트 소포', description: '내 물폭탄으로 상자를 3개 부술 때마다 다트를 1개 받아요. 최대 3개까지 보관해요.' }
});

export function characterTraitsEnabled(room) {
  return room?.ranked === false && room.itemMode === true && !room.training && !room.dailyCourse;
}

const remainingOfThree = count => 3 - (Number.isSafeInteger(count) && count >= 0 ? count % 3 : 0);
const secondsLeft = ticks => Math.ceil(ticks / 5) / 2;

export function traitProgressLabel(room, player) {
  if (!player || player.alive === false || room?.phase !== 'playing' || !characterTraitsEnabled(room)) return '';
  const trait = CHARACTER_TRAITS[player.characterId];
  let status;
  switch (player.characterId) {
    case 'momo': {
      const left = remainingOfThree(player.bombsPlaced);
      if (player.range >= 7) status = '최대 사거리 7칸';
      else status = left === 1 ? '다음 물폭탄 +1칸' : `물폭탄 ${left}개째 강화`;
      break;
    }
    case 'nori':
      status = player.protectionTicks > 0 ? `현재 보호 ${secondsLeft(player.protectionTicks)}초` : '아군 구출 시 보호';
      break;
    case 'bibi':
      if (player.speedLevel > 0) status = '대시 최고 속도';
      else status = player.quickStepTicks > 0 ? `가속 ${secondsLeft(player.quickStepTicks)}초` : '아이템 획득 시 가속';
      break;
    case 'toto':
      status = player.darts >= 3 ? '다트 가득 참' : `다트까지 상자 ${remainingOfThree(player.cratesOpened)}개`;
      break;
    default:
      return '';
  }
  return `${trait.name} · ${status}`;
}
