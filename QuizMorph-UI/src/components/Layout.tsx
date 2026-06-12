import { Link, Outlet, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { FileText, LogOut, Upload as UploadIcon } from 'lucide-react';
import { Api } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { Button } from '@/components/ui/button';

export function Layout() {
  const navigate = useNavigate();
  const clear = useAuth((s) => s.clear);
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: Api.me });

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <Link to="/" className="flex items-center gap-2 font-bold text-brand-700">
            <FileText className="h-5 w-5" />
            QuizMorph
          </Link>
          <div className="flex items-center gap-3">
            <Button asChild variant="default" size="sm">
              <Link to="/upload">
                <UploadIcon className="h-4 w-4" /> Upload PDF
              </Link>
            </Button>
            {me && (
              <span className="hidden text-sm text-slate-500 sm:inline">
                {me.email}
              </span>
            )}
            <Button
              variant="ghost"
              size="icon"
              title="Sign out"
              onClick={() => {
                clear();
                navigate('/login');
              }}
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">
        <Outlet />
      </main>
    </div>
  );
}
