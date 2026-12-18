import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';

export const MAX_ARTIFACT_NAME_LENGTH = 231;
export const MAX_ATTACHMENTS = 50;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
export const GH_PR_ARTIFACT_VERSION = 'v0.5.1';

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg']);
const VIDEO_EXTS = new Set(['.mp4', '.mov', '.webm']);
const ALLOWED_NAME_RE = /^[\p{L}\p{N}](?:[\p{L}\p{N}\p{M} ._-]*[\p{L}\p{N}\p{M}])?$/u;
const DIGITS_ONLY_RE = /^[0-9]+$/;
const COMMIT_OID_RE = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

/**
 * Validates a Pull Request artifact name against GitHub's API rules.
 * @param {string} name
 * @returns {{ ok: boolean, reason?: string }}
 */
export function validateArtifactName(name) {
  if (typeof name !== 'string' || name.trim().length === 0) {
    return { ok: false, reason: 'Artifact name must be a non-empty string.' };
  }
  if (name.length > MAX_ARTIFACT_NAME_LENGTH) {
    return { ok: false, reason: `Artifact name exceeds ${MAX_ARTIFACT_NAME_LENGTH} characters.` };
  }
  if (DIGITS_ONLY_RE.test(name)) {
    return { ok: false, reason: 'Artifact name must not consist exclusively of ASCII digits.' };
  }
  if (!ALLOWED_NAME_RE.test(name)) {
    return {
      ok: false,
      reason: 'Artifact name must start with a letter or number, end with a letter/number/mark, and use only letters, numbers, spaces, periods, hyphens, or underscores.',
    };
  }
  return { ok: true };
}

/**
 * Sanitizes an arbitrary label into a valid GitHub PR artifact name.
 * @param {string} raw
 * @returns {string}
 */
export function sanitizeArtifactName(raw) {
  let cleaned = String(raw)
    .replace(/[^\p{L}\p{N}\p{M} ._-]+/gu, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[^a-zA-Z0-9]+/, '')
    .replace(/[^a-zA-Z0-9\p{L}\p{N}\p{M}]+$/u, '')
    .slice(0, MAX_ARTIFACT_NAME_LENGTH);
  if (!cleaned || DIGITS_ONLY_RE.test(cleaned)) {
    cleaned = `artifact-${cleaned || 'report'}`;
  }
  return cleaned;
}

/**
 * Checks whether a commit OID is a full 40- or 64-char lowercase hex SHA.
 * @param {string | undefined | null} oid
 * @returns {boolean}
 */
export function isValidCommitOid(oid) {
  return typeof oid === 'string' && COMMIT_OID_RE.test(oid);
}

/**
 * Builds the canonical GitHub web URL for a pull request artifact.
 * @param {{ owner: string, repo: string, pullNumber: number, number: number, host?: string }} params
 * @returns {string}
 */
export function artifactWebUrl({ owner, repo, pullNumber, number, host = 'github.com' }) {
  return `https://${host}/${owner}/${repo}/pull/${pullNumber}/artifacts/${number}`;
}

/**
 * Filters and validates local attachment paths against GitHub's attachment limits.
 * @param {string[]} attachments
 * @returns {{ valid: string[], skipped: Array<{ path: string, reason: string }> }}
 */
