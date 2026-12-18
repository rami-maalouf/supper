#!/usr/bin/env node
// Validates untrusted Agent Session result artifacts, fetches authoritative
// simulator timing & evidence from Expo (eas simulator:get + eas-simulator-evidence),
// deploys per-lane static evidence sites, and builds one honest PR report.
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

const MARKER = '<!-- supper-pr-qa-swarm -->';
const EAS_CLI_VERSION = process.env.EAS_CLI_VERSION || '28.5.0';
const EVIDENCE_VERSION = process.env.EVIDENCE_VERSION || '0.3.0';
const SKIP_REMOTE = process.env.SUMMARIZE_DRY_RUN === '1';

function clean(value) {
  if (!value || value.includes('${{')) return '';
  return value.trim();
}

function fmtDur(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}m ${String(rem).padStart(2, '0')}s` : `${rem}s`;
}

function statusEmoji(state) {
  if (state === 'PASS') return '✅';
  if (state === 'SKIPPED') return '⏭️';
  if (state === 'BLOCKED') return '🚧';
  return '❌';
}

function parseJsonFromOutput(raw) {
  const idx = raw.indexOf('{');
  if (idx === -1) return null;
  try {
    return JSON.parse(raw.slice(idx));
  } catch {
    return null;
  }
}

function readResultArtifact(path) {
  if (!path || !existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function fetchSessionMeta(sessionId) {
  if (SKIP_REMOTE || !sessionId) return { sessionSeconds: 0, sessionUrl: '' };
  const res = spawnSync(
    'bunx',
    [`eas-cli@${EAS_CLI_VERSION}`, 'simulator:get', '--id', sessionId, '--json', '--non-interactive'],
    { encoding: 'utf8', timeout: 60_000 },
  );
  const data = parseJsonFromOutput(res.stdout || '');
  if (!data) return { sessionSeconds: 0, sessionUrl: '' };
  const startMs = Date.parse(data.startedAt || data.createdAt || '');
  const endMs = Date.parse(data.finishedAt || data.stoppedAt || data.updatedAt || '');
  const sessionSeconds =
    Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs
      ? Math.round((endMs - startMs) / 1000)
      : Number(data.durationSeconds || 0) || 0;
  return {
    sessionSeconds,
    sessionUrl: typeof data.deviceRunSessionUrl === 'string' ? data.deviceRunSessionUrl : '',
  };
}

function buildEvidenceSite({
  laneId,
  laneLabel,
  sessionId,
  verdictLine,
  reportMd,
  buildId,
  previewReachable,
  prNumber,
  owner,
}) {
  const dir = join('agent-output', 'evidence', laneId);
  mkdirSync(dir, { recursive: true });
  const verdictFile = join(dir, 'verdict.md');
  writeFileSync(verdictFile, `${verdictLine}\n\n${reportMd || ''}\n`, 'utf8');

  if (SKIP_REMOTE || !sessionId) {
    return { siteUrl: '', thumbs: '' };
  }

  const alias = /^\d+$/.test(prNumber)
    ? `supper-pr-${prNumber}-${laneId}`
    : `supper-${laneId}-evidence`;

  const args = [
    '--package',
    `eas-simulator-evidence@${EVIDENCE_VERSION}`,
    'eas-simulator-evidence',
    'run',
    dir,
    '--session',
    sessionId,
    '--screenshots',
    '--eas-cli-version',
    EAS_CLI_VERSION,
    '--subject',
    `Supper QA · ${laneLabel}`,
    '--verdict',
    verdictLine,
    '--verdict-file',
    verdictFile,
    '--lane',
    laneLabel,
    '--deploy-alias',
    alias,
    '--json',
  ];
  if (owner) args.push('--owner', owner);
  if (previewReachable && buildId) args.push('--build-id', buildId);

  const env = { ...process.env, EAS_CLI_VERSION };
  delete env.GITHUB_TOKEN;
  delete env.GH_TOKEN;

  const runRes = spawnSync('bunx', args, { encoding: 'utf8', env, timeout: 240_000 });
  let siteUrl = '';
  for (const line of `${runRes.stdout || ''}\n${runRes.stderr || ''}`.trim().split('\n').reverse()) {
    try {
      const parsed = JSON.parse(line);
      if (parsed.url) {
        siteUrl = String(parsed.url);
        break;
      }
    } catch {
      // ignore non-JSON lines
    }
  }
  if (!siteUrl) {
    console.error(`[evidence:${laneId}] deploy returned no URL (status=${runRes.status})`);
    if (runRes.stdout) console.error(runRes.stdout.slice(-1500));
    if (runRes.stderr) console.error(runRes.stderr.slice(-1500));
  }

  let thumbs = '';
  if (siteUrl) {
    const thumbRes = spawnSync(
      'bunx',
      [
        '--package',
        `eas-simulator-evidence@${EVIDENCE_VERSION}`,
        'eas-simulator-evidence',
        'thumbs',
        dir,
        siteUrl,
        '--max',
        '2',
      ],
      { encoding: 'utf8', env, timeout: 30_000 },
    );
    thumbs = (thumbRes.stdout || '').replace(/\r?\n/g, '').trim();
  }
  return { siteUrl, thumbs };
}

const mode = clean(process.env.SWARM_MODE) || 'targeted';
const commitSha = clean(process.env.COMMIT_SHA) || 'unknown';
const commitShort = clean(process.env.COMMIT_SHORT) || commitSha.slice(0, 7);
const workflowUrl = clean(process.env.WORKFLOW_URL);
const accountName = clean(process.env.ACCOUNT_NAME);
const appSlug = clean(process.env.APP_SLUG);
const iosBuildId = clean(process.env.IOS_BUILD_ID);
const androidBuildId = clean(process.env.ANDROID_BUILD_ID);
const previewReachable = clean(process.env.PREVIEW_REACHABLE) === 'true';
const runStartedAt = Number(clean(process.env.RUN_STARTED_AT)) || 0;
const prNumber = clean(process.env.PR_NUMBER);

const laneDefs = [
  {
    key: 'L1',
    id: 'ios-diff',
    label: 'iOS · iPhone 17 · Diff-aware PR check',
    buildId: iosBuildId,
    defaultSimulated: 'Seeded orders via Supper HTTP API',
  },
  {
    key: 'L2',
    id: 'android-diff',
    label: 'Android · Pixel 9 · PR parity & courier',
    buildId: androidBuildId,
    defaultSimulated: 'Scripted group order, Courier 1 release & Host Meet outside reply',
  },
  {
    key: 'L3',
    id: 'ios-kitchen-ipad',
    label: 'iOS · iPad (A16) · Kitchen queue & refund',
    buildId: iosBuildId,
    defaultSimulated: 'Scripted split group order & Mina missing-item claim',
  },
  {
    key: 'L4',
    id: 'ios-customer-refund',
    label: 'iOS · iPhone 17 · Split-bill refund isolation',
    buildId: iosBuildId,
    defaultSimulated: 'Scripted Sam, Theo, Kitchen & Courier HTTP counterparts',
  },
];

mkdirSync('agent-output', { recursive: true });

const lanes = laneDefs.map((def) => {
  const jobStatus = clean(process.env[`${def.key}_STATUS`]);
  const agentRunId = clean(process.env[`${def.key}_AGENT_RUN_ID`]);
  const artifactPath = clean(process.env[`${def.key}_RESULT_PATH`]);

  if (jobStatus === 'skipped' || (!jobStatus && !agentRunId)) {
    return {
      ...def,
      state: 'SKIPPED',
      summary:
        mode === 'targeted'
          ? 'Skipped in targeted PR mode (add `qa-swarm` label for all 4 lanes)'
          : 'Skipped',
      sessionId: '',
      sessionSeconds: 0,
      sessionUrl: '',
      siteUrl: '',
      thumbs: '',
      failingStep: '',
      expected: '',
      actual: '',
      simulated: def.defaultSimulated,
    };
  }

  const parsed = readResultArtifact(artifactPath);
  if (!parsed) {
    return {
      ...def,
      state: 'FAIL',
      summary: `FAIL: Agent session ended (${jobStatus || 'unknown'}) without a valid result artifact.`,
      sessionId: '',
      sessionSeconds: 0,
      sessionUrl: '',
      siteUrl: '',
      thumbs: '',
      failingStep: 'Agent artifact upload',
      expected: 'Valid result.json uploaded via sandbox_artifact_create',
      actual: `Job status '${jobStatus || 'unknown'}'; no readable result artifact found.`,
      simulated: def.defaultSimulated,
    };
  }

  const rawVerdict = String(parsed.verdict || '').toUpperCase().trim();
  const sessionId = typeof parsed.session_id === 'string' ? parsed.session_id.trim() : '';
  const summaryText = String(parsed.summary || '').replace(/[\r\n]+/g, ' ').trim();
  let state = rawVerdict === 'PASS' || rawVerdict === 'BLOCKED' ? rawVerdict : 'FAIL';
  let verdictLine = `${state}: ${summaryText || 'No summary provided.'}`;

  // Fail closed: a PASS without a recorded simulator session ID has no verifiable proof.
  let failingStep = String(parsed.failing_step || '').trim();
  let expected = String(parsed.expected || '').trim();
  let actual = String(parsed.actual || '').trim();
  if (state === 'PASS' && !sessionId) {
    state = 'FAIL';
    verdictLine = 'FAIL: Agent reported PASS without a verifiable simulator session ID.';
    failingStep = 'Evidence verification';
    expected = 'Non-empty simulator session_id recorded in result.json';
    actual = 'session_id was missing';
  }

  const simulated =
    Array.isArray(parsed.simulated_actions) && parsed.simulated_actions.length
      ? parsed.simulated_actions.map((s) => String(s)).join('; ')
      : def.defaultSimulated;

  const meta = fetchSessionMeta(sessionId);
  const evidence = buildEvidenceSite({
    laneId: def.id,
    laneLabel: def.label,
    sessionId,
    verdictLine,
    reportMd: typeof parsed.report_md === 'string' ? parsed.report_md : '',
    buildId: def.buildId,
    previewReachable,
    prNumber,
    owner: accountName,
  });

  return {
    ...def,
    state,
    summary: verdictLine,
    sessionId,
    sessionSeconds: meta.sessionSeconds,
    sessionUrl: meta.sessionUrl,
    siteUrl: evidence.siteUrl,
    thumbs: evidence.thumbs,
    failingStep,
    expected,
    actual,
    simulated,
  };
});

const executed = lanes.filter((lane) => lane.state !== 'SKIPPED');
const passed = executed.filter((lane) => lane.state === 'PASS');
const failed = executed.filter((lane) => lane.state !== 'PASS');
const allPassed = executed.length > 0 && failed.length === 0;

const totalSessionSec = executed.reduce((sum, lane) => sum + lane.sessionSeconds, 0);
const totalSessionMin = (totalSessionSec / 60).toFixed(1);
const nowSec = Math.floor(Date.now() / 1000);
const wallClockSec = runStartedAt > 0 ? Math.max(0, nowSec - runStartedAt) : 0;

const headline = allPassed
  ? `✅ PASS — ${passed.length} of ${executed.length} executed lane(s) passed`
  : `❌ FAIL — ${failed.length} of ${executed.length} executed lane(s) failed or blocked`;

const modeLabel =
  mode === 'full'
    ? 'Full 4-lane parallel Agent Sessions swarm (`qa-swarm` label or manual full run)'
    : 'Targeted PR check (default on trusted PRs — add label `qa-swarm` for all 4 lanes)';

const rows = lanes.map((lane) => {
  const links = [];
  if (lane.siteUrl) links.push(`[Evidence](${lane.siteUrl})`);
  if (lane.sessionUrl) links.push(`[Recording](${lane.sessionUrl})`);
  if (!links.length && workflowUrl) links.push(`[Logs](${workflowUrl})`);
  const timing =
    lane.state === 'SKIPPED'
      ? '—'
      : lane.sessionSeconds > 0
        ? `${(lane.sessionSeconds / 60).toFixed(1)}m sim`
        : 'n/a';
  const note = lane.summary.replace(/\|/g, '\\|').slice(0, 180);
  return `| ${statusEmoji(lane.state)} **${lane.state}** | ${lane.label} | ${timing} | ${links.join(' · ') || '—'} | ${note} |`;
});

const failureBlocks = failed.map((lane) => {
  const lines = [`- **${lane.label}:** ${lane.summary}`];
  if (lane.failingStep) lines.push(`  - **Failing step:** ${lane.failingStep}`);
  if (lane.expected) lines.push(`  - **Expected:** ${lane.expected}`);
  if (lane.actual) lines.push(`  - **Actual:** ${lane.actual}`);
  const link = lane.siteUrl || lane.sessionUrl || workflowUrl;
  if (link) lines.push(`  - **Preserved evidence:** ${link}`);
  return lines.join('\n');
});

const thumbsRow = executed
  .map((lane) => lane.thumbs)
  .filter(Boolean)
  .join(' ');

const previewLines = [];
if (previewReachable && accountName && appSlug) {
  if (iosBuildId) {
    previewLines.push(
      `- [Try this exact iOS build in your browser](https://expo.dev/accounts/${accountName}/projects/${appSlug}/simulator-sessions/create?buildId=${iosBuildId}&name=PR%20${prNumber || commitShort}%20iOS)`,
    );
  }
  if (androidBuildId) {
    previewLines.push(
      `- [Try this exact Android build in your browser](https://expo.dev/accounts/${accountName}/projects/${appSlug}/simulator-sessions/create?buildId=${androidBuildId}&name=PR%20${prNumber || commitShort}%20Android)`,
    );
  }
}

