export type UserRole = 'fan' | 'admin';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface AuthResponse {
  token: string;
  user: User;
}

export interface ApiErrorBody {
  error?: string;
  details?: Record<string, string>;
}

export interface HealthResponse {
  status: string;
}

export interface TestEndpointResponse {
  message: string;
  user: User;
}
