/**
 * intake-engine.js
 * Therapeutic framework, adaptive excavation logic, root-bottleneck synthesis,
 * 7-day micro-experiments, Markdown export, and localStorage persistence.
 */

export const STORAGE_KEYS = {
  DRAFT: 'flourishing_sage_draft_v1',
  HISTORY: 'flourishing_sage_history_v1',
};

export const PILLARS = [
  {
    id: 'vitality',
    name: 'Vitality',
    subtitle: 'Body, Sleep, Nervous System',
    prompt: 'How genuinely restored and physically alive do you feel most mornings?',
    materialId: 0,
    materialLabel: 'Brushed Bronze',
    colorHex: '#d9a557',
  },
  {
    id: 'agency',
    name: 'Agency',
    subtitle: 'Autonomy, Boundaries, Direction',
    prompt: 'How much of your week is authored by your own choices rather than inertia or obligation?',
    materialId: 3,
    materialLabel: 'Woven Carbon',
    colorHex: '#7eb6d9',
  },
  {
    id: 'connection',
    name: 'Connection',
    subtitle: 'Honesty, Belonging, Intimacy',
    prompt: 'How often do you feel genuinely seen and unmasked with the people around you?',
    materialId: 2,
    materialLabel: 'Royal Velvet',
    colorHex: '#b87ee8',
  },
  {
    id: 'craft',
    name: 'Craft',
    subtitle: 'Meaning, Absorption, Growth',
    prompt: 'How deeply does your daily work or creative effort stretch and satisfy you?',
    materialId: 1,
    materialLabel: 'Thin-Film Iridescence',
    colorHex: '#59c9b4',
  },
  {
    id: 'stillness',
    name: 'Stillness',
    subtitle: 'Clarity, Presence, Inner Quiet',
    prompt: 'When the noise stops, how at ease are you in your own mind without reaching for distraction?',
    materialId: 0,
    materialLabel: 'Brushed Silver',
    colorHex: '#c4cdd9',
  },
];