const previewSection = previewLines.length
  ? `### Try this build\n\nEach click starts a new Expo Simulators session against the configured test backend (stop the session when finished):\n\n${previewLines.join('\n')}`
  : `### Try this build\n\n_Omitted fresh browser preview links: no post-CI reachable test backend passed \`/health\` verification._`;

const body = [
  MARKER,
  `## Supper PR Verification (\`${commitShort}\`)`,
  '',
  `**${headline}**`,
  '',
  `- **Mode:** ${modeLabel}`,
  `- **Commit:** \`${commitSha}\``,
  `- **Measured timing:** ${wallClockSec > 0 ? `${fmtDur(wallClockSec)} total workflow elapsed · ` : ''}${totalSessionMin} aggregate simulator session-minutes across ${executed.length} lane(s)`,
  workflowUrl ? `- **Workflow run & preserved artifacts:** [Open on Expo](${workflowUrl})` : null,
  '',
  '| Status | Lane | Simulator time | Evidence | Summary |',
  '| --- | --- | --- | --- | --- |',
  ...rows,
  '',
  failureBlocks.length ? `### Failure & blocked details\n\n${failureBlocks.join('\n')}\n` : null,
  thumbsRow ? `${thumbsRow}\n` : null,
  previewSection,
  '',
  '<details>',
  '<summary>Backend fixtures & scripted counterparts</summary>',
  '',
  'Each executed Agent Session seeded deterministic fixtures and scripted HTTP API counterparts rather than six shared live simulators:',
  ...executed.map((lane) => `- **${lane.label}:** ${lane.simulated}`),
  '',
  '</details>',
  '',
  '_Automated check via Expo Workflows, Agent Sessions & Expo Simulators. A failing workflow marks the check red; configure GitHub branch protection to require this check before merging._',
]
  .filter((line) => line !== null)
  .join('\n');

