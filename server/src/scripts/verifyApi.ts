import dotenv from 'dotenv';
import { connectDatabase, disconnectDatabase } from '../config/db';
import { User } from '../models/User';

dotenv.config();

const BASE_URL = (process.env.VERIFY_BASE_URL || `http://localhost:${process.env.PORT || 5000}`).replace(
  /\/+$/,
  ''
);

interface TestResult {
  name: string;
  passed: boolean;
  detail: string;
}

const results: TestResult[] = [];

function record(name: string, passed: boolean, detail: string) {
  results.push({ name, passed, detail });
  const icon = passed ? 'PASS' : 'FAIL';
  console.log(`[${icon}] ${name} — ${detail}`);
}

async function apiRequest(path: string, init: RequestInit = {}) {
  const response = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });

  const text = await response.text();
  let body: Record<string, unknown> = {};
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    body = { raw: text };
  }

  return { status: response.status, body };
}

async function run(): Promise<void> {
  const testEmail = `verify-fan-${Date.now()}@example.com`;
  const testPassword = 'Password123!';
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD;

  // 1. Health endpoint
  const health = await apiRequest('/api/health');
  record(
    'GET /api/health',
    health.status === 200 && health.body.status === 'ok',
    `HTTP ${health.status} ${JSON.stringify(health.body)}`
  );

  // 2. MongoDB connection (direct check via Mongoose)
  if (process.env.MONGODB_URI) {
    try {
      await connectDatabase(process.env.MONGODB_URI);
      record('MongoDB connection', true, 'Connected via MONGODB_URI');
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      record('MongoDB connection', false, msg);
    }
  } else {
    record('MongoDB connection', false, 'MONGODB_URI is not set');
  }

  let fanToken = '';

  try {
    // 3. Successful signup (also verifies role spoofing is ignored & passwordHash omitted)
    const signup = await apiRequest('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Verify Fan',
        email: testEmail,
        password: testPassword,
        role: 'admin',
      }),
    });
    const signupUser = signup.body.user as Record<string, unknown> | undefined;
    const signupOk =
      signup.status === 201 &&
      typeof signup.body.token === 'string' &&
      signupUser?.role === 'fan' &&
      signupUser?.email === testEmail &&
      !('passwordHash' in (signupUser || {})) &&
      !('password' in (signupUser || {}));
    if (typeof signup.body.token === 'string') {
      fanToken = signup.body.token;
    }
    record(
      'POST /api/auth/signup (valid, role forced to fan)',
      signupOk,
      `HTTP ${signup.status} role=${String(signupUser?.role)}`
    );

    // 4. Duplicate signup rejection
    const dup = await apiRequest('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Verify Fan',
        email: testEmail,
        password: testPassword,
      }),
    });
    record(
      'POST /api/auth/signup (duplicate rejection)',
      dup.status === 409,
      `HTTP ${dup.status} ${JSON.stringify(dup.body)}`
    );

    // 5. Successful login
    const login = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: testEmail, password: testPassword }),
    });
    const loginUser = login.body.user as Record<string, unknown> | undefined;
    const loginOk =
      login.status === 200 &&
      typeof login.body.token === 'string' &&
      loginUser?.role === 'fan' &&
      !('passwordHash' in (loginUser || {}));
    if (typeof login.body.token === 'string') {
      fanToken = login.body.token;
    }
    record(
      'POST /api/auth/login (valid)',
      loginOk,
      `HTTP ${login.status} role=${String(loginUser?.role)}`
    );

    // 6. Incorrect password rejection
    const badLogin = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: testEmail, password: 'WrongPassword123!' }),
    });
    record(
      'POST /api/auth/login (incorrect password)',
      badLogin.status === 401,
      `HTTP ${badLogin.status} ${JSON.stringify(badLogin.body)}`
    );

    // 7. Protected route without token
    const noToken = await apiRequest('/api/test/protected');
    record(
      'GET /api/test/protected (no token)',
      noToken.status === 401,
      `HTTP ${noToken.status} ${JSON.stringify(noToken.body)}`
    );

    // 8. Protected route with valid fan token
    const withToken = await apiRequest('/api/test/protected', {
      headers: { Authorization: `Bearer ${fanToken}` },
    });
    record(
      'GET /api/test/protected (valid fan token)',
      withToken.status === 200,
      `HTTP ${withToken.status} ${JSON.stringify(withToken.body)}`
    );

    // 9. Fan attempting admin-only access
    const fanAdmin = await apiRequest('/api/test/admin', {
      headers: { Authorization: `Bearer ${fanToken}` },
    });
    record(
      'GET /api/test/admin (fan token forbidden)',
      fanAdmin.status === 403,
      `HTTP ${fanAdmin.status} ${JSON.stringify(fanAdmin.body)}`
    );

    // 10. Admin-only access with admin credentials
    if (adminEmail && adminPassword) {
      const adminLogin = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: adminEmail, password: adminPassword }),
      });
      const adminToken = typeof adminLogin.body.token === 'string' ? adminLogin.body.token : '';
      if (adminLogin.status === 200 && adminToken) {
        const adminAccess = await apiRequest('/api/test/admin', {
          headers: { Authorization: `Bearer ${adminToken}` },
        });
        record(
          'GET /api/test/admin (admin token allowed)',
          adminAccess.status === 200,
          `HTTP ${adminAccess.status} ${JSON.stringify(adminAccess.body)}`
        );
      } else {
        record(
          'GET /api/test/admin (admin token allowed)',
          false,
          `Admin login failed: HTTP ${adminLogin.status} ${JSON.stringify(adminLogin.body)}`
        );
      }
    } else {
      record(
        'GET /api/test/admin (admin token allowed)',
        false,
        'ADMIN_EMAIL and ADMIN_PASSWORD must be set in server/.env'
      );
    }
  } finally {
    // Clean up temporary test fan user
    try {
      await User.deleteOne({ email: testEmail });
    } catch {
      // Ignore cleanup errors if DB wasn't connected
    }
    await disconnectDatabase();
  }

  const passedCount = results.filter((r) => r.passed).length;
  console.log(`\nSummary: ${passedCount}/${results.length} checks passed.`);
  if (passedCount !== results.length) {
    process.exit(1);
  }
}

run().catch((error: unknown) => {
  console.error('Verification script error:', error);
  process.exit(1);
});
