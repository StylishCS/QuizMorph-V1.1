import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { FileText } from 'lucide-react';
import { API_URL } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

export function Login() {
  const navigate = useNavigate();
  const token = useAuth((s) => s.token);
  const [params] = useSearchParams();

  useEffect(() => {
    if (token) navigate('/', { replace: true });
  }, [token, navigate]);

  useEffect(() => {
    const err = params.get('error');
    if (err) toast.error(`Sign-in failed: ${err}`);
  }, [params]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-brand-50 to-slate-100 px-4">
      <Card className="w-full max-w-md">
        <CardContent className="flex flex-col items-center gap-6 p-10 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-600 text-white">
            <FileText className="h-7 w-7" />
          </div>
          <div>
            <h1 className="text-2xl font-bold">QuizMorph</h1>
            <p className="mt-1 text-sm text-slate-500">
              Turn any PDF exam into a Google Form quiz.
            </p>
          </div>
          <Button
            size="lg"
            className="w-full"
            onClick={() => {
              window.location.href = `${API_URL}/auth/google`;
            }}
          >
            Continue with Google
          </Button>
          <p className="text-xs text-slate-400">
            We request access to create Forms and upload figures in your own
            Google Drive.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