writeFileSync('agent-output/swarm-report.md', `${body}\n`, 'utf8');
console.log(body);

function emitOutput(name, value) {
  const res = spawnSync('set-output', [name, value], { stdio: 'inherit' });
  if (res.error) {
    if (process.env.GITHUB_OUTPUT && existsSync(process.env.GITHUB_OUTPUT)) {
      appendFileSync(process.env.GITHUB_OUTPUT, `${name}<<EOF\n${value}\nEOF\n`);
    } else {
      console.log(`output ${name}=${value.slice(0, 120)}`);
    }
  }
}

emitOutput('all_passed', allPassed ? 'true' : 'false');
emitOutput('headline', headline);
emitOutput('comment_md', body);

// When dispatched manually with PR_NUMBER + GITHUB_TOKEN, upsert one PR comment.
const eventName = clean(process.env.GITHUB_EVENT_NAME);
const token = clean(process.env.GITHUB_TOKEN);
const repo =
  clean(process.env.GITHUB_REPOSITORY) ||
  (() => {
    try {
      const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
      const url = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url || '';
      return url.match(/github\.com[/:]([^/\s]+\/[^/\s#]+?)(?:\.git)?$/)?.[1] || '';
    } catch {
      return '';
    }
  })();

if (!SKIP_REMOTE && eventName !== 'pull_request' && /^\d+$/.test(prNumber) && token && repo) {
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'User-Agent': 'supper-pr-qa-swarm',
  };
  const listRes = await fetch(
    `https://api.github.com/repos/${repo}/issues/${prNumber}/comments?per_page=50`,
    { headers },
  );
  let existingId = null;
  if (listRes.ok) {
    const comments = await listRes.json();
    const match = comments.find((c) => typeof c.body === 'string' && c.body.includes(MARKER));
    if (match) existingId = match.id;
  }
  const url = existingId
    ? `https://api.github.com/repos/${repo}/issues/comments/${existingId}`
    : `https://api.github.com/repos/${repo}/issues/${prNumber}/comments`;
  const method = existingId ? 'PATCH' : 'POST';
  const postRes = await fetch(url, { method, headers, body: JSON.stringify({ body }) });
  if (!postRes.ok) {
    console.error(`Failed to upsert PR #${prNumber} comment (${postRes.status}).`);
    process.exit(1);
  }
  console.log(`${existingId ? 'Updated' : 'Created'} report comment on ${repo}#${prNumber}.`);
}
