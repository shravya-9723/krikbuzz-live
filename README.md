# Krikbuzz Live

Krikbuzz Live is a real-time cricket match centre built for a Full Stack Developer assessment.

This repository currently contains the **Day 1 Foundation and Authentication** milestone: a separated React/TypeScript frontend, an Express/TypeScript + Socket.IO backend connected to MongoDB Atlas, JWT authentication with `bcryptjs` password hashing, role-based access control (`fan` and `admin`), and a secure environment-driven admin seed script. Match centre scoring and live commentary features are intentionally deferred to upcoming days.

## Technology Stack

**Frontend (`client/`)**
- React 18
- TypeScript
- Vite
- Tailwind CSS v4

**Backend (`server/`)**
- Node.js
- Express.js
- TypeScript
- Socket.IO (attached to the HTTP server, ready for live match events)
- Helmet, CORS

**Database & Auth**
- MongoDB Atlas
- Mongoose
- JSON Web Tokens (`jsonwebtoken`, HS256)
- `bcryptjs`

## Project Structure

```text
krikbuzz-live/
├── client/                  # React + Vite + Tailwind frontend
├── server/                  # Express + TypeScript + Socket.IO backend
├── .env.example             # Reference list of all env variables
├── .gitignore               # Excludes node_modules, .env files, build output
├── README.md                # Setup, usage, and API reference
└── ARCHITECTURE.md          # Architecture diagram, auth flow, data model
```

## Prerequisites

- Node.js 18+ (tested with Node.js v24)
- npm 9+
- A MongoDB Atlas cluster (or compatible MongoDB instance)

## Installation

Install dependencies separately in `server/` and `client/`:

```bash
cd server
npm install

cd ../client
npm install
```

## Environment Variables

Copy each example file to `.env` and fill in real values. **Never commit `.env` files or secrets to Git.**

### Backend (`server/.env`)

Copy `server/.env.example` to `server/.env`:

| Variable | Required | Description | Example |
| --- | --- | --- | --- |
| `PORT` | No | Port for the HTTP/Socket.IO server (default `5000`) | `5000` |
| `NODE_ENV` | No | Runtime mode (`development` / `production`) | `development` |
| `MONGODB_URI` | Yes | MongoDB Atlas connection string | `mongodb+srv://<user>:<pass>@<cluster>/krikbuzz-live?retryWrites=true&w=majority` |
| `JWT_SECRET` | Yes | Secret used to sign and verify HS256 JWTs (32+ random chars recommended) | `<generated-secret>` |
| `JWT_EXPIRES_IN` | No | Token expiration duration (default `7d`) | `7d` |
| `CLIENT_URL` | No | Allowed frontend origin for CORS and Socket.IO (default `http://localhost:5173`) | `http://localhost:5173` |
| `ADMIN_NAME` | Seed only | Display name for the seeded admin account | `Krikbuzz Admin` |
| `ADMIN_EMAIL` | Seed only | Email address for the seeded admin account | `admin@example.com` |
| `ADMIN_PASSWORD` | Seed only | Strong password for the seeded admin account | `<strong-password>` |

### Frontend (`client/.env`)

Copy `client/.env.example` to `client/.env`:

| Variable | Required | Description | Example |
| --- | --- | --- | --- |
| `VITE_API_URL` | No | Base URL of the backend API (default `http://localhost:5000`) | `http://localhost:5000` |

Only non-secret public configuration belongs in `client/.env`. Never place database URIs, JWT secrets, or admin passwords in the frontend.

## Seeding the Initial Admin Account

Public signup **always** creates users with the `fan` role and ignores any client-supplied `role` field.

To create the initial admin account securely using `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` from `server/.env`:

```bash
cd server
npm run seed
```

The seed script is idempotent: if an admin account with `ADMIN_EMAIL` already exists, it logs a message and exits cleanly without modifying it. If a non-admin user already owns that email, it refuses to escalate the role automatically.

## Running the Application

Run the backend and frontend in separate terminals:

**Terminal 1 — Backend**
```bash
cd server
npm run dev
```

The backend listens on `http://localhost:5000` (with Socket.IO attached to the same HTTP server).

**Terminal 2 — Frontend**
```bash
cd client
npm run dev
```

The frontend runs on `http://localhost:5173`.

### Production Build Commands

```bash
# Backend
cd server && npm run build && npm start

# Frontend
cd client && npm run build && npm run preview
```

## API Endpoints

### Health

- **`GET /api/health`** (Public)
  - Response `200 OK`:
    ```json
    { "status": "ok" }
    ```

### Authentication

- **`POST /api/auth/signup`** (Public)
  - Request:
    ```json
    {
      "name": "Test Fan",
      "email": "fan@example.com",
      "password": "Password123!"
    }
    ```
  - Password policy: 8–128 characters with at least one uppercase letter, one lowercase letter, one number, and one special character.
  - Response `201 Created`:
    ```json
    {
      "token": "JWT_TOKEN",
      "user": {
        "id": "USER_ID",
        "name": "Test Fan",
        "email": "fan@example.com",
        "role": "fan"
      }
    }
    ```
  - Errors: `400` validation failure, `409` duplicate email.

- **`POST /api/auth/login`** (Public)
  - Request:
    ```json
    {
      "email": "fan@example.com",
      "password": "Password123!"
    }
    ```
  - Response `200 OK`: same shape as signup.
  - Errors: `400` validation failure, `401` invalid credentials.

- **`GET /api/auth/me`** (Protected: `fan` or `admin`)
  - Header: `Authorization: Bearer <JWT_TOKEN>`
  - Response `200 OK`: `{ "user": { "id", "name", "email", "role" } }`

### Role Authorization Test Endpoints

- **`GET /api/test/protected`** (Protected: `fan` or `admin`)
  - Header: `Authorization: Bearer <JWT_TOKEN>`
  - Response `200 OK`: `{ "message": "Protected fan endpoint access granted.", "user": { ... } }`
  - Errors: `401` missing/invalid token.

- **`GET /api/test/admin`** (Protected: `admin` only)
  - Header: `Authorization: Bearer <JWT_TOKEN>`
  - Response `200 OK`: `{ "message": "Admin-only endpoint access granted.", "user": { ... } }`
  - Errors: `401` missing/invalid token, `403` authenticated fan attempting admin access.

## Running Automated API Verification

With `server/.env` configured, the admin seeded (`npm run seed`), and the backend running (`npm run dev`):

```bash
cd server
npm run verify
```

This runs all 10 Day 1 verification checks against the live server and MongoDB Atlas, including role-spoofing prevention and cleanup of the temporary test fan user.
