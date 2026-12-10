// Shared thresholds for account, queue, leaderboard and ranked game displays.
export const tierNames = Object.freeze({ Bronze: '브론즈', Silver: '실버', Gold: '골드', Diamond: '다이아' });

export function ratingTier(rating) {
  if (rating >= 1450) return 'Diamond';
  if (rating >= 1250) return 'Gold';
  if (rating >= 1100) return 'Silver';
  return 'Bronze';
}

export function ratingLabel(rating) {
  if (!Number.isSafeInteger(rating) || rating < 0) return '';
  return tierNames[ratingTier(rating)] + ' · ' + rating.toLocaleString('ko-KR') + ' RP';
}

export function scorePlace(players, me) {
  let place = 1, tied = false;
  for (const player of players) {
    if (player.score > me.score) place++;
    if (player.id !== me.id && player.score === me.score) tied = true;
  }
  return (tied ? '공동 ' : '') + place + '위';
}
