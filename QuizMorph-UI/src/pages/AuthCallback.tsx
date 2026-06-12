import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/store/auth';

/**
 * The API redirects here with the JWT in the URL fragment
 * (#token=...). We store it and bounce to the dashboard.
 */
export function AuthCallback() {
  const navigate = useNavigate();
  const setToken = useAuth((s) => s.setToken);
  // Guard against React StrictMode running the effect twice: the first run
  // stores the token and navigates (clearing the hash); without this guard the
  // second run would see an empty hash and falsely report "no_token".
  const handled = useRef(false);

  useEffect(() => {
    if (handled.current) return;
    handled.current = true;

    const hash = window.location.hash.replace(/^#/, '');
    const token = new URLSearchParams(hash).get('token');
    if (token) {
      setToken(token);
      navigate('/', { replace: true });
    } else {
      navigate('/login?error=no_token', { replace: true });
    }
  }, [navigate, setToken]);

  return (
    <div className="flex min-h-screen items-center justify-center text-slate-500">
      Signing you in…
    </div>
  );
}
