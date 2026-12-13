(() => {
  'use strict';

  const POOLS = [
    {
      id: 'antigravity',
      name: 'Antigravity (IDE & CLI)',
      badge: 'IDE / AGY',
      url: 'https://antigravity.google/',
      color: '#38bdf8',
      rgb: [0.22, 0.74, 0.97],
      pos: { x: 50, y: 42 },
      role: 'Primary agentic coding harness, multi-file diffs, terminal & subagents.',
      tagline: 'Your core execution engine: save its quota for multi-file edits, debugging, and verification.',
      mainPurpose: 'Google\'s dedicated agentic coding IDE and CLI. Unlike a generic chat box, Antigravity maintains workspace awareness, reads your repository structure, applies multi-file diffs, runs terminal commands, and coordinates subagents to build and verify software end-to-end.',
      setupSteps: [
        'Use Antigravity IDE as your main workspace for multi-file refactors, test runs, and subagent orchestration.',
        'Install or use the <code>agy</code> CLI for terminal-driven tasks when you want lightweight execution.',
        'Pair with a <code>handoff.md</code> file so Gemini Web or AI Studio scripts can prepare plans before Antigravity executes them.'
      ],
      snippets: [
        {
          label: 'Example handoff prompt inside Antigravity',
          code: 'Read handoff.md and result.md, inspect git diff, and run the test suite to verify everything passes.'
        }
      ],
      tosDonts: [
        'Do not attempt to bypass quota/rate-limit checks, spoof identity, or share/rotate multiple fake accounts.',
        'Do not run infinite unattended retry loops that burn tokens when a command is clearly failing.'
      ],
      tosSafe: 'Use Antigravity for high-leverage coding execution while offloading heavy PDF reading, brainstorming, and single-file Q&A to other pools.',
      projects: [
        { title: 'Multi-File Feature Implementation', desc: 'Execute well-scoped implementation plans drafted in Gemini Web or NotebookLM.' },
        { title: 'Automated Test & Fix Loops', desc: 'Let subagents run test suites, read stack traces, and patch failing modules.' },
        { title: 'Orchestrating AI Studio Helpers', desc: 'Have Hydrogen package context and call your own Gemini API script when a second opinion is needed.' }
      ]
    },
    {
      id: 'gemini-web',
      name: 'Gemini Web + MCP',
      badge: 'WEB / MCP',
      url: 'https://gemini.google.com/',
      color: '#a855f7',
      rgb: [0.66, 0.33, 0.97],
      pos: { x: 14, y: 44 },
      role: 'Consumer web chat with official Custom MCP Connectors & Canvas.',
      tagline: 'Separate consumer quota: wire Desktop Commander or Bridge MCP to read/edit local repos from your browser.',
      mainPurpose: 'Google\'s flagship consumer AI assistant for everyday chat, brainstorming, Canvas UI previews, Deep Research, and Workspace tasks. With Custom MCP Connectors, it can also read and edit local files, though Antigravity agents cannot directly drive it.',
      setupSteps: [
        'Run your local bridge: double-click <code>start-mcp.bat</code> (Desktop Commander Remote) or run <code>npx @markmayandi/bridge .</code> inside a repo.',
        'In <strong>gemini.google.com</strong> (personal Google account with Gemini History ON), open <strong>Settings / Customize -> Connectors -> + Custom</strong>.',
        'Paste <code>https://mcp.desktopcommander.app/mcp</code> (or your Bridge HTTPS URL), leave Client ID/Secret blank, and link your account.',
        'In chat, explicitly tell Gemini to use Desktop Commander (so built-in Canvas does not hijack the prompt).',
        '<strong>Sandbox limitation:</strong> Generated images in Gemini Web live inside Gemini\'s browser sandbox without a raw byte stream, so MCP cannot write generated PNGs directly to disk. Download generated images manually, or ask Gemini Web to write a procedural SVG/code file via MCP instead.'
      ],
      snippets: [
        {
          label: 'Desktop Commander Remote (PowerShell / CMD)',
          code: 'npx @wonderwhy-er/desktop-commander@latest remote'
        },
        {
          label: 'Bridge MCP (Project-Scoped Tunnel)',
          code: 'npx @markmayandi/bridge .'
        },
        {
          label: 'Prompt that forces MCP instead of Canvas',
          code: 'Use Desktop Commander (write_file) to create C:\\path\\to\\file.js, then run list_directory to verify it exists.'
        }
      ],
      tosDonts: [
        'Do not automate gemini.google.com with Tampermonkey/Greasemonkey bots or headless scrapers to farm it as a free REST API.',
        'Do not auto-approve MCP tool calls on untrusted webpages, GitHub issues, or third-party READMEs: indirect prompt injection can trigger malicious local shell commands.'
      ],
      tosSafe: 'Official Custom Connectors are built by Google for interactive use. Keep a human in the loop for tool-call approvals and use handoff files.',
      projects: [
        { title: 'Quota-Saving Planner', desc: 'Read repo files via MCP, design a sprint plan, and write handoff.md for Antigravity.' },
        { title: 'Fallback Bug-Fixer', desc: 'When Antigravity quota runs out, inspect logs, patch a file, and run npm test via Desktop Commander.' },
        { title: 'Interactive UI Prototyping', desc: 'Use Gemini Canvas for quick visual HTML/CSS mockups before moving code into your repo.' }
      ]
    },
    {
      id: 'ai-studio',
      name: 'Google AI Studio / API',
      badge: 'API / KEY',
      url: 'https://aistudio.google.com/',
      color: '#f59e0b',
      rgb: [0.96, 0.62, 0.04],
      pos: { x: 50, y: 13 },
      role: 'Developer playground, raw model controls & programmatic GEMINI_API_KEY.',
      tagline: 'Dedicated API quota (free tier + optional AI Pro $10/mo stacked GCP credits) for scripts, tools & custom MCPs.',
      mainPurpose: 'Google\'s developer workbench and API key console for building software on top of the Gemini API. It exposes raw system instructions, temperature, structured JSON schemas, and programmatic HTTP endpoints, making it a primary pool Antigravity agents can directly summon via scripts or CLI.',
      setupSteps: [
        'Sign in at <strong>aistudio.google.com</strong> and click <strong>Get API key</strong> to create a <code>GEMINI_API_KEY</code>.',
        '<strong>Playground vs. Free-Tier API Key:</strong> The AI Studio browser Playground uses your Google AI Pro daily quota (unlocking <code>gemini-4-neon</code> and <code>Nano Banana 3</code> interactively). On an unbilled Free-Tier API key, <code>gemini-4-hydrogen</code> works out of the box (metered per GCP project across RPM, TPM, and RPD resetting midnight PT; baseline ~5 RPM / 250K TPM / ~20 RPD), while <code>gemini-4-neon</code>, <code>gemini-4-carbon</code>, and Nano Banana return <code>429 (limit: 0)</code>.',
        '<strong>Student / AI Pro Credits ($10/mo stacked up to 12 mos):</strong> Click <strong>Redeem API credits</strong> in AI Studio and set up a <strong>Prepay Cloud Billing</strong> account (one-time $5 minimum deposit). Prepay stops with HTTP 402 at $0 (no runaway bills), burns promo credits first, unlocks <code>gemini-4-neon</code> / <code>Nano Banana 3</code> over the API, and excludes your API prompts from Google model training.',
        'Store the key in your environment or a local folder outside Git, and wire a small script or MCP tool so Antigravity agents can call it.'
      ],
      snippets: [
        {
          label: 'Set API Key in PowerShell',
          code: '$env:GEMINI_API_KEY = "your-api-key-here"'
        },
        {
          label: 'Quick cURL test against Gemini API (Free-Tier eligible)',
          code: 'curl "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent?key=$env:GEMINI_API_KEY" -H "Content-Type: application/json" -d "{\\"contents\\":[{\\"parts\\":[{\\"text\\":\\"Hello\\"}]}]}"'
        }
      ],
      tosDonts: [
        'Do not hardcode or push API keys to public GitHub repositories.',
        'Do not use free-tier keys with sensitive proprietary/PII data if your tier allows Google data logging. Check billing/privacy terms first.'
      ],
      tosSafe: 'AI Studio is explicitly designed for programmatic scripts, batch jobs, structured JSON pipelines, and custom agent tools.',
      projects: [
        { title: 'Hydrogen -> Neon Escalation Script', desc: 'A tiny CLI script that bundles 5 files and asks Neon for an architectural review.' },
        { title: 'Token Usage Logger', desc: 'Read usageMetadata.totalTokenCount from every API response to build a real local spend chart.' },
        { title: 'Batch Data/JSON Classifier', desc: 'Process hundreds of rows with strict JSON schema output without touching IDE quota.' }
      ]
    },
    {
      id: 'notebooklm',
      name: 'NotebookLM',
      badge: 'DOCS / RAG',
      url: 'https://notebooklm.google.com/',
      color: '#34d399',
      rgb: [0.20, 0.83, 0.60],
      pos: { x: 16, y: 15 },
      role: 'Source-grounded research workspace for PDFs, docs, videos & repos.',
      tagline: 'Zero Antigravity tokens spent on digesting 500-page PDFs, API manuals, or architecture docs.',
      mainPurpose: 'A source-grounded research and synthesis notebook. Instead of relying on general pretraining, it indexes the exact PDFs, markdown files, Google Docs, and links you upload so you can query huge reference sets with inline citations and generate Audio Overviews.',
      setupSteps: [
        'Create a notebook at <strong>notebooklm.google.com</strong> and upload PDFs, Google Docs, markdown specs, or YouTube/web links.',
        'Attach a NotebookLM notebook directly inside a <strong>Gemini Web</strong> chat to query it with your chosen model.',
        '<strong>Optional CLI / MCP:</strong> Consumer accounts have no official public API, but community tools like <code>notebooklm-mcp-cli</code> (<code>nlm</code>) bridge NotebookLM to Antigravity via browser CDP/session cookies. Enterprise accounts can use the official Discovery Engine REST API.'
      ],
      snippets: [
        {
          label: 'Community NotebookLM CLI / MCP (Consumer accounts)',
          code: 'npx @m4ykeldev/notebooklm-mcp\n# Or check jacob-bd/notebooklm-mcp-cli (nlm CLI)'
        },
        {
          label: 'Prompt for extracting an Antigravity-ready spec',
          code: 'Based only on the uploaded API docs, produce a concise markdown implementation checklist with exact endpoint paths and payload schemas.'
        }
      ],
      tosDonts: [
        'Do not upload confidential third-party data you are not authorized to store in cloud notebooks.',
        'Be cautious with unofficial cookie/CDP scrapers (like community nlm CLIs): UI changes can break them and aggressive automation risks account limits.'
      ],
      tosSafe: 'Use NotebookLM as your "context compression layer" before pasting a tight 1-page spec into Antigravity.',
      projects: [
        { title: 'SDK & Paper Synthesizer', desc: 'Dump 10 research papers or SDK PDFs and extract exact formulas/schemas.' },
        { title: 'Codebase Onboarding Guide', desc: 'Upload concatenated markdown docs and generate a clean architecture briefing.' },
        { title: 'Audio Deep-Dive', desc: 'Listen to a generated audio walkthrough of a complex spec while away from your desk.' }
      ]
    },
    {
      id: 'jules-firebase',
      name: 'Jules & Firebase Studio',
      badge: 'CLOUD / ASYNC',
      url: 'https://jules.google/',
      color: '#ec4899',
      rgb: [0.93, 0.28, 0.60],
      pos: { x: 84, y: 15 },
      role: 'Asynchronous GitHub agent (Jules) & cloud dev workspace (Firebase Studio).',
      tagline: 'Offload background PRs, dependency bumps, and cloud-hosted prototyping to Google\'s cloud runners.',
      mainPurpose: 'Google\'s cloud-hosted coding environments. Jules acts as an asynchronous GitHub agent that clones your repo in the cloud, runs tasks in the background, and opens pull requests; Firebase Studio provides a full browser-based cloud IDE with Gemini assistance.',
      setupSteps: [
        '<strong>Jules (GitHub App):</strong> Install the Jules GitHub App at <code>jules.google</code>. Any agent in Antigravity can then trigger a Jules run by opening a GitHub issue with the <code>jules</code> label.',
        '<strong>Jules CLI / API:</strong> Install the <code>jules</code> CLI or generate an API key at <code>jules.google.com</code> (<code>X-Goog-Api-Key</code>) to launch remote sessions and pull patches locally with <code>jules remote pull --session &lt;ID&gt;</code>.',
        '<strong>Firebase Studio:</strong> Open <code>firebase.studio</code> to spin up a browser-based cloud workspace with Gemini assistance and live previews.'
      ],
      snippets: [
        {
          label: 'Trigger Jules from Antigravity via GitHub Issue',
          code: 'gh issue create --title "Add parser unit tests" --body "Cover empty inputs and malformed dates in src/utils/parser.ts" --label jules'
        },
        {
          label: 'Trigger & pull Jules via Jules CLI',
          code: 'jules remote new --repo . --session "Add unit tests for src/utils/parser.ts and open a PR"\n# Apply patch locally without waiting for a PR:\njules remote pull --session <SESSION_ID>'
        }
      ],
      tosDonts: [
        'Do not use cloud dev workspaces for crypto-mining, stress-testing external targets, or non-development compute abuse.',
        'Do not auto-merge agent PRs without reviewing diffs and CI results.'
      ],
      tosSafe: 'Great for parallelizing boring chores (test coverage, migrations, boilerplate) in the background while you work locally.',
      projects: [
        { title: 'Background Test Coverage', desc: 'Queue Jules on low-priority modules via gh issue --label jules to get reviewable PRs.' },
        { title: 'Zero-Install Cloud Sandbox', desc: 'Spin up a Next.js or Firebase prototype in Firebase Studio without cluttering your PC.' }
      ]
    },
    {
      id: 'colab',
      name: 'Google Colab',
      badge: 'GPU / NOTEBOOK',
      url: 'https://colab.research.google.com/',
      color: '#fb923c',
      rgb: [0.98, 0.57, 0.24],
      pos: { x: 75, y: 71 },
      role: 'Hosted Python notebooks, free GPU/TPU tiers & Colab CLI / MCP.',
      tagline: 'Run heavy Python data crunching, embeddings, or ML jobs programmatically or in the browser.',
      mainPurpose: 'A hosted Jupyter notebook environment with free cloud CPUs, GPUs, and TPUs plus built-in Gemini code generation. Its main purpose is interactive Python data science, ML training/inference, and reproducible experiments, now backed by an official CLI, Antigravity plugin, and hosted Colab MCP endpoint.',
      setupSteps: [
        '<strong>Browser:</strong> Open <strong>colab.research.google.com</strong> and switch hardware under <strong>Runtime -> Change runtime type</strong> (CPU / T4 GPU).',
        '<strong>Official CLI (Linux / macOS / WSL):</strong> <code>google-colab-cli</code> requires Linux, macOS, or WSL on Windows. Install via <code>uv</code> or <code>pip</code> to run ephemeral scripts with <code>colab run</code> or open SSH tunnels with <code>colab ssh</code>.',
        '<strong>Antigravity Plugin &amp; Hosted Colab MCP:</strong> Install the official plugin (<code>agy plugin install https://github.com/googlecolab/google-colab-cli</code>) or connect via the hosted Colab API (<code>colab.googleapis.com</code>) &amp; MCP endpoint (great for native Windows!).'
      ],
      snippets: [
        {
          label: 'Install Antigravity Colab plugin or CLI (Linux / macOS / WSL)',
          code: 'agy plugin install https://github.com/googlecolab/google-colab-cli\n# Or via uv (Linux / macOS / WSL):\nuv tool install google-colab-cli\ncolab run my_script.py'
        },
        {
          label: 'Read Secret API key inside Colab Python',
          code: 'from google.colab import userdata\napi_key = userdata.get("GEMINI_API_KEY")'
        }
      ],
      tosDonts: [
        'Do not run crypto-mining, proxy relays, or persistent background servers on free Colab GPUs.',
        'Do not attempt to bypass idle-timeout checks.'
      ],
      tosSafe: 'Use Colab for genuine interactive data science, model evaluation, embedding generation, and one-off Python scripts.',
      projects: [
        { title: 'Embedding & RAG Indexer', desc: 'Generate vector embeddings for a large dataset on a cloud GPU and export the index.' },
        { title: 'Prompt Eval Harness', desc: 'Benchmark 50 test prompts against your AI Studio API key in a clean pandas table.' }
      ]
    },
    {
      id: 'workspace-search',
      name: 'Workspace & Search AI',
      badge: 'SUITE / SEARCH',
      url: 'https://workspace.google.com/',
      color: '#60a5fa',
      rgb: [0.38, 0.65, 0.98],
      pos: { x: 50, y: 89 },
      role: 'Gemini sidebars in Docs/Sheets/Drive/Gmail + Google Search AI Mode.',
      tagline: 'Handle everyday writing, spreadsheet formulas, and live web lookups outside your coding quota.',
      mainPurpose: 'Embedded AI helpers inside Google\'s productivity suite (Docs, Sheets, Gmail, Drive) and Search. Built for drafting prose, summarizing email threads, generating spreadsheet formulas, and quick live-web error/library lookups.',
      setupSteps: [
        'Use the <strong>Ask Gemini</strong> side panel inside Google Docs, Sheets, Gmail, or Drive.',
        'Use <strong>Search AI Mode</strong> for quick up-to-date web lookups, library comparisons, and error-message triage.'
      ],
      snippets: [
        {
          label: 'Quick Sheets Gemini prompt',
          code: 'Create a formula that sums column D where column B equals "API" and date in column A is within the last 7 days.'
        }
      ],
      tosDonts: [
        'Do not automate Workspace sidebars or Search AI Mode via browser bots or scrapers.'
      ],
      tosSafe: 'Keep non-coding tasks (emails, spreadsheets, quick web research) here so Antigravity stays 100% dedicated to code.',
      projects: [
        { title: 'Release Notes & Changelogs', desc: 'Draft user-facing announcements in Google Docs directly from a pasted git log.' },
        { title: 'API Cost Tracker Sheet', desc: 'Ask Gemini in Sheets to build pivot formulas for your AI Studio token logs.' }
      ]
    },
    {
      id: 'gemini-cli',
      name: 'Gemini CLI / Code Assist',
      badge: 'CLI / 1K RPD',
      url: 'https://geminicli.com/',
      color: '#2dd4bf',
      rgb: [0.18, 0.83, 0.75],
      pos: { x: 50, y: 69 },
      role: 'Terminal agent (1,000 req/day OAuth) + IDE Code Assist (6,000 completions/day).',
      tagline: 'Massive separate free coding pool when signed in with your personal Google account via OAuth.',
      mainPurpose: 'Google\'s open-source terminal coding agent and IDE extension suite (VS Code / JetBrains). Signing in with your personal Google account (Gemini Code Assist Free Tier) unlocks 1,000 CLI requests/day plus 6,000 IDE code completions and 240 chat queries/day, separate from AI Studio\'s 250 RPD API key limit.',
      setupSteps: [
        'Run <code>npx @google/gemini-cli</code> (or install globally with <code>npm i -g @google/gemini-cli</code>) in your terminal.',
        'Choose <strong>Login with Google</strong> (OAuth) instead of an API key to tap into the <strong>1,000 req/day</strong> Gemini Code Assist free pool.',
        'From Antigravity, agents can invoke Gemini CLI in headless one-shot mode (<code>gemini -p "..."</code>) to delegate sub-tasks or get second opinions.',
        'Optionally install the <strong>Gemini Code Assist</strong> extension in VS Code or JetBrains for inline completions and chat.'
      ],
      snippets: [
        {
          label: 'Run Gemini CLI interactively (OAuth = 1,000 RPD)',
          code: 'npx @google/gemini-cli'
        },
        {
          label: 'One-shot headless call from Antigravity or scripts',
          code: 'gemini -p "Review src/auth.ts for edge cases and print a concise fix list"'
        }
      ],
      tosDonts: [
        'Do not rotate multiple fake Google accounts to multiply the 1,000 RPD cap.',
        'Do not run destructive shell commands in auto-approve/YOLO mode without version control.'
      ],
      tosSafe: 'Use Gemini CLI via OAuth for terminal coding, repo Q&A, and headless sub-tasks, keeping your AI Studio key for pure API scripts.',
      projects: [
        { title: 'Headless Subagent Helper', desc: 'Let Antigravity call gemini -p "..." to summarize logs or draft tests using the 1,000 RPD pool.' },
        { title: 'IDE Inline Autocomplete', desc: 'Use Code Assist in VS Code for 6,000/day inline completions while saving Antigravity for multi-file edits.' }
      ]
    },
    {
      id: 'your-computer',
      isHub: true,
      name: 'YOUR COMPUTER',
      badge: 'LOCAL HUB',
      url: 'https://github.com/wonderwhy-er/DesktopCommanderMCP',
      color: '#e2e8f0',
      rgb: [0.89, 0.91, 0.94],
      pos: { x: 25, y: 71 },
      role: 'Local filesystem, terminal, MCP launcher & handoff.md.',
      tagline: 'Your local machine: the shared ground where Antigravity and Gemini Web MCP meet.',
      mainPurpose: 'Your local PC, files, and terminal environment. Antigravity edits it directly as your IDE, while Gemini Web reaches it through your local Desktop Commander Remote (start-mcp.bat) or Bridge MCP tunnel.',
      setupSteps: [
        'Keep a local MCP launcher script (e.g. <code>C:\\path\\to\\your-mcp-folder\\start-mcp.bat</code>) handy for Gemini Web sessions.',
        'Use a shared <code>handoff.md</code> and <code>result.md</code> inside your project folder so Antigravity and Gemini Web can pass tasks back and forth.',
        'Close the launcher terminal window when you finish a session to immediately cut off remote MCP access.'
      ],
      snippets: [
        {
          label: 'Launch Desktop Commander Remote locally',
          code: 'npx @wonderwhy-er/desktop-commander@latest remote'
        },
        {
          label: 'Example handoff.md prompt for Gemini Web',
          code: 'Use Desktop Commander to read <your-project-dir>\\handoff.md, complete the tasks, and write a summary to result.md.'
        }
      ],
      tosDonts: [
        'Do not expose an unauthenticated local MCP server directly to the public internet.',
        'Do not leave remote terminal access running unattended, and never auto-approve tool calls triggered by untrusted web pages, GitHub issues, or third-party READMEs (indirect prompt injection risk).'
      ],
      tosSafe: 'Keep manual "Allow" approvals enabled, close start-mcp.bat when done, use project-scoped/sandboxed MCPs (bridge or easy-mcp) for untrusted repos, and rely on Git to inspect or revert changes.',
      projects: [
        { title: 'Two-Model Handoff Folder', desc: 'Have Antigravity write plans to handoff.md, let Gemini Web execute via MCP, then review diffs locally.' },
        { title: 'Local Test Runner', desc: 'Let Gemini Web run npm test or pytest on your machine when Antigravity quota is exhausted.' }
      ]
    },
    {
      id: 'github',
      isHub: true,
      name: 'GitHub',
      badge: 'REPO HUB',
      url: 'https://github.com/',
      color: '#94a3b8',
      rgb: [0.58, 0.64, 0.72],
      pos: { x: 86, y: 44 },
      role: 'Shared code host: PRs, branches, CI, and repo attachments (<100MB).',
      tagline: 'The cloud source of truth linking Antigravity, Jules, Gemini Web, and Colab.',
      mainPurpose: 'Your central Git hosting hub. Antigravity pushes/pulls branches via git and gh CLI, Jules opens background PRs against it, Gemini Web can attach repos under 100MB for Q&A and planning, and Colab loads/saves notebooks directly from it.',
      setupSteps: [
        'Keep your active projects pushed to GitHub (private or public) with clean branch protection.',
        'Connect GitHub in <strong>jules.google</strong> for async PRs, or attach a repo (<100MB) inside <strong>gemini.google.com</strong> for architecture planning.',
        'In Colab, use <strong>File -> Open notebook -> GitHub</strong> or save directly to a branch.'
      ],
      snippets: [
        {
          label: 'Quick status & PR check with GitHub CLI',
          code: 'gh status; gh pr list'
        }
      ],
      tosDonts: [
        'Do not commit .env files, GEMINI_API_KEY values, or MCP auth tokens to any GitHub repo.',
        'Do not auto-merge AI-generated PRs without reviewing diffs and CI checks.'
      ],
      tosSafe: 'Use feature branches and PRs as your safety net whenever multiple AI pools touch the same codebase.',
      projects: [
        { title: 'Multi-Pool Git Flow', desc: 'Plan in Gemini Web (repo attached), implement in Antigravity, and queue unit-test PRs in Jules.' },
        { title: 'Colab Notebook Sync', desc: 'Version-control your Colab experiments in a dedicated /notebooks branch.' }
      ]
    }
  ];

  // Realistic bridge map with directional flow; Workspace/Search floats solo.
  const CONNECTIONS = [
    { from: 'ai-studio', to: 'antigravity', label: 'API / CLI', dir: 'both' },
    { from: 'jules-firebase', to: 'antigravity', label: 'Jules CLI / gh issue', dir: 'both' },
    { from: 'colab', to: 'antigravity', label: 'Colab CLI / API', dir: 'both' },
    { from: 'notebooklm', to: 'antigravity', label: 'Community nlm MCP', dir: 'both' },
    { from: 'gemini-cli', to: 'antigravity', label: 'gemini -p CLI', dir: 'both' },
    { from: 'gemini-cli', to: 'your-computer', label: 'Local Terminal / IDE', dir: 'both' },
    { from: 'gemini-cli', to: 'github', label: 'git / gh CLI', dir: 'both' },
    { from: 'antigravity', to: 'your-computer', label: 'Local IDE / Files', dir: 'both' },
    { from: 'gemini-web', to: 'your-computer', label: 'MCP Bridge', dir: 'both' },
    { from: 'notebooklm', to: 'gemini-web', label: 'Attach Notebook', dir: 'to' },
    { from: 'antigravity', to: 'github', label: 'git / gh CLI', dir: 'both' },
    { from: 'jules-firebase', to: 'github', label: 'Async PRs', dir: 'both' },
    { from: 'gemini-web', to: 'github', label: 'Repo <100MB', dir: 'to', curveY: -180 },
    { from: 'colab', to: 'github', label: 'Open / Save .ipynb', dir: 'both' }
  ];

  // State
  let activePoolId = null;
  let lastFocusedNode = null;

  // DOM
  const stageViewport = document.getElementById('stage-viewport');
  const hudBar = document.querySelector('.hud-bar');
  const stageEl = document.getElementById('constellation-stage');
  const butterflyLayer = document.querySelector('.butterfly-layer');
  const linesSvg = document.getElementById('constellation-lines');
  const labelsLayer = document.getElementById('labels-layer');
  const nodesLayer = document.getElementById('nodes-layer');
  const detailOverlay = document.getElementById('detail-overlay');
  const detailBadge = document.getElementById('detail-badge');
  const detailTitle = document.getElementById('detail-title');
  const detailTagline = document.getElementById('detail-tagline');
  const detailLaunch = document.getElementById('detail-launch-link');
  const detailBody = document.getElementById('detail-body');
  const closeDetailBtn = document.getElementById('close-detail-btn');
  const tabBtns = Array.from(document.querySelectorAll('.tab-btn'));

  function renderConstellation() {
    linesSvg.innerHTML = `
      <defs>
        <filter id="flow-glow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="2.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
    `;
    labelsLayer.innerHTML = '';
    nodesLayer.innerHTML = '';

    for (const conn of CONNECTIONS) {
      const a = POOLS.find((p) => p.id === conn.from);
      const b = POOLS.find((p) => p.id === conn.to);
      if (!a || !b) continue;

      const x1 = a.pos.x * 10;
      const y1 = a.pos.y * 6.2;
      const x2 = b.pos.x * 10;
      const y2 = b.pos.y * 6.2;

      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2 + (conn.curveY || 0);
      const d = conn.curveY
        ? `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`
        : `M ${x1} ${y1} L ${x2} ${y2}`;

      const basePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      basePath.setAttribute('d', d);
      basePath.classList.add('flow-base');
      basePath.dataset.pair = `${conn.from},${conn.to}`;
      linesSvg.appendChild(basePath);

      const fwdPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      fwdPath.setAttribute('d', d);
      fwdPath.setAttribute('filter', 'url(#flow-glow)');
      fwdPath.classList.add('flow-ripple');
      fwdPath.dataset.pair = `${conn.from},${conn.to}`;
      linesSvg.appendChild(fwdPath);

      if (conn.dir === 'both') {
        const revPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        revPath.setAttribute('d', d);
        revPath.classList.add('flow-ripple-rev');
        revPath.dataset.pair = `${conn.from},${conn.to}`;
        linesSvg.appendChild(revPath);
      }

      const mx = conn.curveY ? 0.25 * x1 + 0.5 * cx + 0.25 * x2 : (x1 + x2) / 2;
      const my = conn.curveY ? 0.25 * y1 + 0.5 * cy + 0.25 * y2 : (y1 + y2) / 2;

      const pill = document.createElement('div');
      pill.className = 'bridge-pill';
      pill.style.left = `${mx / 10}%`;
      pill.style.top = `${my / 6.2}%`;
      pill.dataset.pair = `${conn.from},${conn.to}`;
      pill.textContent = conn.label;
      labelsLayer.appendChild(pill);
    }

    for (const pool of POOLS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pool-node' + (pool.isHub ? ' is-hub' : '');
      btn.style.left = `${pool.pos.x}%`;
      btn.style.top = `${pool.pos.y}%`;
      btn.style.setProperty('--node-color', pool.color);
      btn.dataset.poolId = pool.id;

      const badgeHtml = `<span class="node-hub-tag">${pool.badge}</span>`;

      btn.innerHTML = `
        <div class="node-top">
          <span class="node-orb" aria-hidden="true"></span>
          <div class="node-badges">${badgeHtml}</div>
        </div>
        <h2 class="node-title">${pool.name}</h2>
        <p class="node-role">${pool.role}</p>
      `;

      btn.addEventListener('mouseenter', () => highlightConnections(pool.id, true));
      btn.addEventListener('mouseleave', () => highlightConnections(pool.id, false));
      btn.addEventListener('click', () => openPool(pool.id, btn));

      nodesLayer.appendChild(btn);
    }
  }

  function highlightConnections(poolId, on) {
    linesSvg.querySelectorAll('.flow-base, .flow-ripple, .flow-ripple-rev').forEach((el) => {
      const pair = el.dataset.pair.split(',');
      if (pair.includes(poolId)) {
        el.classList.toggle('is-highlighted', on);
      }
    });
    labelsLayer.querySelectorAll('.bridge-pill').forEach((el) => {
      const pair = el.dataset.pair.split(',');
      if (pair.includes(poolId)) {
        el.classList.toggle('is-highlighted', on);
      }
    });
  }

  function setActiveSectionTab(sectionId) {
    tabBtns.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.section === sectionId);
    });
  }

  function openPool(poolId, triggerEl = null) {
    const pool = POOLS.find((p) => p.id === poolId);
    if (!pool) return;

    if (triggerEl) lastFocusedNode = triggerEl;
    activePoolId = poolId;
    stageEl.style.transformOrigin = `${pool.pos.x}% ${pool.pos.y}%`;
    stageEl.classList.add('is-zoomed');
    if (butterflyLayer) {
      butterflyLayer.classList.add('is-zoomed');
    }

    detailOverlay.classList.add('is-open');
    detailOverlay.setAttribute('aria-hidden', 'false');

    // Update WebGL target
    shaderTarget.zoom = 1.65;
    shaderTarget.cx = pool.pos.x / 100;
    shaderTarget.cy = 1.0 - pool.pos.y / 100;
    shaderTarget.accent = pool.rgb;

    renderDetailHeader(pool);
    renderDetailBody(pool);
    detailBody.scrollTop = 0;
    setActiveSectionTab('setup');
    closeDetailBtn.focus();
  }

  function closePool() {
    activePoolId = null;
    stageEl.classList.remove('is-zoomed');
    if (butterflyLayer) {
      butterflyLayer.classList.remove('is-zoomed');
    }
    detailOverlay.classList.remove('is-open');
    detailOverlay.setAttribute('aria-hidden', 'true');

    shaderTarget.zoom = 1.0;
    shaderTarget.cx = 0.5;
    shaderTarget.cy = 0.5;
    shaderTarget.accent = [0.22, 0.74, 0.97];
    if (lastFocusedNode) {
      lastFocusedNode.focus();
      lastFocusedNode = null;
    }
  }

  function renderDetailHeader(pool) {
    detailBadge.textContent = pool.badge;
    detailBadge.style.borderColor = pool.color;
    detailTitle.textContent = pool.name;
    detailTagline.textContent = pool.tagline;
    detailLaunch.href = pool.url;
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function renderDetailBody(pool) {
    const stepsHtml = pool.setupSteps.map((s) => `<li>${s}</li>`).join('');
    const snippetsHtml = pool.snippets
      .map(
        (sn, idx) => `
        <div class="detail-section">
          <h3>${escapeHtml(sn.label)}</h3>
          <div class="code-block">
            <button type="button" class="copy-btn" data-snippet-idx="${idx}">Copy</button>
            <code>${escapeHtml(sn.code)}</code>
          </div>
        </div>`
      )
      .join('');

    const dontsHtml = pool.tosDonts.map((d) => `<li>${escapeHtml(d)}</li>`).join('');
    const projectsHtml = pool.projects
      .map(
        (pr) => `
        <div class="project-card">
          <h4>${escapeHtml(pr.title)}</h4>
          <p>${escapeHtml(pr.desc)}</p>
        </div>`
      )
      .join('');

    detailBody.innerHTML = `
      <div class="purpose-box">
        <strong>Main Purpose:</strong> ${escapeHtml(pool.mainPurpose)}
      </div>

      <section id="sec-setup" class="detail-section-block" data-section="setup">
        <h3 class="section-heading">Setup (CLI / MCP / Keys)</h3>
        <ol class="step-list">${stepsHtml}</ol>
        ${snippetsHtml}
      </section>

      <section id="sec-tos" class="detail-section-block" data-section="tos">
        <h3 class="section-heading">ToS Red Lines</h3>
        <div class="callout-danger">
          <strong>Do NOT do this:</strong>
          <ul class="bullet-list" style="margin-top:8px;">${dontsHtml}</ul>
        </div>
        <div class="callout-safe">
          <strong>Safe &amp; Intended Workflow:</strong>
          <p style="margin:6px 0 0;">${escapeHtml(pool.tosSafe)}</p>
        </div>
      </section>

      <section id="sec-projects" class="detail-section-block" data-section="projects">
        <h3 class="section-heading">Project Ideas</h3>
        <div class="project-grid">${projectsHtml}</div>
      </section>
    `;

    detailBody.querySelectorAll('.copy-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const code = pool.snippets[Number(btn.dataset.snippetIdx)].code;
        try {
          await navigator.clipboard.writeText(code);
          btn.textContent = 'Copied!';
          setTimeout(() => {
            btn.textContent = 'Copy';
          }, 1400);
        } catch {
          btn.textContent = 'Select & Ctrl+C';
        }
      });
    });
  }

  function stepPool(delta) {
    if (!activePoolId) return;
    const idx = POOLS.findIndex((p) => p.id === activePoolId);
    const nextIdx = (idx + delta + POOLS.length) % POOLS.length;
    openPool(POOLS[nextIdx].id);
  }

  // Smooth scroll to section when clicking fixed tab header
  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(`sec-${btn.dataset.section}`);
      if (!target) return;
      const top = target.offsetTop - detailBody.offsetTop - 8;
      detailBody.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
      setActiveSectionTab(btn.dataset.section);
    });
  });

  // Auto-highlight active tab on scroll
  detailBody.addEventListener('scroll', () => {
    const sections = Array.from(detailBody.querySelectorAll('.detail-section-block'));
    if (!sections.length) return;

    const atBottom = detailBody.scrollTop + detailBody.clientHeight >= detailBody.scrollHeight - 12;
    if (atBottom) {
      setActiveSectionTab(sections[sections.length - 1].dataset.section);
      return;
    }

    const scrollAnchor = detailBody.scrollTop + detailBody.offsetTop + 48;
    let currentId = sections[0].dataset.section;
    for (const sec of sections) {
      if (sec.offsetTop <= scrollAnchor) {
        currentId = sec.dataset.section;
      }
    }
    setActiveSectionTab(currentId);
  });

  document.getElementById('close-detail-btn').addEventListener('click', closePool);
  document.getElementById('footer-close-btn').addEventListener('click', closePool);
  document.getElementById('prev-pool-btn').addEventListener('click', () => stepPool(-1));
  document.getElementById('next-pool-btn').addEventListener('click', () => stepPool(1));

  detailOverlay.addEventListener('click', (e) => {
    if (e.target === detailOverlay) closePool();
  });

  document.addEventListener('keydown', (e) => {
    if (!activePoolId) return;
    if (e.key === 'Escape') closePool();
    if (e.key === 'ArrowLeft') stepPool(-1);
    if (e.key === 'ArrowRight') stepPool(1);
  });

  // =========================================================================
  // WebGL Volumetric Nebula + Parallax Starfield Shader
  // =========================================================================
  const canvas = document.getElementById('nebula-canvas');
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false });

  const shaderTarget = {
    zoom: 1.0,
    cx: 0.5,
    cy: 0.5,
    accent: [0.22, 0.74, 0.97]
  };
  const shaderCurrent = {
    zoom: 1.0,
    cx: 0.5,
    cy: 0.5,
    accent: [0.22, 0.74, 0.97],
    mx: 0.5,
    my: 0.5
  };

  window.addEventListener('mousemove', (e) => {
    shaderCurrent.mx = e.clientX / Math.max(1, window.innerWidth);
    shaderCurrent.my = 1.0 - e.clientY / Math.max(1, window.innerHeight);
  });

  if (gl) {
    const VERT_SRC = `
      attribute vec2 a_pos;
      varying vec2 v_uv;
      void main() {
        v_uv = a_pos * 0.5 + 0.5;
        gl_Position = vec4(a_pos, 0.0, 1.0);
      }
    `;

    const FRAG_SRC = `
      precision highp float;
      varying vec2 v_uv;
      uniform vec2 u_res;
      uniform vec2 u_mouse;
      uniform vec2 u_center;
      uniform float u_zoom;
      uniform float u_time;
      uniform vec3 u_accent;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.52;
        for (int i = 0; i < 5; i++) {
          v += a * noise(p);
          p = mat2(0.8, 0.6, -0.6, 0.8) * p * 2.02;
          a *= 0.5;
        }
        return v;
      }

      float starLayer(vec2 uv, float scale, float seed) {
        vec2 gv = fract(uv * scale) - 0.5;
        vec2 id = floor(uv * scale);
        float r = hash21(id + seed);
        if (r < 0.90) return 0.0;
        vec2 jitter = (vec2(hash21(id + 13.1), hash21(id + 29.7)) - 0.5) * 0.68;
        float d = length(gv - jitter);
        float twinkle = 0.65 + 0.35 * sin(u_time * (1.8 + r * 4.5) + r * 35.0);
        return smoothstep(0.08, 0.006, d) * twinkle;
      }

      void main() {
        vec2 aspect = vec2(u_res.x / max(1.0, u_res.y), 1.0);
        vec2 camUv = (v_uv - 0.5) / u_zoom + u_center;
        vec2 uv = (camUv - 0.5) * aspect;
        vec2 par = (u_mouse - 0.5) * 0.16;

        vec3 col = vec3(0.022, 0.028, 0.058);
        vec3 baseA = vec3(0.18, 0.10, 0.52);
        vec3 baseB = u_accent;

        for (int layer = 0; layer < 3; layer++) {
          float fl = float(layer);
          float depth = 0.45 + fl * 0.42;
          vec2 uvL = uv * (2.1 + fl * 0.85) + par * depth + vec2(u_time * 0.022 * (fl + 1.0), fl * 3.1);
          vec2 warp = vec2(fbm(uvL + 1.7), fbm(uvL - 2.3));
          float cloud = fbm(uvL + warp * 1.15);
          float mask = smoothstep(0.38, 0.85, cloud) * (0.34 - fl * 0.07);
          vec3 tint = mix(baseA, baseB, clamp(warp.x * 1.1, 0.0, 1.0));
          col += tint * mask;
        }

        float s1 = starLayer(uv + par * 0.22, 24.0, 1.0);
        float s2 = starLayer(uv + par * 0.48, 14.0, 11.0);
        float s3 = starLayer(uv + par * 0.82, 8.0, 27.0);
        col += vec3(0.82, 0.90, 1.0) * (s1 * 0.55 + s2 * 0.78 + s3 * 1.05);

        // Subtle focus aura around zoomed node
        float focusDist = length((v_uv - 0.5) * aspect);
        float aura = exp(-focusDist * 2.4) * (u_zoom - 1.0) * 0.35;
        col += u_accent * max(0.0, aura);

        // Gentle vignette for text readability
        float vig = smoothstep(1.25, 0.25, length(v_uv - 0.5));
        col *= mix(0.65, 1.0, vig);

        gl_FragColor = vec4(col, 1.0);
      }
    `;

    function compile(type, src) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    }

    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT_SRC));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG_SRC));
    gl.linkProgram(prog);
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const uRes = gl.getUniformLocation(prog, 'u_res');
    const uMouse = gl.getUniformLocation(prog, 'u_mouse');
    const uCenter = gl.getUniformLocation(prog, 'u_center');
    const uZoom = gl.getUniformLocation(prog, 'u_zoom');
    const uTime = gl.getUniformLocation(prog, 'u_time');
    const uAccent = gl.getUniformLocation(prog, 'u_accent');

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    }

    window.addEventListener('resize', resize);
    resize();

    let elapsed = 0;
    let lastTs = performance.now();

    function frame(ts) {
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;
      elapsed += dt;

      const lerp = 0.08;
      shaderCurrent.zoom += (shaderTarget.zoom - shaderCurrent.zoom) * lerp;
      shaderCurrent.cx += (shaderTarget.cx - shaderCurrent.cx) * lerp;
      shaderCurrent.cy += (shaderTarget.cy - shaderCurrent.cy) * lerp;
      for (let i = 0; i < 3; i++) {
        shaderCurrent.accent[i] += (shaderTarget.accent[i] - shaderCurrent.accent[i]) * lerp;
      }

      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform2f(uMouse, shaderCurrent.mx, shaderCurrent.my);
      gl.uniform2f(uCenter, shaderCurrent.cx, shaderCurrent.cy);
      gl.uniform1f(uZoom, shaderCurrent.zoom);
      gl.uniform1f(uTime, elapsed);
      gl.uniform3fv(uAccent, shaderCurrent.accent);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      requestAnimationFrame(frame);
    }

    requestAnimationFrame(frame);
  }

  function updateMobileScale() {
    if (!stageViewport) return;
    if (window.innerWidth <= 820) {
      const vw = stageViewport.clientWidth || window.innerWidth;
      const vh = stageViewport.clientHeight || window.innerHeight;
      const scale = Math.min(vw / 820, vh / 1120) * 0.96;
      document.documentElement.style.setProperty('--mobile-scale', scale.toFixed(4));
      if (hudBar) {
        document.documentElement.style.setProperty('--hud-half', `${(hudBar.offsetHeight / 2).toFixed(1)}px`);
      }
    } else {
      document.documentElement.style.removeProperty('--mobile-scale');
      document.documentElement.style.removeProperty('--hud-half');
    }
  }

  window.addEventListener('resize', updateMobileScale);

  renderConstellation();
  updateMobileScale();
})();
