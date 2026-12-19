import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ADMISSION_STEP, checkBudget, failureReason } from '../scripts/pr-agent';
import type { Job } from '../scripts/pr-agent';

const repository = 'example/calendar';
const runId = 99;
const title = 'OpenCode PR #14';
const current = { id: runId, workflow_id: 7, run_attempt: 1, display_title: title };
const admitted: Job = {
  name: 'opencode',
  conclusion: 'success',
  steps: [{ name: ADMISSION_STEP, conclusion: 'success' }],
};

function history(attempts = 0, job = admitted, attempt = 1, previousTitle = title) {
  return {
    [`repos/${repository}/actions/runs/${runId}`]: { ...current, run_attempt: attempt },
    [`repos/${repository}/actions/workflows/7/runs?per_page=100&page=1`]: {
      total_count: attempts ? 2 : 1,
      workflow_runs: [
        current,
        ...(attempts ? [{ id: 1, run_attempt: attempts, display_title: previousTitle }] : []),
      ],
    },
    [`repos/${repository}/actions/runs/1/jobs?filter=all&per_page=100&page=1`]: {
      total_count: 1,
      jobs: [job],
    },
  };
}

function reader(data: Record<string, unknown>) {
  return (endpoint: string) => {
    if (!(endpoint in data)) throw new Error(`Unexpected API request: ${endpoint}`);
    return data[endpoint];
  };
}

