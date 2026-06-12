import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

/**
 * Loads an authenticated asset image as a blob (the asset endpoint requires a
 * bearer token, so a plain <img src> would 401). Revokes the object URL on
 * unmount.
 */
export function AssetImage({
  docId,
  name,
  className,
  alt = 'figure',
}: {
  docId: string;
  name: string;
  className?: string;
  alt?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let revoked = false;
    let objectUrl: string | null = null;
    api
      .get(`/documents/${docId}/assets/${name}`, { responseType: 'blob' })
      .then((res) => {
        if (revoked) return;
        objectUrl = URL.createObjectURL(res.data);
        setUrl(objectUrl);
      })
      .catch(() => setFailed(true));
    return () => {
      revoked = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [docId, name]);

  if (failed) {
    return (
      <div className="rounded-md border border-dashed border-slate-300 p-4 text-xs text-slate-400">
        figure unavailable
      </div>
    );
  }
  if (!url) {
    return <div className={cn('animate-pulse rounded-md bg-slate-100', className)} />;
  }
  return (
    <img
      src={url}
      alt={alt}
      className={cn('rounded-md border border-slate-200 bg-white', className)}
    />
  );
}
