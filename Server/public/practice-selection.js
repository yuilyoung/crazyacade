function partnerStyle(style) {
  return style === 'rescue' ? '구출 우선' : style === 'block' ? '통로 차단' : '';
}

// Only a dedicated invite can override the lobby rules. Never forward
// equipped practice items to a fixed course, training or partner match.
export function practiceSelection({route, training, aiPartnerStyle, itemMode, practiceItem}) {
  if (training) return {};
  if (route) return {dailyCourse: true, mapId: route.mapId, ruleSet: 'classic', itemMode: true, seriesMode: 'single'};
  if (partnerStyle(aiPartnerStyle)) return {aiPartnerStyle, ruleSet: 'classic', seriesMode: 'single'};
  return itemMode && practiceItem && practiceItem !== 'none' ? {practiceItemId: practiceItem} : {};
}

export function aiPartnerLabel(state) {
  const style = partnerStyle(state.aiPartner?.style);
  if (!state.practice || !style) return '';
  const partner = state.players.find(player => player.id === state.aiPartner.playerId);
  return partner ? `파트너 ${partner.name} · ${style} · 비랭크` : '';
}
