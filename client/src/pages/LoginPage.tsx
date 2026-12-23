import { useState, type FormEvent } from 'react';
import { AuthLayout } from '../components/AuthLayout';
import { FormField } from '../components/FormField';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { StatusBanner } from '../components/StatusBanner';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../services/api';
import { validateLoginForm, type FieldErrors } from '../utils/validation';

interface LoginPageProps {
  onNavigate: (path: string) => void;
}

export function LoginPage({ onNavigate }: LoginPageProps) {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setServerError(null);

    const validationErrors = validateLoginForm(email, password);
    setFieldErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setIsSubmitting(true);
    try {
      await login(email.trim().toLowerCase(), password);
      onNavigate('/');
    } catch (error) {
      if (error instanceof ApiError) {
        setServerError(error.message);
        if (error.details) {
          setFieldErrors(error.details);
        }
      } else {
        setServerError('Something went wrong while signing in. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in with your Krikbuzz Live account to continue."
      footer={
        <>
          New to Krikbuzz Live?{' '}
          <button
            type="button"
            onClick={() => onNavigate('/signup')}
            className="font-semibold text-pitch-800 underline-offset-4 hover:text-pitch-900 hover:underline"
          >
            Create a fan account
          </button>
        </>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {serverError && <StatusBanner variant="error" message={serverError} />}

        <FormField
          id="login-email"
          label="Email address"
          type="email"
          value={email}
          onChange={(value) => {
            setEmail(value);
            if (fieldErrors.email) {
              setFieldErrors((prev) => ({ ...prev, email: undefined }));
            }
          }}
          error={fieldErrors.email}
          placeholder="fan@example.com"
          autoComplete="email"
          disabled={isSubmitting}
        />

        <FormField
          id="login-password"
          label="Password"
          type="password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            if (fieldErrors.password) {
              setFieldErrors((prev) => ({ ...prev, password: undefined }));
            }
          }}
          error={fieldErrors.password}
          placeholder="Enter your password"
          autoComplete="current-password"
          disabled={isSubmitting}
        />

        <button
          type="submit"
          disabled={isSubmitting}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-pitch-900 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-pitch-800 focus:ring-2 focus:ring-pitch-700/40 focus:outline-none disabled:cursor-not-allowed disabled:opacity-70"
        >
          {isSubmitting && <LoadingSpinner />}
          <span>{isSubmitting ? 'Signing in...' : 'Sign in'}</span>
        </button>
      </form>
    </AuthLayout>
  );
}
