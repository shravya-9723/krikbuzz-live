import type {
  ApiErrorBody,
  AuthResponse,
  HealthResponse,
  TestEndpointResponse,
  User,
} from '../types/auth';
import type { MatchBallsResponse, MatchesResponse } from '../types/match';
import { getStoredToken } from '../utils/storage';

const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(
  /\/+$/,
  ''
);

export class ApiError extends Error {
  public readonly status: number;
  public readonly details?: Record<string, string>;

  constructor(message: string, status: number, details?: Record<string, string>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

export interface ApiResult<T> {
  status: number;
  data: T;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  includeAuth = false
): Promise<ApiResult<T>> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (includeAuth) {
    const token = getStoredToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
    });
  } catch {
    throw new ApiError(
      'Unable to reach the server. Please verify the backend is running.',
      0
    );
  }

  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('application/json')
    ? await response.json()
    : null;

  if (!response.ok) {
    const errBody = (payload || {}) as ApiErrorBody;
    throw new ApiError(
      errBody.error || `Request failed with status ${response.status}.`,
      response.status,
      errBody.details
    );
  }

  return {
    status: response.status,
    data: payload as T,
  };
}

export const authApi = {
  baseUrl: API_BASE_URL,

  async signup(input: { name: string; email: string; password: string }): Promise<AuthResponse> {
    const { data } = await request<AuthResponse>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return data;
  },

  async login(input: { email: string; password: string }): Promise<AuthResponse> {
    const { data } = await request<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return data;
  },

  async getMe(): Promise<User> {
    const { data } = await request<{ user: User }>('/api/auth/me', { method: 'GET' }, true);
    return data.user;
  },

  async checkHealth(): Promise<ApiResult<HealthResponse>> {
    return request<HealthResponse>('/api/health', { method: 'GET' }, false);
  },

  async checkProtectedRoute(): Promise<ApiResult<TestEndpointResponse>> {
    return request<TestEndpointResponse>('/api/test/protected', { method: 'GET' }, true);
  },

  async checkAdminRoute(): Promise<ApiResult<TestEndpointResponse>> {
    return request<TestEndpointResponse>('/api/test/admin', { method: 'GET' }, true);
  },
};

export const matchApi = {
  baseUrl: API_BASE_URL,

  async getMatches(): Promise<MatchesResponse> {
    const { data } = await request<MatchesResponse>('/api/matches', { method: 'GET' }, false);
    return data;
  },

  async getMatchBalls(matchId: string, since = 0): Promise<MatchBallsResponse> {
    const safeMatchId = encodeURIComponent(matchId);
    const safeSince = Math.max(0, Math.floor(since));
    const { data } = await request<MatchBallsResponse>(
      `/api/matches/${safeMatchId}/balls?since=${safeSince}`,
      { method: 'GET' },
      false
    );
    return data;
  },
};