// Tailored forced-choice avoidance patterns keyed by primary fracture pillar
export const TRADEOFF_PROBES = {
  vitality: [
    {
      id: 'borrowed_tomorrow',
      title: 'Borrowing From Tomorrow',
      materialId: 0,
      tag: 'OVERDRAFT',
      body: 'I treat sleep, meals, and recovery as optional margins to fund everything else, then wonder why my patience and clarity are gone.',
    },
    {
      id: 'numbing_exhaustion',
      title: 'Late-Night Reclamation',
      materialId: 1,
      tag: 'ESCAPISM',
      body: 'I stay up scrolling or zoning out because night is the only hour nobody asks anything of me, even though it wrecks the next day.',
    },
    {
      id: 'ignored_signals',
      title: 'Outrunning the Body',
      materialId: 3,
      tag: 'OVERRIDE',
      body: 'I push through fatigue with willpower and stimulants because slowing down feels like losing momentum or falling behind.',
    },
    {
      id: 'frozen_inertia',
      title: 'Waiting for Energy First',
      materialId: 2,
      tag: 'STASIS',
      body: 'I wait to feel rested before moving, walking, or changing my routine, which traps me in a low-energy loop.',
    },
  ],
  agency: [
    {
      id: 'inherited_script',
      title: 'Living an Inherited Script',
      materialId: 3,
      tag: 'COMPLIANCE',
      body: 'I keep saying yes to expectations I never consciously chose because disappointing people feels sharper than disappointing myself.',
    },
    {
      id: 'endless_research',
      title: 'Preparation as Disguised Delay',
      materialId: 1,
      tag: 'ANALYSIS',
      body: 'I plan, optimize, and gather more information so I never have to make an irreversible choice and risk getting it wrong.',
    },
    {
      id: 'reactive_drift',
      title: 'Managing the Urgent',
      materialId: 0,
      tag: 'REACTION',
      body: 'I let messages, small fires, and other people\'s timelines fill my calendar so I do not have to confront the bigger decision.',
    },
    {
      id: 'soft_boundaries',
      title: 'Unspoken Resentment',
      materialId: 2,
      tag: 'BOUNDARIES',
      body: 'I avoid direct no\'s in the moment, then quietly carry frustration and withdraw my energy afterward.',
    },
  ],
  connection: [
    {
      id: 'curated_armor',
      title: 'Performing Competence',
      materialId: 2,
      tag: 'ARMOR',
      body: 'I show up helpful, composed, and self-sufficient, while keeping my real struggles private so I never feel like a burden.',
    },
    {
      id: 'unspoken_truth',
      title: 'Keeping Artificial Peace',
      materialId: 0,
      tag: 'SILENCE',
      body: 'I swallow the honest conversation to avoid friction, even as the unspoken weight quietly creates distance.',
    },
    {
      id: 'surface_orbit',
      title: 'Wide Circle, Shallow Roots',
      materialId: 1,
      tag: 'DISTANCE',
      body: 'I stay lightly connected to many people or screens, yet rarely initiate the slower, unhurried time that builds real trust.',
    },
    {
      id: 'waiting_to_be_chosen',
      title: 'Waiting to Be Reached',
      materialId: 3,
      tag: 'GUARDEDNESS',
      body: 'I hold back from reaching out first because I do not want to seem needy or discover the feeling is not mutual.',
    },
  ],
  craft: [
    {
      id: 'safe_competence',
      title: 'Coasting on What Already Works',
      materialId: 1,
      tag: 'COMFORT',
      body: 'I stay inside tasks I already know how to do well, avoiding the clumsy beginner stage of work that would actually wake me up.',
    },
    {
      id: 'scattered_sparks',
      title: 'Starting Without Finishing',
      materialId: 0,
      tag: 'DISPERSION',
      body: 'I chase fresh ideas whenever the current work hits resistance, trading deep mastery for the thrill of novelty.',
    },
    {
      id: 'status_over_aliveness',
      title: 'Optimizing for the Scoreboard',
      materialId: 3,
      tag: 'PRESTIGE',
      body: 'I measure my work by how impressive or secure it looks from the outside rather than whether it makes me feel awake.',
    },
    {
      id: 'perfection_paralysis',
      title: 'Protecting the Unbuilt Idea',
      materialId: 2,
      tag: 'PERFECTIONISM',
      body: 'I hold my standards so high that I postpone shipping real work, keeping my potential safely untested.',
    },
  ],
  stillness: [
    {
      id: 'compulsive_noise',
      title: 'Filling Every Quiet Gap',
      materialId: 0,
      tag: 'DISTRACTION',
      body: 'I reach for audio, feeds, or tasks the second a moment turns quiet, because unmediated silence brings up feelings I would rather outrun.',
    },
    {
      id: 'future_rehearsal',
      title: 'Living Three Moves Ahead',
      materialId: 3,
      tag: 'VIGILANCE',
      body: 'My mind treats worry and scenario-planning as a form of safety, even when it steals the only hour I am actually living in.',
    },
    {
      id: 'earned_rest',
      title: 'Rest Only After Total Completion',
      materialId: 1,
      tag: 'CONDITIONAL',
      body: 'I tell myself I will relax once everything is caught up, knowing the list never actually ends.',
    },
    {
      id: 'unresolved_grief',
      title: 'Carrying Unfinished Weight',
      materialId: 2,
      tag: 'WEIGHT',
      body: 'Something past or unspoken sits in the background of my mind, quietly taxing my attention even on good days.',
    },
  ],
};

export const PROTECTIVE_DRIVERS = [
  {
    id: 'approval',
    title: 'Approval & Image',
    materialId: 2,
    tag: 'BELONGING',
    summary: 'Avoiding the sting of letting someone down, looking foolish, or losing respect.',
  },
  {
    id: 'certainty',
    title: 'Control & Certainty',
    materialId: 3,
    tag: 'SAFETY',
    summary: 'Refusing to step until every outcome is predictable and the risk of regret is zero.',
  },
  {
    id: 'familiarity',
    title: 'Familiarity & Comfort',
    materialId: 0,
    tag: 'INERTIA',
    summary: 'Staying inside a known discomfort because the unknown feels heavier than the status quo.',
  },
  {
    id: 'emotional_shield',
    title: 'Emotional Insulation',
    materialId: 1,
    tag: 'PROTECTION',
    summary: 'Keeping grief, disappointment, or vulnerability at arm\'s length by staying busy or detached.',
  },
];