export function validateAttachments(attachments) {
  const valid = [];
  const skipped = [];
  const seen = new Set();

  for (const rawPath of attachments ?? []) {
    const absPath = resolve(rawPath);
    if (seen.has(absPath)) continue;
    seen.add(absPath);

    let st;
    try {
      st = statSync(absPath);
    } catch {
      skipped.push({ path: rawPath, reason: 'file not found' });
      continue;
    }
    if (!st.isFile() || st.size === 0) {
      skipped.push({ path: rawPath, reason: 'not a non-empty file' });
      continue;
    }

    const ext = extname(absPath).toLowerCase();
    const isImage = IMAGE_EXTS.has(ext);
    const isVideo = VIDEO_EXTS.has(ext);
    if (!isImage && !isVideo) {
      skipped.push({ path: rawPath, reason: `unsupported extension ${ext || '(none)'}` });
      continue;
    }

    const limit = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
    if (st.size > limit) {
      skipped.push({ path: rawPath, reason: `exceeds ${(limit / (1024 * 1024)).toFixed(0)} MB limit` });
      continue;
    }

    if (valid.length >= MAX_ATTACHMENTS) {
      skipped.push({ path: rawPath, reason: `exceeds ${MAX_ATTACHMENTS}-attachment limit` });
      continue;
    }

    valid.push(absPath);
  }

  return { valid, skipped };
}

/**
 * Resolves repository, PR number, head SHA, and token from GitHub Actions environment or overrides.
 * @param {Partial<{ repo: string, pullNumber: number, commitOid: string, token: string }>} [overrides]
 */
export function resolveGithubContext(overrides = {}) {
  const repoSlug = overrides.repo || process.env.GITHUB_REPOSITORY || '';
  const [owner = '', repo = ''] = repoSlug.split('/');

  let eventPullNumber;
  let eventHeadSha;
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (eventPath) {
    try {
      const event = JSON.parse(readFileSync(eventPath, 'utf8'));
      if (event?.pull_request?.number) eventPullNumber = Number(event.pull_request.number);
      if (event?.pull_request?.head?.sha) eventHeadSha = String(event.pull_request.head.sha);
    } catch {
      // Ignore unreadable or absent event payload outside Actions.
    }
  }

  const envPr = process.env.PR_NUMBER ? Number(process.env.PR_NUMBER) : undefined;
  const pullNumber = Number(overrides.pullNumber || envPr || eventPullNumber || 0) || undefined;
  const rawCommit = overrides.commitOid ?? process.env.PR_HEAD_SHA ?? eventHeadSha ?? process.env.GITHUB_SHA;
  const commitOid = isValidCommitOid(rawCommit) ? rawCommit : undefined;
  const token = overrides.token || process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';

  return { owner, repo, repoSlug, pullNumber, commitOid, token };
}

/**
 * Publishes or updates a Pull Request Artifact directly via the GitHub REST API.
 * Requires `pull-requests: write`.
 *
 * @param {{
 *   owner: string,
 *   repo: string,
 *   pullNumber: number,
 *   name: string,
 *   type?: 'generic' | 'embedded_html',
 *   body: string,
 *   commitOid?: string,
 *   token: string,
 *   apiBase?: string,
 *   fetchImpl?: typeof fetch,
 * }} options
 */
export async function publishViaRest({
  owner,
  repo,
  pullNumber,
  name,
  type = 'generic',
  body,
  commitOid,
  token,
  apiBase = process.env.GITHUB_API_URL || 'https://api.github.com',
  fetchImpl = globalThis.fetch,
}) {
  const check = validateArtifactName(name);
  if (!check.ok) throw new Error(`Invalid artifact name "${name}": ${check.reason}`);
  if (!body || body.trim().length === 0) throw new Error(`Artifact "${name}" body must be non-empty UTF-8 text.`);
  if (!owner || !repo || !pullNumber) throw new Error('owner, repo, and pullNumber are required.');
  if (!token) throw new Error('A GitHub token with pull-requests: write permission is required.');

  const url = `${apiBase.replace(/\/$/, '')}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${pullNumber}/artifacts/${encodeURIComponent(name)}`;
  const payload = { type, body };
  if (commitOid && isValidCommitOid(commitOid)) {
    payload.commit_oid = commitOid;
  }

  const response = await fetchImpl(url, {
    method: 'PUT',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'openhoop-pr-artifacts',
    },
    body: JSON.stringify(payload),
  });

  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }

  if (!response.ok) {
    const detail = data?.message || text || response.statusText;
    throw new Error(`GitHub PR Artifacts API returned HTTP ${response.status} for "${name}": ${detail}`);
  }

  const number = typeof data?.number === 'number' ? data.number : undefined;
  return {
    status: response.status === 201 ? 'created' : 'updated',
    httpStatus: response.status,
    name: data?.name || name,
    number,
    type: data?.type || type,
    commitOid: data?.commit_oid || commitOid,
    url: number ? artifactWebUrl({ owner, repo, pullNumber, number }) : undefined,
  };
}

