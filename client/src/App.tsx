import { useCallback, useEffect, useState } from 'react';
import { LoadingSpinner } from './components/LoadingSpinner';
import { AuthProvider, useAuth } from './context/AuthContext';
import { DashboardPage } from './pages/DashboardPage';
import { LiveMatchPage } from './pages/LiveMatchPage';
import { LoginPage } from './pages/LoginPage';
import { SignupPage } from './pages/SignupPage';

function AppRouter() {
  const { isAuthenticated, isBootstrapping } = useAuth();
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);

  const navigate = useCallback((nextPath: string, replace = false) => {
    if (replace) {
      window.history.replaceState({}, '', nextPath);
    } else if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPathname(nextPath);
  }, []);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (isBootstrapping) return;

    const isAuthRoute = pathname === '/login' || pathname === '/signup';
    if (!isAuthenticated && !isAuthRoute) {
      navigate('/login', true);
    } else if (isAuthenticated && isAuthRoute) {
      navigate('/', true);
    }
  }, [isAuthenticated, isBootstrapping, pathname, navigate]);

  if (isBootstrapping) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50 text-slate-600">
        <LoadingSpinner className="h-7 w-7 text-pitch-800" />
        <p className="text-sm font-medium">Checking session...</p>
      </div>
    );
  }

  if (pathname === '/signup' && !isAuthenticated) {
    return <SignupPage onNavigate={navigate} />;
  }

  if (pathname === '/login' || !isAuthenticated) {
    return <LoginPage onNavigate={navigate} />;
  }

  if (pathname === '/dashboard') {
    return <DashboardPage onNavigate={navigate} />;
  }

  return <LiveMatchPage onNavigate={navigate} />;
}

export default function App() {
  return (
    <AuthProvider>
      <AppRouter />
    </AuthProvider>
  );
}