const ARCHETYPES = {
  vitality_default: {
    name: 'The Overdrawn Vessel',
    verdict: 'You are trying to solve an energy deficit with willpower and mental strategy.',
    explanation:
      'For centuries people have mistaken exhaustion for a character flaw. When Vitality sits at the bottom of your foundation, every boundary feels harder, every conversation feels heavier, and every ambition turns brittle. Nothing higher can stabilize until the body stops operating on credit.',
    experiments: [
      {
        title: 'Protect One Non-Negotiable Anchor Hour',
        detail: 'Choose a fixed shutdown time tonight (even 30 minutes earlier than usual). Put the phone in another room before that minute arrives. Track how many of the next 7 nights you hold the line.',
      },
      {
        title: 'Morning Light Before Input',
        detail: 'For 7 days, take 10 minutes of outdoor light and unhurried walking before checking messages, feeds, or news. Let your nervous system wake up on its own terms.',
      },
      {
        title: 'Audit One Energy Leak',
        detail: 'Identify one recurring obligation or late-night habit that leaves you depleted without adding real joy. Cancel, shrink, or pause it for this week only as an experiment.',
      },
    ],
  },
  agency_default: {
    name: 'The Reluctant Steward',
    verdict: 'You are spending your sharpest years maintaining commitments you would not choose again today.',
    explanation:
      'Your tension is not a lack of discipline; it is a quiet civil war between the life you are sustaining and the life you actually want to author. Every unmade boundary taxes you twice: once in the hours it consumes, and again in the self-trust it erodes.',
    experiments: [
      {
        title: 'Deliver One Clean "No" Without Over-Explaining',
        detail: 'Within 48 hours, decline one low-value request or renegotiate one draining expectation in two clear sentences. Notice that the world does not collapse when you honor your capacity.',
      },
      {
        title: 'Claim the First 60 Minutes of the Day',
        detail: 'For 7 mornings, spend the first hour on a priority you chose yourself before opening your inbox or reacting to anyone else\'s queue.',
      },
      {
        title: 'Close One Open Decision Loop',
        detail: 'Pick one choice you have been circling for months. Write down the smallest reversible step that tests it in reality, and execute that step before Friday.',
      },
    ],
  },
  connection_default: {
    name: 'The Armored Companion',
    verdict: 'You are asking to be deeply known while only offering people the polished version of yourself.',
    explanation:
      'Isolation rarely comes from an empty room; it comes from being unseen inside the rooms you already occupy. When you manage everyone\'s perception and swallow the honest sentence, you stay safe from rejection at the exact cost of real intimacy.',
    experiments: [
      {
        title: 'Send One Unmasked Message',
        detail: 'Reach out to one person you respect and share one honest truth about where you actually are right now, without immediately wrapping it in a joke or a fix.',
      },
      {
        title: 'Have the 5-Minute Honest Conversation',
        detail: 'Name one small unspoken friction or need kindly and directly this week. Lead with your own experience ("I noticed I have been holding back...") rather than an accusation.',
      },
      {
        title: 'Schedule Unstructured Presence',
        detail: 'Invite someone to a 45-minute walk, tea, or meal with phones put away and no agenda to optimize. Let trust grow at human speed.',
      },
    ],
  },
  craft_default: {
    name: 'The Deferred Builder',
    verdict: 'You are protecting your potential by keeping your real work safely out of contact with reality.',
    explanation:
      'A human being quietly withers when their days require less of them than they are capable of giving. Whether disguised as busyness, perfectionism, or coasting on proven competence, avoiding the work that genuinely stretches you produces a slow, unmistakable restlessness.',
    experiments: [
      {
        title: 'Ship One Imperfect Artifact in 7 Days',
        detail: 'Define a concrete, small piece of meaningful work you can finish and share with at least one real person by Day 7. Lower the scope until finishing is inevitable.',
      },
      {
        title: 'Three 45-Minute Deep Blocks',
        detail: 'Schedule three uninterrupted 45-minute sessions this week with notifications off and one clear output. Measure success strictly by showing up for the block, not by brilliance.',
      },
      {
        title: 'Kill One Performative Task',
        detail: 'Notice one activity you do mostly to look busy or feel productive without moving real craft forward. Drop it for a week and reinvest that hour in your centerpiece.',
      },
    ],
  },
  stillness_default: {
    name: 'The Vigilant Mind',
    verdict: 'You have trained your mind to treat constant vigilance and noise as safety, leaving no room to inhabit your own life.',
    explanation:
      'Even a well-built life feels hollow when your attention is permanently rehearsing the future or numbing the quiet. Clarity does not arrive after you finish every task; it arrives the moment you stop outrunning the present hour.',
    experiments: [
      {
        title: 'Ten Minutes of Unfilled Quiet Daily',
        detail: 'Sit or walk for 10 minutes each day with no phone, no podcast, no music, and no productivity goal. Let the restless thoughts pass without chasing or judging them.',
      },
      {
        title: 'Name the Background Weight on Paper',
        detail: 'Take 15 minutes tonight to write down every unfinished worry competing for your attention. Star the one item you can act on tomorrow; explicitly release the rest for 24 hours.',
      },
      {
        title: 'Create One Screen-Free Transition',
        detail: 'Pick one daily seam (commute, first meal, or last 30 minutes of the evening) and keep it completely free of feeds or work input for 7 days.',
      },
    ],
  },
};

