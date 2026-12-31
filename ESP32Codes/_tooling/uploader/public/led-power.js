// Use the linear frame, before the canvas adds gamma, background tint or glow.
const LedPower = (() => {
  function encode(pixels, channels, brightness, capped) {
    let raw = 0;
    let i = 0;
    for (const rgb of pixels) {
      for (const value of rgb) {
        channels[i] = Math.round(Math.max(0, Math.min(1, value)) * 255);
        raw += channels[i++];
      }
    }
    let scale = Math.max(0, Math.min(255, brightness));
    if (capped && (raw * scale >> 8) > 9000) {
      scale = Math.floor((9000 << 8) / raw);
    }
    let total = 0;
    for (let j = 0; j < i; j++) {
      channels[j] = channels[j] * scale >> 8;
      total += channels[j];
    }
    return total;
  }

  function meter(count) {
    const channels = new Uint8Array(count * 3);
    let samples = 0;
    let average = 0;
    let max = 0;
    let previous;
    function sample(pixels, state, source, channelMa = 12, idleMa = 0, gated = false) {
      const lines = 1 + Number(state.mirrorA >= 0) + Number(state.mirrorB >= 0);
      const key = [source, state.brightness, state.powerCap, lines, channelMa, idleMa].join('/');
      if (key !== previous) {
        previous = key;
        samples = 0;
        average = max = 0;
      }
      const sum = encode(pixels, channels, gated ? 0 : state.brightness, state.powerCap !== false);
      const current = (sum * channelMa / 255 + count * idleMa) * lines / 1000;
      samples++;
      average += (current - average) / samples;
      max = Math.max(max, current);
      return {current, average, max};
    }
    return {sample, channels};
  }
  return {meter, encode};
})();

if (typeof module !== 'undefined') {
  module.exports = LedPower;
}
