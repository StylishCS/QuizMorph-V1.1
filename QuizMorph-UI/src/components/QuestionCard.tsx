import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, Pencil, Trash2, X, Plus } from 'lucide-react';
import {
  Api,
  type Asset,
  type Option,
  type Question,
  type QuestionType,
} from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { AssetImage } from '@/components/AssetImage';
import { cn } from '@/lib/utils';

const TYPES: QuestionType[] = [
  'MULTIPLE_CHOICE',
  'TRUE_FALSE',
  'SHORT_ANSWER',
  'PARAGRAPH',
  'NUMERIC',
  'MATCHING',
  'UNKNOWN',
];

export function QuestionCard({
  docId,
  question,
  assets,
}: {
  docId: string;
  question: Question;
  assets: Asset[];
}) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Question>(question);

  const assetById = new Map(assets.map((a) => [a.id, a]));
  const figures = question.assetLinks
    .map((l) => assetById.get(l.assetId))
    .filter(Boolean) as Asset[];

  const save = useMutation({
    mutationFn: () =>
      Api.updateQuestion(docId, question.id, {
        text: draft.text,
        type: draft.type,
        options: draft.options,
        answerKey: draft.answerKey,
        explanation: draft.explanation,
      }),
    onSuccess: () => {
      toast.success('Saved');
      setEditing(false);
      qc.invalidateQueries({ queryKey: ['document', docId] });
    },
    onError: () => toast.error('Save failed'),
  });

  const del = useMutation({
    mutationFn: () => Api.deleteQuestion(docId, question.id),
    onSuccess: () => {
      toast.success('Question deleted');
      qc.invalidateQueries({ queryKey: ['document', docId] });
    },
  });

  const isCorrect = (opt: Option) =>
    question.answerKey &&
    (opt.label?.toLowerCase() === question.answerKey.trim().toLowerCase() ||
      opt.text?.trim() === question.answerKey.trim());

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="flex h-6 min-w-6 items-center justify-center rounded bg-slate-800 px-1.5 text-xs font-semibold text-white">
            {question.order + 1}
          </span>
          <Badge className="bg-brand-50 text-brand-700">
            {editing ? draft.type : question.type}
          </Badge>
          {question.metadata?.edited ? (
            <Badge className="bg-amber-50 text-amber-700">edited</Badge>
          ) : null}
        </div>
        <div className="flex gap-1">
          {editing ? (
            <>
              <Button size="icon" variant="ghost" onClick={() => save.mutate()} title="Save">
                <Check className="h-4 w-4 text-emerald-600" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                onClick={() => {
                  setDraft(question);
                  setEditing(false);
                }}
                title="Cancel"
              >
                <X className="h-4 w-4" />
              </Button>
            </>
          ) : (
            <>
              <Button size="icon" variant="ghost" onClick={() => setEditing(true)} title="Edit">
                <Pencil className="h-4 w-4 text-slate-500" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                onClick={() => confirm('Delete this question?') && del.mutate()}
                title="Delete"
              >
                <Trash2 className="h-4 w-4 text-slate-400" />
              </Button>
            </>
          )}
        </div>
      </div>

      {/* figures */}
      {figures.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-3">
          {figures.map((f) => (
            <AssetImage
              key={f.id}
              docId={docId}
              name={f.storagePath}
              className="max-h-56 w-auto"
            />
          ))}
        </div>
      )}

      {editing ? (
        <EditForm draft={draft} setDraft={setDraft} types={TYPES} />
      ) : (
        <>
          <p className="mb-3 whitespace-pre-wrap text-sm text-slate-800">
            {question.text}
          </p>
          {question.options.length > 0 && (
            <ul className="space-y-1.5">
              {question.options.map((opt, i) => (
                <li
                  key={i}
                  className={cn(
                    'flex gap-2 rounded-md border px-3 py-1.5 text-sm',
                    isCorrect(opt)
                      ? 'border-emerald-300 bg-emerald-50 font-medium text-emerald-900'
                      : 'border-slate-200',
                  )}
                >
                  <span className="font-semibold">{opt.label}</span>
                  <span>{opt.text}</span>
                  {isCorrect(opt) && (
                    <Check className="ml-auto h-4 w-4 text-emerald-600" />
                  )}
                </li>
              ))}
            </ul>
          )}
          {question.options.length === 0 && question.answerKey && (
            <p className="text-sm">
              <span className="text-slate-500">Answer: </span>
              <span className="font-medium text-emerald-700">
                {question.answerKey}
              </span>
            </p>
          )}
          {question.explanation && (
            <p className="mt-2 text-xs text-slate-500">
              <span className="font-medium">Explanation:</span>{' '}
              {question.explanation}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function EditForm({
  draft,
  setDraft,
  types,
}: {
  draft: Question;
  setDraft: (q: Question) => void;
  types: QuestionType[];
}) {
  const setOption = (i: number, patch: Partial<Option>) => {
    const options = draft.options.map((o, idx) =>
      idx === i ? { ...o, ...patch } : o,
    );
    setDraft({ ...draft, options });
  };

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <select
          className="h-9 rounded-md border border-slate-300 px-2 text-sm"
          value={draft.type}
          onChange={(e) =>
            setDraft({ ...draft, type: e.target.value as QuestionType })
          }
        >
          {types.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <Input
          className="flex-1"
          placeholder="Answer key (e.g. A, or the value)"
          value={draft.answerKey ?? ''}
          onChange={(e) => setDraft({ ...draft, answerKey: e.target.value })}
        />
      </div>
      <Textarea
        value={draft.text}
        onChange={(e) => setDraft({ ...draft, text: e.target.value })}
        placeholder="Question text"
      />
      <div className="space-y-2">
        {draft.options.map((opt, i) => (
          <div key={i} className="flex items-center gap-2">
            <Input
              className="w-14"
              value={opt.label}
              onChange={(e) => setOption(i, { label: e.target.value })}
              placeholder="A"
            />
            <Input
              className="flex-1"
              value={opt.text}
              onChange={(e) => setOption(i, { text: e.target.value })}
              placeholder="Option text"
            />
            <Button
              size="icon"
              variant="ghost"
              onClick={() =>
                setDraft({
                  ...draft,
                  options: draft.options.filter((_, idx) => idx !== i),
                })
              }
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            setDraft({ ...draft, options: [...draft.options, { label: '', text: '' }] })
          }
        >
          <Plus className="h-4 w-4" /> Add option
        </Button>
      </div>
      <Textarea
        value={draft.explanation ?? ''}
        onChange={(e) => setDraft({ ...draft, explanation: e.target.value })}
        placeholder="Explanation (optional)"
      />
    </div>
  );
}
