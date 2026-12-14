'use client';

import { memo, useState } from 'react';
import { Bot, CheckCircle2, ChevronDown, ChevronRight, Cpu, LoaderCircle, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { WorkspaceMessage } from '@/lib/types';

export interface SubagentPayload {
  id: string;
  role: string;
  provider?: string;
  model?: string;
  reasoning_effort?: string;
  status: 'running' | 'completed' | 'failed';
  task?: string;
  step?: string;
  summary?: string;
  elapsed_ms?: number;
}

export interface SubagentRun {
  id: string;
  role: string;
  provider?: string;
  model?: string;
  reasoningEffort?: string;
  status: 'running' | 'completed' | 'failed';
  task?: string;
  latestStep?: string;
  steps: string[];
  summary?: string;
  elapsedMs?: number;
}

export function isSubagentMessage(message: WorkspaceMessage): boolean {
  const sub = message.metadata?.subagent;
  return Boolean(sub && typeof sub === 'object' && typeof (sub as Record<string, unknown>).id === 'string');
}

export function extractSubagentRuns(steps: WorkspaceMessage[], parentActive: boolean): SubagentRun[] {
  const byId = new Map<string, SubagentRun>();
  for (const msg of steps) {
    if (!isSubagentMessage(msg)) continue;
    const raw = msg.metadata.subagent as SubagentPayload;
    const existing = byId.get(raw.id);
    const status = raw.status === 'failed' || raw.status === 'completed' ? raw.status : 'running';
    if (!existing) {
      const run: SubagentRun = {
        id: raw.id,
        role: raw.role || 'Subagent',
        provider: raw.provider,
        model: raw.model,
        reasoningEffort: raw.reasoning_effort,
        status,
        task: raw.task,
        latestStep: raw.step,
        steps: raw.step ? [raw.step] : [],
        summary: raw.summary,
        elapsedMs: raw.elapsed_ms,
      };
      byId.set(raw.id, run);
    } else {
      if (raw.role) existing.role = raw.role;
      if (raw.provider) existing.provider = raw.provider;
      if (raw.model) existing.model = raw.model;
      if (raw.reasoning_effort) existing.reasoningEffort = raw.reasoning_effort;
      if (raw.task) existing.task = raw.task;
      if (raw.summary) existing.summary = raw.summary;
      if (typeof raw.elapsed_ms === 'number') existing.elapsedMs = raw.elapsed_ms;
      if (raw.step) {
        existing.latestStep = raw.step;
        if (existing.steps[existing.steps.length - 1] !== raw.step) {
          existing.steps.push(raw.step);
        }
      }
      // Terminal state wins; otherwise keep latest status
      if (status === 'completed' || status === 'failed' || existing.status === 'running') {
        existing.status = status;
      }
    }
  }
  const runs = [...byId.values()];
  if (!parentActive) {
    for (const r of runs) {
      if (r.status === 'running') r.status = 'completed';
    }
  }
  return runs;
}

function formatDuration(ms?: number): string | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return null;
  if (ms < 1000) return `${ms}ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const min = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return `${min}m ${rem}s`;
}

function formatProvider(provider?: string): string | null {
  if (!provider) return null;
  const map: Record<string, string> = {
    antigravity: 'Antigravity',
    agy: 'Antigravity',
    codex: 'Codex',
    claude: 'Claude',
    gemini: 'Gemini',
    opencode: 'OpenCode',
  };
  return map[provider.toLowerCase()] || provider;
}

const SubagentCard = memo(function SubagentCard({ run }: { run: SubagentRun }) {
  const [expanded, setExpanded] = useState(false);
  const providerLabel = formatProvider(run.provider);
  const duration = formatDuration(run.elapsedMs);
  const modelParts = [
    run.model,
    run.reasoningEffort && (!run.model || !run.model.toLowerCase().endsWith(`-${run.reasoningEffort.toLowerCase()}`))
      ? `${run.reasoningEffort} reasoning`
      : null,
  ].filter(Boolean);
  const hasDetails = Boolean(run.task || run.summary || run.steps.length > 0);
  const preview = run.status === 'running'
    ? (run.latestStep || run.task)
    : (run.summary || run.task || run.latestStep);

  return (
    <div
      className={cn(
        'rounded-lg border px-3 py-2 text-xs transition-colors',
        run.status === 'running' && 'border-primary/30 bg-primary/[0.03]',
        run.status === 'completed' && 'border-border/70 bg-muted/25',
        run.status === 'failed' && 'border-destructive/40 bg-destructive/[0.04]',
      )}
    >
      <button
        type="button"
        onClick={() => hasDetails && setExpanded((v) => !v)}
        className={cn('flex w-full items-center gap-2 text-left', hasDetails && 'cursor-pointer')}
      >
        <span className="shrink-0">
          {run.status === 'running' && <LoaderCircle className="h-3.5 w-3.5 animate-spin text-primary motion-reduce:animate-none" />}
          {run.status === 'completed' && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />}
          {run.status === 'failed' && <XCircle className="h-3.5 w-3.5 text-destructive" />}
        </span>

        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="inline-flex items-center gap-1 font-medium text-foreground">
            <Bot className="h-3 w-3 text-muted-foreground" />
            {run.role}
          </span>

          {providerLabel && (
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              {providerLabel}
            </span>
          )}

          {modelParts.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded bg-secondary/80 px-1.5 py-0.5 font-mono text-[10px] text-secondary-foreground">
              <Cpu className="h-2.5 w-2.5 opacity-70" />
              {modelParts.join(' · ')}
            </span>
          )}

          {duration && (
            <span className="text-[10px] text-muted-foreground/80">{duration}</span>
          )}
        </span>

        {hasDetails && (
          <span className="shrink-0 text-muted-foreground">
            {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </span>
        )}
      </button>

      {!expanded && preview && (
        <div className="mt-1 truncate pl-5.5 text-[11px] text-muted-foreground" title={preview}>
          {preview}
        </div>
      )}

      {expanded && (
        <div className="mt-2 space-y-1.5 border-t border-border/50 pt-2 pl-5.5 text-[11px]">
          {run.task && (
            <div>
              <span className="font-medium text-muted-foreground">Task: </span>
              <span className="text-foreground/90 whitespace-pre-wrap break-words">{run.task}</span>
            </div>
          )}
          {run.steps.length > 0 && (
            <div className="space-y-0.5">
              <div className="font-medium text-muted-foreground">Steps ({run.steps.length}):</div>
              <ul className="max-h-36 space-y-0.5 overflow-y-auto pl-2 font-mono text-[10px] text-muted-foreground">
                {run.steps.map((s, idx) => (
                  <li key={idx} className="truncate" title={s}>• {s}</li>
                ))}
              </ul>
            </div>
          )}
          {run.summary && (
            <div>
              <span className="font-medium text-muted-foreground">Result: </span>
              <span className="text-foreground/90 whitespace-pre-wrap break-words">{run.summary}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
});

export const SubagentCards = memo(function SubagentCards({ runs }: { runs: SubagentRun[] }) {
  if (runs.length === 0) return null;
  return (
    <div className="space-y-1.5 py-1.5 pl-11 pr-2">
      {runs.map((run) => (
        <SubagentCard key={run.id} run={run} />
      ))}
    </div>
  );
});
