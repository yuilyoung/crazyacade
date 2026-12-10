// All offsets are seconds from the same confirmed splash. The shared low plop
// keeps a bomb legible even when its costume uses a bell, reed or shutter.
const themes = new Set(['star', 'duck', 'lantern', 'nautilus', 'saturn', 'camera', 'moon-jelly']);
export const burstSkin = id => themes.has(id) ? id : 'bubble';

export function themedBurst(skin, chain, add) {
  const tone = (offset, duration, pitch, endPitch, level, type = 'sine', attack = .006) =>
    add(offset, { duration, pitch, endPitch, level, type, attack, sustain: .3 });
  const spray = (offset, duration, cutoff, endCutoff, level, attack = .005) =>
    add(offset, { duration, noise: true, cutoff, endCutoff, level, attack, sustain: .2 });
  tone(0, .14, 183, 55, .2);
  spray(0, .071, 2650, 800, .15);
  if (chain) tone(.16, .18, 224, 67, .17);

  switch (skin) {
    case 'star':
      // Four bell points climb a constellation; the last point catches a second partial.
      for (const [offset, pitch] of [[.025, 660], [.079, 830.6], [.135, 1108.7], [.203, 1318.5]]) {
        tone(offset, .14, pitch, pitch * .998, .092);
      }
      tone(.203, .085, 1982, 1971, .028, 'triangle');
      if (chain) tone(.314, .19, 1661, 1656, .085);
      break;
    case 'duck':
      // Two rubber-reed chirps at different pitches, with a short breath at the bill.
      tone(.025, .11, 830, 347, .17, 'triangle', .009);
      tone(.038, .08, 1510, 726, .041);
      spray(.147, .08, 1500, 750, .064);
      tone(.158, .16, 686, 274, .16, 'triangle', .013);
      if (chain) tone(.328, .16, 898, 406, .13, 'triangle');
      break;
    case 'lantern':
      // A warm glass strike leaves pairs of tiny firefly flicks in the air.
      tone(.018, .29, 494, 491, .14, 'sine', .012);
      tone(.018, .14, 1139, 1123, .044);
      for (const offset of [.122, .258]) {
        tone(offset, .047, 960, 1560, .085);
        tone(offset + .036, .044, 1370, 1080, .049);
      }
      if (chain) tone(.343, .155, 740, 735, .12);
      break;
    case 'nautilus':
      // A hollow shell call spirals down in diminishing resonances.
      spray(.014, .27, 1850, 330, .12, .023);
      tone(.016, .19, 356, 178, .16, 'triangle', .018);
      tone(.055, .17, 535, 287, .072);
      tone(.183, .158, 305, 155, .094, 'triangle');
      if (chain) tone(.296, .206, 413, 174, .13, 'triangle', .016);
      break;
    case 'saturn':
      // Two ring tones pass each other against a short orbital sweep.
      spray(.015, .29, 430, 2650, .105, .032);
      tone(.022, .3, 260, 1040, .145, 'sine', .024);
      tone(.057, .27, 920, 322, .094, 'triangle', .02);
      if (chain) tone(.286, .211, 430, 1250, .12, 'sine', .02);
      break;
    case 'camera':
      // Shutter blades close, open, then the short film advance ticks down.
      spray(.019, .034, 4500, 900, .21);
      tone(.023, .041, 1180, 245, .11, 'triangle');
      spray(.104, .034, 3300, 660, .18);
      tone(.109, .051, 765, 185, .12, 'triangle');
      for (const [offset, pitch] of [[.184, 510], [.218, 410], [.263, 305]]) {
        tone(offset, .044, pitch, pitch * .58, .075, 'triangle');
      }
      if (chain) { spray(.326, .042, 3400, 870, .17); tone(.37, .071, 720, 216, .11, 'triangle'); }
      break;
    case 'moon-jelly':
      // A slow bell swell and three trailing pearl drops.
      tone(.01, .31, 542, 418, .15, 'sine', .05);
      tone(.024, .24, 805, 644, .065, 'sine', .055);
      spray(.042, .24, 980, 390, .083, .045);
      for (const [offset, pitch] of [[.114, 1047], [.182, 784], [.247, 587]]) {
        tone(offset, .11, pitch, pitch * .91, .065, 'sine', .016);
      }
      if (chain) tone(.303, .203, 699, 518, .116, 'sine', .05);
      break;
  }
}
