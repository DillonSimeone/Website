function sketch(stage, periodMs) {
  const blink = stage === 0;
  return `#include <Arduino.h>
${stage === 2 ? '#include "Envelope.h"\nstatic Envelope meter;\n' : ''}
constexpr int ledPin = 8;
${blink ? 'static bool on = false;' : 'constexpr int inputPin = 3;'}
static uint32_t lastMs = 0;

void setup() {
    pinMode(ledPin, OUTPUT);
    digitalWrite(ledPin, HIGH);
}

void loop() {
    const uint32_t nowMs = millis();
    if (nowMs - lastMs >= ${blink ? periodMs : 20}u) {
        lastMs = nowMs;
${blink ? '        on = !on;' : `        const float sample =
            analogRead(inputPin) / 4095.0f;
        const bool on = ${stage === 2 ? 'meter.update(sample)' : 'sample'} >= 0.5f;`}
        digitalWrite(ledPin, on ? LOW : HIGH);
    }
    delay(1);
}`;
}

function drawLesson() {
  const el = id => document.getElementById(id);
  const steps = [
    ['Blink without blocking', 'Use a SuperMini with an active-low onboard LED on GPIO 8. Check your board label first. Leave external hardware off this strapping pin. A WS2812 needs a data protocol and cannot use this sketch.', 'The LED toggles every half cycle. The loop remains available for other work.'],
    ['Give the LED a threshold', 'Power off. Connect the ends of a 10 kΩ potentiometer to 3.3 V and GND, and its wiper to GPIO 3. Slide the simulated input here to preview the threshold.', 'The light turns on at 2048. Near the midpoint, noise can make it flicker.'],
    ['Smooth a noisy signal', 'Keep the same wiring. The original starter includes a tested Envelope class. Use its update method once per sample. The graph shows a short pulse and the return to zero.', 'The output rises by half the remaining distance per sample and falls more slowly. Try a pulse just above 2048.']
  ];
  let stage = 0;
  let paused = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let timer;
  function pulse() {
    clearInterval(timer);
    el('pause').textContent = paused ? 'Play' : 'Pause';
    if (!paused && !document.hidden) {
      timer = setInterval(() => el('lamp').classList.toggle('on'), Number(el('period').value));
    }
  }
  function update() {
    const period = Number(el('period').value);
    el('periodText').textContent = period + ' ms';
    el('sketch').textContent = sketch(stage, period);
    [el('stageTitle').textContent, el('instructions').textContent, el('expect').textContent] = steps[stage];
    el('meter').hidden = stage === 0;
    const input = Number(el('input').value);
    el('adc').textContent = input + ' / 4095';
    const raw = [];
    const smooth = [];
    let level = 0;
    for (let i = 0; i <= 42; i++) {
      const sample = i >= 5 && i < 24 ? input / 4095 : 0;
      level += (sample - level) * (sample > level ? 0.5 : 0.25);
      raw.push((10 + i * 10) + ',' + (132 - 120 * sample));
      smooth.push((10 + i * 10) + ',' + (132 - 120 * (stage === 2 ? level : sample)));
    }
    el('raw').setAttribute('points', raw.join(' '));
    el('filtered').setAttribute('points', smooth.join(' '));
    for (const button of el('lessons').children) {
      button.setAttribute('aria-pressed', String(stage === Number(button.dataset.stage)));
    }
  }
  el('pause').onclick = () => {
    paused = !paused;
    pulse();
  };
  el('period').oninput = () => {
    stage = 0;
    update();
    pulse();
  };
  el('input').oninput = update;
  document.addEventListener('visibilitychange', pulse);
  for (const button of el('lessons').children) {
    button.onclick = () => {
      stage = Number(button.dataset.stage);
      update();
    };
  }
  for (const button of el('quiz').children) {
    button.onclick = () => {
      el('answer').textContent = Number(button.textContent) === 0.375
        ? 'Correct. 0.5 + (0 − 0.5) × 0.25 = 0.375. The host test checks this exact result.'
        : 'Try again. Subtract one quarter of 0.5 from 0.5.';
    };
  }
  update();
  pulse();
}
if (typeof module !== 'undefined') {
  module.exports = { sketch };
} else {
  drawLesson();
}