export function createInitialDraft() {
  const pillars = {};
  for (const p of PILLARS) {
    pillars[p.id] = { reality: 5, importance: 7 };
  }
  return {
    stage: 'threshold', // threshold | calibration | excavation_tradeoff | excavation_driver | excavation_words | synthesis
    pillars,
    tradeoffId: null,
    driverId: null,
    reflections: {
      postponed: '',
      drain: '',
      regret: '',
    },
    checkedExperiments: [false, false, false],
    updatedAt: Date.now(),
  };
}

export function analyzeCalibration(pillars) {
  const ranked = PILLARS.map((p) => {
    const entry = pillars[p.id] || { reality: 5, importance: 5 };
    const gap = Math.max(0, entry.importance - entry.reality);
    // Weighted tension: values high importance paired with low lived reality
    const tension = entry.importance * (10.5 - entry.reality) + gap * 4.5;
    return {
      ...p,
      reality: entry.reality,
      importance: entry.importance,
      gap,
      tension: Math.round(tension * 10) / 10,
    };
  }).sort((a, b) => b.tension - a.tension);

  const avgReality =
    ranked.reduce((sum, r) => sum + r.reality, 0) / Math.max(1, ranked.length);
  const avgImportance =
    ranked.reduce((sum, r) => sum + r.importance, 0) / Math.max(1, ranked.length);

  return {
    ranked,
    primary: ranked[0],
    secondary: ranked[1],
    anchor: ranked[ranked.length - 1], // strongest / lowest-tension pillar
    avgReality: Math.round(avgReality * 10) / 10,
    avgImportance: Math.round(avgImportance * 10) / 10,
  };
}

