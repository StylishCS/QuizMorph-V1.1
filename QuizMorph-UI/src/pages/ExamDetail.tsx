import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Code2,
  ExternalLink,
  Clock,
  Wand2,
  RefreshCw,
} from 'lucide-react';
import { Api, type DocumentDetail, type GeneratedForm } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { StatusBadge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { QuestionCard } from '@/components/QuestionCard';
import { AssetImage } from '@/components/AssetImage';

export function ExamDetail() {
  const { id = '' } = useParams();
  const { data: doc, isLoading } = useQuery({
    queryKey: ['document', id],
    queryFn: () => Api.getDocument(id),
    refetchInterval: (q) =>
      q.state.data?.status === 'PROCESSING' ? 2000 : false,
  });

  if (isLoading || !doc) {
    return <p className="text-slate-500">Loading…</p>;
  }

  return (
    <div>
      <Link
        to="/"
        className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"
      >
        <ArrowLeft className="h-4 w-4" /> Back to dashboard
      </Link>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold">{doc.title}</h1>
            <StatusBadge status={doc.status} />
          </div>
          <p className="text-sm text-slate-500">
            {doc.questions.length} questions · {doc.passages.length} passages ·{' '}
            {doc.assets.length} figures · {doc.pageCount} pages
          </p>
        </div>
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="outline" size="sm">
              <Code2 className="h-4 w-4" /> Developer details
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogTitle>Raw extraction JSON</DialogTitle>
            <pre className="overflow-auto rounded-md bg-slate-900 p-4 text-xs text-slate-100">
              {JSON.stringify(doc, null, 2)}
            </pre>
          </DialogContent>
        </Dialog>
      </div>

      {doc.status === 'PROCESSING' && <ProcessingPanel doc={doc} />}
      {doc.status === 'FAILED' && <FailedPanel doc={doc} />}
      {doc.status === 'READY' && (
        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <ExamBody doc={doc} />
          <div className="lg:sticky lg:top-20 lg:self-start">
            <GenerateFormPanel doc={doc} />
          </div>
        </div>
      )}
    </div>
  );
}

function ProcessingPanel({ doc }: { doc: DocumentDetail }) {
  const info = doc.progressInfo;
  const inflight = new Set(info?.inflight ?? []);
  const done = new Set(info?.done ?? []);

  const inflightLabel =
    info && info.inflight.length > 0
      ? `Processing page${info.inflight.length > 1 ? 's' : ''} ${info.inflight
          .slice()
          .sort((a, b) => a - b)
          .join(', ')}`
      : (doc.statusMessage ?? 'Working…');

  return (
    <Card>
      <CardContent className="p-6">
        <p className="mb-2 font-medium">Processing your PDF…</p>
        <Progress value={doc.progress} />
        <p className="mt-2 text-sm text-slate-500">
          {inflightLabel}
          {info ? ` · ${info.done.length}/${info.total} pages done` : ` (${doc.progress}%)`}
        </p>

        {info && info.pages.length > 0 && (
          <div className="mt-5">
            <div className="flex flex-wrap gap-2">
              {info.pages.map((p) => {
                const isInflight = inflight.has(p);
                const isDone = done.has(p);
                return (
                  <div
                    key={p}
                    title={
                      isInflight
                        ? `Page ${p} — processing`
                        : isDone
                          ? `Page ${p} — done`
                          : `Page ${p} — queued`
                    }
                    className={[
                      'flex h-9 w-9 items-center justify-center rounded-md border text-xs font-semibold transition-colors',
                      isInflight
                        ? 'animate-fade-pulse border-brand-500 bg-brand-500 text-white shadow-sm shadow-brand-200'
                        : isDone
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border-slate-200 bg-slate-50 text-slate-400',
                    ].join(' ')}
                  >
                    {p}
                  </div>
                );
              })}
            </div>
            <div className="mt-3 flex items-center gap-4 text-xs text-slate-400">
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 animate-fade-pulse rounded-sm bg-brand-500" />
                Processing
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-emerald-300" />
                Done
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-slate-200" />
                Queued
              </span>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function FailedPanel({ doc }: { doc: DocumentDetail }) {
  const reprocess = useMutation({
    mutationFn: () => Api.process(doc.id, { fullDocument: true }),
    onSuccess: () => toast.success('Re-processing started'),
  });
  return (
    <Card>
      <CardContent className="p-6">
        <p className="font-medium text-red-700">Extraction failed</p>
        <p className="mt-1 text-sm text-slate-600">{doc.error}</p>
        <Button className="mt-4" onClick={() => reprocess.mutate()}>
          <RefreshCw className="h-4 w-4" /> Try again
        </Button>
      </CardContent>
    </Card>
  );
}

/** Render questions in order, inserting each passage block before its group. */
function ExamBody({ doc }: { doc: DocumentDetail }) {
  const passageById = new Map(doc.passages.map((p) => [p.id, p]));
  const rendered = new Set<string>();
  const questions = [...doc.questions].sort((a, b) => a.order - b.order);

  return (
    <div className="space-y-4">
      {questions.map((q) => {
        const blocks = [];
        if (q.passageId && !rendered.has(q.passageId)) {
          rendered.add(q.passageId);
          const passage = passageById.get(q.passageId);
          if (passage) {
            blocks.push(
              <Card key={`p-${passage.id}`} className="border-brand-200 bg-brand-50/40">
                <CardContent className="p-4">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-brand-700">
                    Passage
                  </p>
                  {passage.assetLinks?.map((l) => {
                    const a = doc.assets.find((x) => x.id === l.assetId);
                    return a ? (
                      <AssetImage
                        key={a.id}
                        docId={doc.id}
                        name={a.storagePath}
                        className="mb-2 max-h-56"
                      />
                    ) : null;
                  })}
                  <p className="whitespace-pre-wrap text-sm text-slate-700">
                    {passage.text}
                  </p>
                </CardContent>
              </Card>,
            );
          }
        }
        blocks.push(
          <QuestionCard
            key={q.id}
            docId={doc.id}
            question={q}
            assets={doc.assets}
          />,
        );
        return blocks;
      })}
    </div>
  );
}

function GenerateFormPanel({ doc }: { doc: DocumentDetail }) {
  const qc = useQueryClient();
  const [enableTimer, setEnableTimer] = useState(false);
  const [minutes, setMinutes] = useState('30');
  const existing = doc.forms?.[0];

  const generate = useMutation({
    mutationFn: () =>
      Api.generateForm(doc.id, {
        timerSeconds:
          enableTimer && minutes ? parseInt(minutes, 10) * 60 : undefined,
        timerProvider: enableTimer ? 'quilgo' : undefined,
      }),
    onSuccess: () => {
      toast.success('Google Form created');
      qc.invalidateQueries({ queryKey: ['document', doc.id] });
    },
    onError: (e: any) =>
      toast.error(e?.response?.data?.message ?? 'Form generation failed'),
  });

  const form: GeneratedForm | undefined = generate.data ?? existing;

  return (
    <Card>
      <CardContent className="space-y-4 p-5">
        <h3 className="flex items-center gap-2 font-semibold">
          <Wand2 className="h-4 w-4 text-brand-600" /> Generate Google Form
        </h3>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={enableTimer}
            onChange={(e) => setEnableTimer(e.target.checked)}
          />
          <Clock className="h-4 w-4 text-slate-400" /> Add a timer
        </label>
        {enableTimer && (
          <div className="flex items-center gap-2">
            <Input
              type="number"
              min={1}
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
              className="w-24"
            />
            <span className="text-sm text-slate-500">minutes</span>
          </div>
        )}

        <Button
          className="w-full"
          onClick={() => generate.mutate()}
          disabled={generate.isPending}
        >
          {generate.isPending ? 'Creating…' : 'Create Google Form'}
        </Button>

        {form && (
          <div className="space-y-2 rounded-md border border-slate-200 p-3 text-sm">
            {form.formUrl && (
              <a
                href={form.formUrl}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 font-medium text-brand-600 hover:underline"
              >
                <ExternalLink className="h-4 w-4" /> Open form
              </a>
            )}
            {form.editUrl && (
              <a
                href={form.editUrl}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 text-slate-600 hover:underline"
              >
                <ExternalLink className="h-4 w-4" /> Edit form
              </a>
            )}
            {form.quilgo && (
              <div className="mt-2 rounded bg-amber-50 p-2 text-xs text-amber-900">
                <p className="font-medium">
                  Timer ({form.quilgo.minutes} min) — {form.quilgo.message}
                </p>
                <ol className="ml-4 mt-1 list-decimal space-y-0.5">
                  {form.quilgo.steps.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
