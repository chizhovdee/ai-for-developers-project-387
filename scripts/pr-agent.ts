import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PR_REQUEST_LIMIT = 3;
export const ADMISSION_STEP = 'Admit PR request';

type Step = { name: string; conclusion: string | null };
export type Job = { name: string; conclusion: string | null; steps?: Step[] };
type Run = {
  id: number;
  workflow_id: number;
  run_attempt: number;
  display_title: string;
};
type Page = { workflow_runs?: Run[]; jobs?: Job[]; total_count: number };
type ReadApi = (endpoint: string) => unknown;

function api(endpoint: string): unknown {
  return JSON.parse(
    execFileSync('gh', ['api', endpoint], {
      encoding: 'utf8',
      timeout: 30_000,
      maxBuffer: 10 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  );
}

function positiveInteger(value: unknown): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) throw new Error('Expected a positive integer');
  return number;
}

function* pages(readApi: ReadApi, endpoint: string, field: 'workflow_runs' | 'jobs') {
  for (let page = 1; ; page++) {
    const data = readApi(
      `${endpoint}${endpoint.includes('?') ? '&' : '?'}per_page=100&page=${page}`,
    ) as Page;
    const items = data[field];
    if (!Array.isArray(items) || !Number.isSafeInteger(data.total_count) || data.total_count < 0) {
      throw new Error('Incomplete Actions history');
    }
    if (items.length < Math.min(100, data.total_count - (page - 1) * 100)) {
      throw new Error('Truncated Actions history');
    }
    yield items;
    if (page * 100 >= data.total_count) return;
  }
}

export function checkBudget(
  repository: string,
  number: number,
  runId: number,
  attempt: number,
  readApi: ReadApi = api,
) {
  const current = readApi(`repos/${repository}/actions/runs/${runId}`) as Run;
  const title = `OpenCode PR #${number}`;
  if (current.id !== runId || current.display_title !== title || current.run_attempt !== attempt) {
    throw new Error('Current run does not match the PR request');
  }
  positiveInteger(current.workflow_id);
  // Every Re-run of this already admitted request consumes an attempt, including
  // an earlier cancellation or infrastructure failure before the admission step.
  let used = attempt - 1;
  for (const batch of pages(
    readApi,
    `repos/${repository}/actions/workflows/${current.workflow_id}/runs`,
    'workflow_runs',
  )) {
    for (const run of batch as Run[]) {
      if (run.id === runId || run.display_title !== title) continue;
      let admitted = false;
      for (const jobs of pages(
        readApi,
        `repos/${repository}/actions/runs/${run.id}/jobs?filter=all`,
        'jobs',
      )) {
        if (
          (jobs as Job[]).some((job) =>
            job.steps?.some(
              (step) => step.name === ADMISSION_STEP && step.conclusion === 'success',
            ),
          )
        ) {
          admitted = true;
          break;
        }
      }
      if (admitted) used += positiveInteger(run.run_attempt);
    }
  }
  return {
    allowed: used < PR_REQUEST_LIMIT,
    used,
    limit: PR_REQUEST_LIMIT,
    reason: used < PR_REQUEST_LIMIT ? '' : 'limit_exhausted',
  };
}

export function failureReason(reason: string | undefined, jobs: Job[]) {
  if (reason === 'limit_exhausted' || reason === 'timeout' || reason === 'agent_failed') {
    return reason;
  }
  const worker = jobs.find((job) => job.name === 'opencode');
  if (worker?.conclusion === 'timed_out') return 'timeout';
  if (worker?.conclusion === 'cancelled') return 'cancelled';
  const agent = worker?.steps?.find((step) => step.name === 'Run OpenCode');
  if (agent?.conclusion === 'failure') return 'agent_failed';
  return 'infra';
}

function eventContext() {
  const event = JSON.parse(readFileSync(required('GITHUB_EVENT_PATH'), 'utf8'));
  const isPr =
    process.env['GITHUB_EVENT_NAME'] === 'pull_request_review_comment' ||
    Boolean(event.issue?.pull_request);
  const number = positiveInteger(event.issue?.number ?? event.pull_request?.number);
  return { event, isPr, number };
}

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

function writeOutputs(values: Record<string, string | number | boolean>) {
  const output = required('GITHUB_OUTPUT');
  appendFileSync(
    output,
    Object.entries(values)
      .map(([key, value]) => `${key}=${value}\n`)
      .join(''),
  );
}

function reportFailure() {
  const { event, isPr, number } = eventContext();
  // Validate independently of job outputs, which can disappear on cancellation.
  if (
    event.comment?.user?.login !== 'chizhovdee' ||
    event.comment?.user?.type === 'Bot' ||
    !/(^|\s)\/(oc|opencode)(\s|$)/u.test(event.comment?.body ?? '')
  )
    return;
  const repository = required('GITHUB_REPOSITORY');
  let sha = required('GITHUB_SHA');
  if (isPr) {
    const pr = api(`repos/${repository}/pulls/${number}`) as {
      head: { sha: string; repo: { full_name: string } | null };
    };
    if (pr.head.repo?.full_name !== repository) return;
    sha = pr.head.sha;
  }
  const runId = positiveInteger(required('GITHUB_RUN_ID'));
  const attempt = positiveInteger(required('GITHUB_RUN_ATTEMPT'));
  const jobs = [
    ...pages(api, `repos/${repository}/actions/runs/${runId}/attempts/${attempt}/jobs`, 'jobs'),
  ].flat() as Job[];
  const reason = failureReason(process.env['AGENT_REASON'], jobs);
  const log = `${required('GITHUB_SERVER_URL')}/${repository}/actions/runs/${runId}/attempts/${attempt}`;
  const body = [
    '## OpenCode: нужен человек',
    '',
    `Причина: \`${reason}\`.`,
    `Последний SHA: \`${sha}\`.`,
    `[Логи запуска](${log}).`,
    '',
    reason === 'limit_exhausted'
      ? `Лимит ${PR_REQUEST_LIMIT} команд на PR исчерпан. Модель не вызывалась.`
      : 'Проверьте логи перед следующим действием; автоматического повторения нет.',
  ].join('\n');
  const endpoint =
    process.env['GITHUB_EVENT_NAME'] === 'pull_request_review_comment'
      ? `repos/${repository}/pulls/${number}/comments/${positiveInteger(event.comment.in_reply_to_id ?? event.comment.id)}/replies`
      : `repos/${repository}/issues/${number}/comments`;
  execFileSync('gh', ['api', '--method', 'POST', endpoint, '-f', `body=${body}`], {
    stdio: ['ignore', 'ignore', 'pipe'],
    timeout: 30_000,
  });
  appendFileSync(required('GITHUB_STEP_SUMMARY'), `${body}\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    if (process.argv[2] === 'budget') {
      const { isPr, number } = eventContext();
      const result = isPr
        ? checkBudget(
            required('GITHUB_REPOSITORY'),
            number,
            positiveInteger(required('GITHUB_RUN_ID')),
            positiveInteger(required('GITHUB_RUN_ATTEMPT')),
          )
        : { allowed: true, used: 0, limit: PR_REQUEST_LIMIT, reason: '' };
      writeOutputs(result);
      console.log(JSON.stringify(result));
      if (!result.allowed) process.exitCode = 1;
    } else if (process.argv[2] === 'report') {
      reportFailure();
    } else {
      throw new Error('Expected budget or report');
    }
  } catch {
    // Neither API error bodies nor child-process errors are dumped with tokens
    // or comment contents. Failure to read history is fail-closed.
    console.error('OpenCode infrastructure error; request was not processed.');
    process.exitCode = 1;
  }
}
