import { useState, type FormEvent } from 'react';
import { AuthLayout } from '../components/AuthLayout';
import { FormField } from '../components/FormField';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { StatusBanner } from '../components/StatusBanner';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../services/api';
import {
  getPasswordChecks,
  validateSignupForm,
  type FieldErrors,
} from '../utils/validation';

interface SignupPageProps {
  onNavigate: (path: string) => void;
}

export function SignupPage({ onNavigate }: SignupPageProps) {
  const { signup } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const passwordChecks = getPasswordChecks(password);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setServerError(null);

    const validationErrors = validateSignupForm(name, email, password, confirmPassword);
    setFieldErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setIsSubmitting(true);
    try {
      await signup(name.trim(), email.trim().toLowerCase(), password);
      onNavigate('/');
    } catch (error) {
      if (error instanceof ApiError) {
        setServerError(error.message);
        if (error.details) {
          setFieldErrors(error.details);
        }
      } else {
        setServerError('Something went wrong while creating your account. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthLayout
      title="Create your fan account"
      subtitle="Join Krikbuzz Live. All public signups are registered with the fan role."
      footer={
        <>
          Already have an account?{' '}
          <button
            type="button"
            onClick={() => onNavigate('/login')}
            className="font-semibold text-pitch-800 underline-offset-4 hover:text-pitch-900 hover:underline"
          >
            Sign in
          </button>
        </>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {serverError && <StatusBanner variant="error" message={serverError} />}

        <FormField
          id="signup-name"
          label="Full name"
          type="text"
          value={name}
          onChange={(value) => {
            setName(value);
            if (fieldErrors.name) {
              setFieldErrors((prev) => ({ ...prev, name: undefined }));
            }
          }}
          error={fieldErrors.name}
          placeholder="Test Fan"
          autoComplete="name"
          disabled={isSubmitting}
        />

        <FormField
          id="signup-email"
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
          id="signup-password"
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
          placeholder="Password123!"
          autoComplete="new-password"
          disabled={isSubmitting}
        />

        {password.length > 0 && (
          <ul className="grid grid-cols-1 gap-1 rounded-lg bg-slate-50 px-3 py-2.5 text-xs sm:grid-cols-2">
            {passwordChecks.map((check) => (
              <li
                key={check.label}
                className={`flex items-center gap-1.5 ${
                  check.met ? 'text-emerald-700' : 'text-slate-500'
                }`}
              >
                <span
                  className={`inline-block h-1.5 w-1.5 rounded-full ${
                    check.met ? 'bg-emerald-600' : 'bg-slate-300'
                  }`}
                />
                {check.label}
              </li>
            ))}
          </ul>
        )}

        <FormField
          id="signup-confirm-password"
          label="Confirm password"
          type="password"
          value={confirmPassword}
          onChange={(value) => {
            setConfirmPassword(value);
            if (fieldErrors.confirmPassword) {
              setFieldErrors((prev) => ({ ...prev, confirmPassword: undefined }));
            }
          }}
          error={fieldErrors.confirmPassword}
          placeholder="Re-enter your password"
          autoComplete="new-password"
          disabled={isSubmitting}
        />

        <button
          type="submit"
          disabled={isSubmitting}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-pitch-900 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-pitch-800 focus:ring-2 focus:ring-pitch-700/40 focus:outline-none disabled:cursor-not-allowed disabled:opacity-70"
        >
          {isSubmitting && <LoadingSpinner />}
          <span>{isSubmitting ? 'Creating account...' : 'Create account'}</span>
        </button>
      </form>
    </AuthLayout>
  );
}