describe('PR request budget', () => {
  it('admits the first request and the third request, but rejects the fourth', () => {
    expect(checkBudget(repository, 14, runId, 1, reader(history())).allowed).toBe(true);
    expect(checkBudget(repository, 14, runId, 1, reader(history(2)))).toEqual({
      allowed: true,
      used: 2,
      limit: 3,
      reason: '',
    });
    expect(checkBudget(repository, 14, runId, 1, reader(history(3)))).toEqual({
      allowed: false,
      used: 3,
      limit: 3,
      reason: 'limit_exhausted',
    });
  });

  it('counts admitted cancellations, failures and Re-run attempts', () => {
    for (const conclusion of ['cancelled', 'failure', 'timed_out']) {
      expect(
        checkBudget(repository, 14, runId, 1, reader(history(3, { ...admitted, conclusion })))
          .allowed,
      ).toBe(false);
    }
    expect(checkBudget(repository, 14, runId, 4, reader(history(0, admitted, 4))).allowed).toBe(
      false,
    );
  });

  it('ignores another PR, issue requests and commands rejected before admission', () => {
    for (const otherTitle of ['OpenCode PR #140', 'OpenCode issue #14', 'Other workflow']) {
      expect(
        checkBudget(repository, 14, runId, 1, reader(history(9, admitted, 1, otherTitle))).used,
      ).toBe(0);
    }
    const skipped = { ...admitted, steps: [{ name: ADMISSION_STEP, conclusion: 'skipped' }] };
    expect(checkBudget(repository, 14, runId, 1, reader(history(9, skipped))).used).toBe(0);
  });

  it('uses the admission marker from older attempts, not editable comments or job success', () => {
    const data: Record<string, unknown> = history(3);
    data[`repos/${repository}/actions/runs/1/jobs?filter=all&per_page=100&page=1`] = {
      total_count: 2,
      jobs: [
        { name: 'report', conclusion: 'success', steps: [] },
        { ...admitted, conclusion: 'failure' },
      ],
    };
    expect(checkBudget(repository, 14, runId, 1, reader(data)).allowed).toBe(false);
  });

  it('paginates history, including requests older than the first 100 runs', () => {
    const data: Record<string, unknown> = history(3);
    data[`repos/${repository}/actions/workflows/7/runs?per_page=100&page=1`] = {
      total_count: 101,
      workflow_runs: Array.from({ length: 100 }, (_, id) => ({
        id: id + 100,
        run_attempt: 1,
        display_title: 'OpenCode issue #14',
      })),
    };
    data[`repos/${repository}/actions/workflows/7/runs?per_page=100&page=2`] = {
      total_count: 101,
      workflow_runs: [{ id: 1, run_attempt: 3, display_title: title }],
    };
    expect(checkBudget(repository, 14, runId, 1, reader(data)).allowed).toBe(false);
  });

  it('fails closed on unavailable, truncated or mismatched history', () => {
    expect(() =>
      checkBudget(repository, 14, runId, 1, () => {
        throw new Error('403');
      }),
    ).toThrow('403');
    const data: Record<string, unknown> = history();
    data[`repos/${repository}/actions/workflows/7/runs?per_page=100&page=1`] = {
      total_count: 101,
      workflow_runs: [],
    };
    expect(() => checkBudget(repository, 14, runId, 1, reader(data))).toThrow('Truncated');
    expect(() => checkBudget(repository, 14, runId, 2, reader(history()))).toThrow(
      'does not match',
    );
  });

  it('CLI rejects an exhausted budget before the simulated model command can execute', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'pr-budget-'));
    try {
      const gh = path.join(directory, 'gh');
      const fixtures = history(3);
      await writeFile(
        gh,
        `#!${process.execPath}
const fixtures = ${JSON.stringify(fixtures)};
const data = fixtures[process.argv[3]];
if (!data) process.exit(2);
console.log(JSON.stringify(data));
`,
      );
      await chmod(gh, 0o700);
      const event = path.join(directory, 'event.json');
      const output = path.join(directory, 'output');
      const marker = path.join(directory, 'model-called');
      await writeFile(event, JSON.stringify({ issue: { number: 14, pull_request: {} } }));
      await writeFile(output, '');
      const result = spawnSync('bash', ['-c', '"$NODE" "$GATE" budget && touch "$MODEL_MARKER"'], {
        encoding: 'utf8',
        timeout: 10_000,
        env: {
          ...process.env,
          PATH: `${directory}:${process.env['PATH']}`,
          NODE: process.execPath,
          GATE: path.resolve('scripts/pr-agent.ts'),
          MODEL_MARKER: marker,
          GITHUB_EVENT_PATH: event,
          GITHUB_EVENT_NAME: 'issue_comment',
          GITHUB_REPOSITORY: repository,
          GITHUB_RUN_ID: String(runId),
          GITHUB_RUN_ATTEMPT: '1',
          GITHUB_OUTPUT: output,
        },
      });
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(1);
      expect(await readFile(output, 'utf8')).toContain('reason=limit_exhausted');
      await expect(readFile(marker)).rejects.toThrow('ENOENT');

      // The workflow itself must gate installation and model access, not only
      // rely on a prompt asking the agent to stop.
      const workflow = await readFile('.github/workflows/opencode.yml', 'utf8');
      expect(workflow.indexOf('name: Enforce PR request budget')).toBeLessThan(
        workflow.indexOf('name: Install OpenCode'),
      );
      expect(workflow).toMatch(
        /name: Run OpenCode\n\s+id: agent\n\s+if: steps\.budget\.outputs\.allowed == 'true'/u,
      );

      // Positive control: this harness really can reach the model command when
      // there is budget, rather than passing because every request is broken.
      await writeFile(
        gh,
        `#!${process.execPath}
const fixtures = ${JSON.stringify(history(2))};
console.log(JSON.stringify(fixtures[process.argv[3]]));
`,
      );
      const allowed = spawnSync('bash', ['-c', '"$NODE" "$GATE" budget && touch "$MODEL_MARKER"'], {
        encoding: 'utf8',
        timeout: 10_000,
        env: {
          ...process.env,
          PATH: `${directory}:${process.env['PATH']}`,
          NODE: process.execPath,
          GATE: path.resolve('scripts/pr-agent.ts'),
          MODEL_MARKER: marker,
          GITHUB_EVENT_PATH: event,
          GITHUB_EVENT_NAME: 'issue_comment',
          GITHUB_REPOSITORY: repository,
          GITHUB_RUN_ID: String(runId),
          GITHUB_RUN_ATTEMPT: '1',
          GITHUB_OUTPUT: output,
        },
      });
      expect(allowed.status).toBe(0);
      expect(await readFile(marker, 'utf8')).toBe('');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe('stop reports', () => {
  it('publishes the reason, latest SHA and logs without a model, in the original line thread', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'pr-report-'));
    try {
      const gh = path.join(directory, 'gh');
      const posted = path.join(directory, 'posted.json');
      await writeFile(
        gh,
        `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
if (args.includes('POST')) {
  fs.writeFileSync(process.env.POSTED, JSON.stringify(args));
} else if (args[1].endsWith('/pulls/14')) {
  console.log(JSON.stringify({head: {sha: 'latest-head', repo: {full_name: '${repository}'}}}));
} else if (args[1].includes('/attempts/1/jobs')) {
  console.log(JSON.stringify({total_count: 1, jobs: [{name: 'opencode', conclusion: 'failure'}]}));
} else {
  process.exit(2);
}
`,
      );
      await chmod(gh, 0o700);
      const event = path.join(directory, 'event.json');
      const summary = path.join(directory, 'summary.md');
      await writeFile(
        event,
        JSON.stringify({
          pull_request: { number: 14 },
          comment: {
            id: 11,
            in_reply_to_id: 10,
            body: '/oc исправь',
            user: { login: 'chizhovdee', type: 'User' },
          },
        }),
      );
      const result = spawnSync(process.execPath, ['scripts/pr-agent.ts', 'report'], {
        encoding: 'utf8',
        timeout: 10_000,
        env: {
          ...process.env,
          PATH: `${directory}:${process.env['PATH']}`,
          POSTED: posted,
          GITHUB_EVENT_PATH: event,
          GITHUB_EVENT_NAME: 'pull_request_review_comment',
          GITHUB_REPOSITORY: repository,
          GITHUB_RUN_ID: String(runId),
          GITHUB_RUN_ATTEMPT: '1',
          GITHUB_SHA: 'workflow-sha-not-pr-head',
          GITHUB_SERVER_URL: 'https://github.com',
          GITHUB_STEP_SUMMARY: summary,
          AGENT_REASON: 'limit_exhausted',
        },
      });
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(0);
      const args = JSON.parse(await readFile(posted, 'utf8')) as string[];
      expect(args).toContain(`repos/${repository}/pulls/14/comments/10/replies`);
      const body = await readFile(summary, 'utf8');
      expect(body).toContain('limit_exhausted');
      expect(body).toContain('latest-head');
      expect(body).not.toContain('workflow-sha-not-pr-head');
      expect(body).toContain(`/actions/runs/${runId}/attempts/1`);
      expect(body).toContain('Модель не вызывалась');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('distinguishes limits, agent errors, job timeouts and infrastructure failures', () => {
    expect(failureReason('limit_exhausted', [])).toBe('limit_exhausted');
    expect(failureReason('timeout', [])).toBe('timeout');
    expect(failureReason(undefined, [{ name: 'opencode', conclusion: 'timed_out' }])).toBe(
      'timeout',
    );
    expect(failureReason(undefined, [{ name: 'opencode', conclusion: 'cancelled' }])).toBe(
      'cancelled',
    );
    expect(
      failureReason(undefined, [
        {
          name: 'opencode',
          conclusion: 'failure',
          steps: [{ name: 'Run OpenCode', conclusion: 'failure' }],
        },
      ]),
    ).toBe('agent_failed');
    expect(failureReason(undefined, [{ name: 'opencode', conclusion: 'failure' }])).toBe('infra');
  });

  it('review policy blocks mutations, delegation and interactive questions', async () => {
    const config = JSON.parse(await readFile('.github/opencode-review.json', 'utf8'));
    const rules = config.agents.plan.permissions as Array<{
      action: string;
      resource: string;
      effect: string;
    }>;
    const effect = (action: string, resource: string) =>
      rules
        .filter(
          (rule) =>
            (rule.action === '*' || rule.action === action) &&
            new RegExp(
              `^${rule.resource.replace(/[.+^${}()|[\]\\]/gu, '\\$&').replaceAll('*', '.*')}$`,
              'u',
            ).test(resource),
        )
        .at(-1)?.effect;
    expect(effect('edit', 'src/file.ts')).toBe('deny');
    expect(effect('edit', '~/.opencode/plan/review.md')).toBe('deny');
    expect(effect('subagent', 'general')).toBe('deny');
    expect(effect('question', '*')).toBe('deny');
    expect(effect('shell', 'gh pr merge 14')).toBe('deny');
    expect(effect('shell', 'gh pr comment 14 --body hello')).toBe('deny');
    expect(effect('shell', 'gh pr diff 14')).toBe('allow');
    expect(effect('read', 'REVIEW.md')).toBe('allow');
    expect(config.mcp.servers.render.disabled).toBe(true);
    expect(config.mcp.servers.playwright.disabled).toBe(true);
  });

  it('keeps reviewer progress visible when a timed-out run cannot publish a summary', async () => {
    const workflow = await readFile('.github/workflows/opencode-review.yml', 'utf8');
    expect(workflow).toContain('--print-logs --log-level info');
    expect(workflow).toContain('< /dev/null | tee "$RUNNER_TEMP/opencode-review.jsonl"');
    expect(workflow).toContain('set -euo pipefail');
  });

  it('treats a denied tool as an evidence limit instead of retrying until timeout', async () => {
    const workflow = await readFile('.github/workflows/opencode-review.yml', 'utf8');
    expect(workflow).toContain('A denied tool is a final boundary: do not retry it');
    expect(workflow).toContain('Read general PR comments with gh pr view');
    expect(workflow).toContain('Finish the review with available evidence');
  });

  it('uses the reviewer checklist without forcing the maximum reasoning variant', async () => {
    const workflow = await readFile('.github/workflows/opencode-review.yml', 'utf8');
    expect(workflow).toContain("--model 'opencode-go/deepseek-v4.1-flash' --agent plan");
    expect(workflow).toContain('Read AGENTS.md and REVIEW.md');
    expect(workflow).not.toContain('deepseek-v4.1-flash#max');
  });
});