export function synthesizeDiagnosis(draft) {
  const analysis = analyzeCalibration(draft.pillars);
  const primary = analysis.primary;
  const secondary = analysis.secondary;
  const anchor = analysis.anchor;

  const archetype = ARCHETYPES[`${primary.id}_default`] || ARCHETYPES.agency_default;
  const probeList = TRADEOFF_PROBES[primary.id] || TRADEOFF_PROBES.agency;
  const tradeoff = probeList.find((t) => t.id === draft.tradeoffId) || probeList[0];
  const driver =
    PROTECTIVE_DRIVERS.find((d) => d.id === draft.driverId) || PROTECTIVE_DRIVERS[0];

  const postponed = (draft.reflections?.postponed || '').trim();
  const drain = (draft.reflections?.drain || '').trim();
  const regret = (draft.reflections?.regret || '').trim();

  // Build personalized sage reflection weaving user's exact words and calibration numbers
  const mirrorParagraphs = [];

  mirrorParagraphs.push(
    `Your widest fracture sits in ${primary.name} (importance ${primary.importance}/10, lived reality ${primary.reality}/10), with ${secondary.name} close behind (${secondary.reality}/10). Meanwhile, ${anchor.name} (${anchor.reality}/10) is your steadier ground - use it as leverage rather than trying to rebuild everything at once.`
  );

  mirrorParagraphs.push(
    `The pattern you named - "${tradeoff.title}" - is not random sabotage. It is a quiet bargain designed to protect ${driver.title.toLowerCase()}. That bargain once kept you safe or functional, which is why willpower alone has not broken it. It only loosens when you see clearly what it now costs you.`
  );

  if (postponed || drain || regret) {
    const fragments = [];
    if (postponed) {
      fragments.push(`You already know what is waiting at the door: "${postponed}".`);
    }
    if (drain) {
      fragments.push(
        `You also named a recurring leak you have been treating as mandatory: "${drain}".`
      );
    }
    if (regret) {
      fragments.push(
        `And you were honest about the two-year cost of standing still: "${regret}".`
      );
    }
    fragments.push(
      'Listen to the clarity in your own words. You do not lack insight; you are simply standing one honest step away from acting on what you already know.'
    );
    mirrorParagraphs.push(fragments.join(' '));
  } else {
    mirrorParagraphs.push(
      'Even without putting a specific sentence into words, the gap between what you value and what your week actually holds is unmistakable. Clarity grows through one small, real action rather than another month of private deliberation.'
    );
  }

  return {
    id: `session_${Date.now()}`,
    createdAt: new Date().toISOString(),
    archetypeName: archetype.name,
    verdict: archetype.verdict,
    explanation: archetype.explanation,
    primaryPillar: primary,
    secondaryPillar: secondary,
    anchorPillar: anchor,
    allPillars: analysis.ranked,
    tradeoff,
    driver,
    reflections: { postponed, drain, regret },
    mirrorParagraphs,
    experiments: archetype.experiments,
    checkedExperiments: draft.checkedExperiments || [false, false, false],
  };
}

export function formatDiagnosisMarkdown(diag) {
  const dateStr = new Date(diag.createdAt).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const lines = [
    `# Flourishing Intake: ${diag.archetypeName}`,
    `Date: ${dateStr}`,
    '',
    `## Root Bottleneck`,
    `**${diag.verdict}**`,
    '',
    diag.explanation,
    '',
    `## The Hidden Trade-Off`,
    `- **Primary Fracture:** ${diag.primaryPillar.name} (Lived: ${diag.primaryPillar.reality}/10 vs. Importance: ${diag.primaryPillar.importance}/10)`,
    `- **Active Pattern:** ${diag.tradeoff.title} - ${diag.tradeoff.body}`,
    `- **What It Protects:** ${diag.driver.title} - ${diag.driver.summary}`,
    '',
    `## The Sage's Mirror`,
    ...diag.mirrorParagraphs.flatMap((p) => [p, '']),
    `## 7-Day Micro-Experiments`,
    ...diag.experiments.map(
      (exp, i) =>
        `${i + 1}. [${diag.checkedExperiments?.[i] ? 'x' : ' '}] **${exp.title}** - ${exp.detail}`
    ),
    '',
    `## Pillar Calibration Snapshot`,
    ...diag.allPillars.map(
      (p) => `- **${p.name}:** Reality ${p.reality}/10 | Importance ${p.importance}/10`
    ),
  ];

  return lines.join('\n');
}

export function loadDraft() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DRAFT);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.pillars) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveDraft(draft) {
  try {
    localStorage.setItem(
      STORAGE_KEYS.DRAFT,
      JSON.stringify({ ...draft, updatedAt: Date.now() })
    );
  } catch {
    // Ignore quota/private-mode errors cleanly
  }
}

export function clearDraft() {
  try {
    localStorage.removeItem(STORAGE_KEYS.DRAFT);
  } catch {
    // Ignore
  }
}

export function loadHistory() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.HISTORY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveSessionToHistory(diagnosis) {
  const list = loadHistory();
  // Avoid duplicating if the same diagnosis id is updated
  const existingIdx = list.findIndex((item) => item.id === diagnosis.id);
  if (existingIdx >= 0) {
    list[existingIdx] = diagnosis;
  } else {
    list.unshift(diagnosis);
  }
  const trimmed = list.slice(0, 20);
  try {
    localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(trimmed));
  } catch {
    // Ignore
  }
  return trimmed;
}

export function deleteHistoryItem(id) {
  const next = loadHistory().filter((item) => item.id !== id);
  try {
    localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  return next;
}
