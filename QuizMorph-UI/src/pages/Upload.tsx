import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { UploadCloud, FileText } from 'lucide-react';
import { Api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';

export function Upload() {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [customRange, setCustomRange] = useState(false);
  const [pageStart, setPageStart] = useState('');
  const [pageEnd, setPageEnd] = useState('');
  const [uploadPct, setUploadPct] = useState(0);
  const [busy, setBusy] = useState(false);

  function pick(f: File | undefined) {
    if (!f) return;
    if (!f.name.toLowerCase().endsWith('.pdf') && f.type !== 'application/pdf') {
      toast.error('Please choose a PDF file');
      return;
    }
    setFile(f);
  }

  async function start() {
    if (!file) return;
    setBusy(true);
    try {
      const doc = await Api.upload(file, setUploadPct);
      const body = customRange
        ? {
            pageStart: pageStart ? parseInt(pageStart, 10) : undefined,
            pageEnd: pageEnd ? parseInt(pageEnd, 10) : undefined,
          }
        : { fullDocument: true };
      await Api.process(doc.id, body);
      toast.success('Processing started');
      navigate(`/documents/${doc.id}`);
    } catch (e: any) {
      toast.error(e?.response?.data?.message ?? 'Upload failed');
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-1 text-2xl font-bold">Upload a PDF</h1>
      <p className="mb-6 text-sm text-slate-500">
        We'll extract questions, answers, passages, and figures.
      </p>

      <Card>
        <CardContent className="p-6">
          <div
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              pick(e.dataTransfer.files?.[0]);
            }}
            className={`flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-10 text-center transition ${
              dragging
                ? 'border-brand-500 bg-brand-50'
                : 'border-slate-300 hover:border-brand-400'
            }`}
          >
            {file ? (
              <>
                <FileText className="h-10 w-10 text-brand-600" />
                <p className="font-medium">{file.name}</p>
                <p className="text-xs text-slate-500">
                  {(file.size / 1024 / 1024).toFixed(1)} MB · click to replace
                </p>
              </>
            ) : (
              <>
                <UploadCloud className="h-10 w-10 text-slate-400" />
                <p className="font-medium">Drag & drop your PDF here</p>
                <p className="text-xs text-slate-500">or click to browse</p>
              </>
            )}
            <input
              ref={inputRef}
              type="file"
              accept="application/pdf"
              className="hidden"
              onChange={(e) => pick(e.target.files?.[0])}
            />
          </div>

          <div className="mt-5">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={customRange}
                onChange={(e) => setCustomRange(e.target.checked)}
              />
              Process a custom page range (default: whole document)
            </label>
            {customRange && (
              <div className="mt-3 flex items-center gap-3">
                <div>
                  <label className="text-xs text-slate-500">First page</label>
                  <Input
                    type="number"
                    min={1}
                    value={pageStart}
                    onChange={(e) => setPageStart(e.target.value)}
                    placeholder="1"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500">Last page</label>
                  <Input
                    type="number"
                    min={1}
                    value={pageEnd}
                    onChange={(e) => setPageEnd(e.target.value)}
                    placeholder="end"
                  />
                </div>
              </div>
            )}
          </div>

          {busy && uploadPct < 100 && (
            <div className="mt-5">
              <p className="mb-1 text-xs text-slate-500">Uploading… {uploadPct}%</p>
              <Progress value={uploadPct} />
            </div>
          )}

          <Button
            className="mt-6 w-full"
            disabled={!file || busy}
            onClick={start}
          >
            {busy ? 'Starting…' : 'Upload & process'}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
