import { createInertialDeck } from '../kit/inertial-deck.js';
import { initKineticDemoUI } from '../shared/kinetic-demo-ui.js';

const statusEl = document.getElementById('deck-status');

const deck = createInertialDeck({
  container: document.getElementById('deck-mount'),
  dismissDistance: 165,
  dismissVelocity: 760,
  stiffness: 190,
  damping: 16,
  tiltFactor: 1.0,
  cards: [
    {
      id: 'c1',
      code: 'CARD 01',
      tag: 'INERTIA',
      title: 'Angular Momentum',
      body: 'Flick this card horizontally or diagonally. Grabbing near the top or bottom edge alters its spin torque in mid-flight.',
      meta: 'Drag fast to throw',
      accent: '#38bdf8',
    },
    {
      id: 'c2',
      code: 'CARD 02',
      tag: 'SPRING',
      title: 'Elastic Snap-Back',
      body: 'Pull slightly off center and release slowly to feel the second-order spring pull the card cleanly back onto the stack.',
      meta: 'Release gently to snap',
      accent: '#818cf8',
    },
    {
      id: 'c3',
      code: 'CARD 03',
      tag: 'DEPTH',
      title: '3D Velocity Tilt',
      body: 'Instantaneous pointer velocity pitches and banks the card in 3D perspective space while underlying cards rise to meet it.',
      meta: 'Real-time 3D pitch/roll',
      accent: '#c084fc',
    },
    {
      id: 'c4',
      code: 'CARD 04',
      tag: 'GRAVITY',
      title: 'Ballistic Arc',
      body: 'Once past the dismiss threshold, subtle downward gravity curves the card smoothly out of the viewport.',
      meta: 'Multi-directional flick',
      accent: '#f472b6',
    },
    {
      id: 'c5',
      code: 'CARD 05',
      tag: 'HISTORY',
      title: 'Reversible Stack',
      body: 'Hit Undo Card at any time to summon the last dismissed card smoothly back to the top of the 3D deck.',
      meta: 'Non-destructive queue',
      accent: '#34d399',
    },
    {
      id: 'c6',
      code: 'CARD 06',
      tag: 'FINAL',
      title: 'End of Stack',
      body: 'Dismiss this final card and press Reshuffle to reset the entire 3D deck with a crisp spring cascade.',
      meta: 'Reshuffle anytime',
      accent: '#fbbf24',
    },
  ],
  onDismiss({ card, direction, speed }) {
    statusEl.textContent = `Dismissed "${card.title}" (${direction}, ${Math.round(speed)} px/s)`;
  },
  onStackChange({ remaining, total }) {
    if (remaining === 0) {
      statusEl.textContent = 'Deck empty - click Reshuffle or Undo Card';
    } else if (remaining === total) {
      statusEl.textContent = `${remaining} / ${total} cards remaining`;
    }
  },
});

document.getElementById('btn-left')?.addEventListener('click', () => deck.flick('left'));
document.getElementById('btn-right')?.addEventListener('click', () => deck.flick('right'));
document.getElementById('btn-undo')?.addEventListener('click', () => deck.undo());
document.getElementById('btn-reset')?.addEventListener('click', () => deck.resetDeck());

initKineticDemoUI({
  title: '10 - Inertial Card Deck',
  controls: [
    { id: 'dismissDistance', type: 'range', label: 'Dismiss Threshold', min: 90, max: 280, step: 10, value: 165, unit: 'px' },
    { id: 'stiffness', type: 'range', label: 'Snap Stiffness', min: 80, max: 340, step: 10, value: 190 },
    { id: 'damping', type: 'range', label: 'Snap Damping', min: 6, max: 30, step: 1, value: 16 },
    { id: 'tiltFactor', type: 'range', label: '3D Tilt Factor', min: 0, max: 2, step: 0.1, value: 1.0, unit: 'x' },
    { id: 'undo', type: 'button', label: 'Undo Last Card' },
    { id: 'reset', type: 'button', label: 'Reshuffle Deck' },
  ],
  onControlChange(id, val) {
    if (id === 'dismissDistance') deck.setConfig({ dismissDistance: val });
    if (id === 'stiffness') deck.setConfig({ stiffness: val });
    if (id === 'damping') deck.setConfig({ damping: val });
    if (id === 'tiltFactor') deck.setConfig({ tiltFactor: val });
    if (id === 'undo') deck.undo();
    if (id === 'reset') deck.resetDeck();
  },
  snippet: `import { createInertialDeck } from './kit/inertial-deck.js';

const deck = createInertialDeck({
  container: document.querySelector('#deck-mount'),
  cards: [{ id: '1', title: 'Card 01', body: 'Flick to dismiss' }],
  onDismiss: ({ card, direction }) => console.log(card.id, direction),
});`,
});
