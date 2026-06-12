import axios from 'axios';
import { getToken, useAuth } from '@/store/auth';

export const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3001';

export const api = axios.create({ baseURL: API_URL });

api.interceptors.request.use((config) => {
  const token = getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      useAuth.getState().clear();
      if (location.pathname !== '/login') location.href = '/login';
    }
    return Promise.reject(err);
  },
);

// ── Types (mirror the API responses) ──────────────────────────
export type DocStatus = 'UPLOADED' | 'PROCESSING' | 'READY' | 'FAILED';
export type QuestionType =
  | 'MULTIPLE_CHOICE'
  | 'TRUE_FALSE'
  | 'SHORT_ANSWER'
  | 'PARAGRAPH'
  | 'NUMERIC'
  | 'MATCHING'
  | 'UNKNOWN';

export interface Option {
  label: string;
  text: string;
}

export interface AssetLink {
  id: string;
  assetId: string;
  questionId: string | null;
  passageId: string | null;
}

export interface Question {
  id: string;
  passageId: string | null;
  order: number;
  type: QuestionType;
  text: string;
  options: Option[];
  answerKey: string | null;
  explanation: string | null;
  metadata: Record<string, unknown>;
  assetLinks: AssetLink[];
}

export interface Passage {
  id: string;
  order: number;
  text: string;
  assetLinks: AssetLink[];
}

export interface Asset {
  id: string;
  kind: string;
  storagePath: string;
  page: number;
  bbox: number[];
}

export interface GeneratedForm {
  id: string;
  googleFormId: string | null;
  formUrl: string | null;
  editUrl: string | null;
  timerSeconds: number | null;
  timerProvider: string | null;
  createdAt: string;
  quilgo?: {
    minutes: number;
    message: string;
    steps: string[];
    editUrl: string;
  } | null;
}

export interface DocumentListItem {
  id: string;
  title: string;
  status: DocStatus;
  pageCount: number;
  createdAt: string;
  _count: { questions: number };
  forms: GeneratedForm[];
}

/** Live per-page extraction progress, surfaced while status === 'PROCESSING'. */
export interface ProgressInfo {
  total: number; // number of pages in this job
  pages: number[]; // all page numbers in this job, in order
  done: number[]; // page numbers finished
  inflight: number[]; // page numbers being processed right now
}

export interface DocumentDetail {
  id: string;
  title: string;
  originalName: string;
  status: DocStatus;
  pageCount: number;
  progress: number;
  statusMessage: string | null;
  progressInfo: ProgressInfo | null;
  error: string | null;
  createdAt: string;
  passages: Passage[];
  questions: Question[];
  assets: Asset[];
  forms: GeneratedForm[];
}

export interface StatusResponse {
  id: string;
  status: DocStatus;
  progress: number;
  statusMessage: string | null;
  progressInfo: ProgressInfo | null;
  error: string | null;
  pageCount: number;
}

export interface Me {
  id: string;
  email: string;
  name: string | null;
  picture: string | null;
}

// ── Endpoints ─────────────────────────────────────────────────
export const Api = {
  me: () => api.get<Me>('/auth/me').then((r) => r.data),

  listDocuments: () =>
    api.get<DocumentListItem[]>('/documents').then((r) => r.data),

  getDocument: (id: string) =>
    api.get<DocumentDetail>(`/documents/${id}`).then((r) => r.data),

  getStatus: (id: string) =>
    api.get<StatusResponse>(`/documents/${id}/status`).then((r) => r.data),

  upload: (file: File, onProgress?: (pct: number) => void) => {
    const form = new FormData();
    form.append('file', file);
    return api
      .post<DocumentListItem>('/documents', form, {
        onUploadProgress: (e) => {
          if (onProgress && e.total) {
            onProgress(Math.round((e.loaded / e.total) * 100));
          }
        },
      })
      .then((r) => r.data);
  },

  process: (
    id: string,
    body: { fullDocument?: boolean; pageStart?: number; pageEnd?: number },
  ) => api.post(`/documents/${id}/process`, body).then((r) => r.data),

  rename: (id: string, title: string) =>
    api.patch(`/documents/${id}`, { title }).then((r) => r.data),

  remove: (id: string) => api.delete(`/documents/${id}`).then((r) => r.data),

  updateQuestion: (
    docId: string,
    questionId: string,
    body: Partial<Question>,
  ) =>
    api
      .patch(`/documents/${docId}/questions/${questionId}`, body)
      .then((r) => r.data),

  deleteQuestion: (docId: string, questionId: string) =>
    api.delete(`/documents/${docId}/questions/${questionId}`).then((r) => r.data),

  generateForm: (
    id: string,
    body: { timerSeconds?: number; timerProvider?: string },
  ) =>
    api
      .post<GeneratedForm>(`/documents/${id}/generate-form`, body)
      .then((r) => r.data),

  assetUrl: (docId: string, name: string) =>
    `${API_URL}/documents/${docId}/assets/${name}`,
};
