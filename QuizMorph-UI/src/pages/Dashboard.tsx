import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { FileText, Trash2, Plus, ExternalLink } from 'lucide-react';
import { Api } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { StatusBadge } from '@/components/ui/badge';

export function Dashboard() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['documents'],
    queryFn: Api.listDocuments,
    refetchInterval: (q) =>
      q.state.data?.some((d) => d.status === 'PROCESSING') ? 3000 : false,
  });

  const remove = useMutation({
    mutationFn: (id: string) => Api.remove(id),
    onSuccess: () => {
      toast.success('Deleted');
      qc.invalidateQueries({ queryKey: ['documents'] });
    },
    onError: () => toast.error('Failed to delete'),
  });

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Your scans</h1>
          <p className="text-sm text-slate-500">
            Upload an exam PDF, review the extracted questions, and generate a
            Google Form.
          </p>
        </div>
        <Button asChild>
          <Link to="/upload">
            <Plus className="h-4 w-4" /> New scan
          </Link>
        </Button>
      </div>

      {isLoading ? (
        <p className="text-slate-500">Loading…</p>
      ) : !data || data.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-4 py-16 text-center">
            <FileText className="h-10 w-10 text-slate-300" />
            <div>
              <p className="font-medium">No scans yet</p>
              <p className="text-sm text-slate-500">
                Upload your first PDF to get started.
              </p>
            </div>
            <Button asChild>
              <Link to="/upload">Upload PDF</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.map((doc) => {
            const form = doc.forms?.[0];
            return (
              <Card
                key={doc.id}
                className="cursor-pointer transition hover:shadow-md"
                onClick={() => navigate(`/documents/${doc.id}`)}
              >
                <CardContent className="p-5">
                  <div className="mb-3 flex items-start justify-between gap-2">
                    <h3 className="line-clamp-2 font-semibold">{doc.title}</h3>
                    <StatusBadge status={doc.status} />
                  </div>
                  <div className="space-y-1 text-sm text-slate-500">
                    <p>{doc._count.questions} questions · {doc.pageCount} pages</p>
                    <p>{formatDate(doc.createdAt)}</p>
                  </div>
                  <div className="mt-4 flex items-center gap-2">
                    {form?.formUrl && (
                      <a
                        href={form.formUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <ExternalLink className="h-3 w-3" /> Form
                      </a>
                    )}
                    <div className="flex-1" />
                    <Button
                      variant="ghost"
                      size="icon"
                      title="Delete"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (confirm(`Delete "${doc.title}"?`)) remove.mutate(doc.id);
                      }}
                    >
                      <Trash2 className="h-4 w-4 text-slate-400" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