/**
 * Publishes a Markdown PR artifact with native image/video attachments via `gh pr-artifact`.
 * In GitHub Actions, requires `contents: write` and `pull-requests: write`.
 *
 * @param {{
 *   owner: string,
 *   repo: string,
 *   pullNumber: number,
 *   name: string,
 *   bodyFile: string,
 *   commitOid?: string,
 *   attachments?: string[],
 *   type?: 'generic' | 'embedded_html',
 *   token?: string,
 * }} options
 */
export function publishViaGhExtension({
  owner,
  repo,
  pullNumber,
  name,
  bodyFile,
  commitOid,
  attachments = [],
  type,
  token,
}) {
  const check = validateArtifactName(name);
  if (!check.ok) throw new Error(`Invalid artifact name "${name}": ${check.reason}`);

  const { valid, skipped } = validateAttachments(attachments);
  const args = [
    'pr-artifact',
    'publish',
    String(pullNumber),
    '--repo',
    `${owner}/${repo}`,
    '--name',
    name,
    '--body-file',
    bodyFile,
  ];
  if (type) args.push('--type', type);
  if (commitOid && isValidCommitOid(commitOid)) args.push('--commit', commitOid);
  for (const file of valid) {
    args.push('--attach', file);
  }

  const env = { ...process.env };
  if (token) env.GH_TOKEN = token;

  const stdout = execFileSync('gh', args, {
    encoding: 'utf8',
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const line = stdout.trim().split('\n').find(Boolean) || '';
  const [status = 'updated', numStr = '', returnedName = name] = line.split('\t');
  const number = Number(numStr) || undefined;

  return {
    status,
    name: returnedName || name,
    number,
    type: type || 'generic',
    commitOid,
    attachmentsUploaded: valid.length,
    attachmentsSkipped: skipped,
    url: number ? artifactWebUrl({ owner, repo, pullNumber, number }) : undefined,
  };
}

/**
 * High-level publisher used by all OpenHoop report scripts and CI workflows.
 * Automatically picks REST API (for embedded_html or attachment-free Markdown) or
 * `gh pr-artifact` (for Markdown with image/video attachments), with dry-run support
 * and graceful fallback if attachment upload fails.
 *
 * @param {{
 *   name: string,
 *   type: 'generic' | 'embedded_html',
 *   body: string,
 *   attachments?: string[],
 *   bodyDir?: string,
 *   owner?: string,
 *   repo?: string,
 *   pullNumber?: number,
 *   commitOid?: string,
 *   token?: string,
 *   dryRun?: boolean,
 *   outDir?: string,
 *   allowAttachmentFallback?: boolean,
 * }} options
 */
export async function publishArtifact(options) {
  const name = sanitizeArtifactName(options.name);
  const type = options.type === 'embedded_html' ? 'embedded_html' : 'generic';
  const ext = type === 'embedded_html' ? '.html' : '.md';
  const attachments = type === 'generic' ? (options.attachments ?? []) : [];

  if (options.outDir) {
    mkdirSync(options.outDir, { recursive: true });
    const outFile = join(options.outDir, `${name}${ext}`);
    writeFileSync(outFile, options.body, 'utf8');

    const copiedAttachments = [];
    if (attachments.length > 0) {
      const attachDir = join(options.outDir, `${name}-attachments`);
      mkdirSync(attachDir, { recursive: true });
      for (const file of attachments) {
        try {
          const dest = join(attachDir, basename(file));
          if (resolve(file) !== resolve(dest)) copyFileSync(file, dest);
          copiedAttachments.push(dest);
        } catch {
          // Skip missing files during local preview export.
        }
      }
    }

    writeFileSync(
      join(options.outDir, `${name}.meta.json`),
      JSON.stringify(
        {
          name,
          type,
          commitOid: options.commitOid ?? null,
          bytes: Buffer.byteLength(options.body, 'utf8'),
          attachments: copiedAttachments.map((p) => basename(p)),
        },
        null,
        2,
      ),
      'utf8',
    );

    if (options.dryRun) {
      return {
        status: 'dry-run',
        name,
        type,
        outFile,
        attachmentsCount: copiedAttachments.length,
      };
    }
  } else if (options.dryRun) {
    return {
      status: 'dry-run',
      name,
      type,
      bytes: Buffer.byteLength(options.body, 'utf8'),
      attachmentsCount: attachments.length,
    };
  }

  const ctx = resolveGithubContext({
    repo: options.owner && options.repo ? `${options.owner}/${options.repo}` : undefined,
    pullNumber: options.pullNumber,
    commitOid: options.commitOid,
    token: options.token,
  });

  if (!ctx.owner || !ctx.repo || !ctx.pullNumber) {
    throw new Error('Cannot publish PR artifact: missing repository or PR number (set --repo and --pr or run in a pull_request workflow).');
  }

  if (attachments.length > 0) {
    const bodyDir = options.bodyDir || options.outDir || process.cwd();
    mkdirSync(bodyDir, { recursive: true });
    const bodyFile = join(bodyDir, `${name}${ext}`);
    writeFileSync(bodyFile, options.body, 'utf8');

    try {
      return publishViaGhExtension({
        owner: ctx.owner,
        repo: ctx.repo,
        pullNumber: ctx.pullNumber,
        name,
        bodyFile,
        commitOid: ctx.commitOid,
        attachments,
        type,
        token: ctx.token,
      });
    } catch (error) {
      if (options.allowAttachmentFallback === false) throw error;
      const msg = error instanceof Error ? error.message : String(error);
      console.warn(`::warning::Attachment upload failed for "${name}" (${msg}). Falling back to text-only Markdown via REST API.`);
      const fallbackBody = `${options.body}\n\n> [!NOTE]\n> Inline screenshots could not be uploaded in this workflow context (${msg.split('\n')[0]}). Full screenshots remain in the Actions run artifacts.\n`;
      const result = await publishViaRest({
        owner: ctx.owner,
        repo: ctx.repo,
        pullNumber: ctx.pullNumber,
        name,
        type: 'generic',
        body: fallbackBody,
        commitOid: ctx.commitOid,
        token: ctx.token,
      });
      return { ...result, fallback: true };
    }
  }

  return publishViaRest({
    owner: ctx.owner,
    repo: ctx.repo,
    pullNumber: ctx.pullNumber,
    name,
    type,
    body: options.body,
    commitOid: ctx.commitOid,
    token: ctx.token,
  });
}

/**
 * Appends a concise link row to GITHUB_STEP_SUMMARY when running in Actions.
 * @param {Array<{ name: string, type: string, status: string, url?: string, detail?: string }>} results
 */
export function writeStepSummary(results) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath || results.length === 0) return;

  const lines = [
    '### Pull Request Artifacts',
    '',
    '| Artifact | Type | Status | Details |',
    '| --- | --- | --- | --- |',
  ];
  for (const r of results) {
    const label = r.url ? `[${r.name}](${r.url})` : `\`${r.name}\``;
    lines.push(`| ${label} | \`${r.type}\` | ${r.status} | ${r.detail ?? ''} |`);
  }
  lines.push('');

  try {
    writeFileSync(summaryPath, lines.join('\n'), { flag: 'a', encoding: 'utf8' });
  } catch {
    // Best-effort summary output.
  }
}
