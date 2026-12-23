# Krikbuzz Live — Architecture (Day 1)

This document outlines the Day 1 foundation architecture, authentication flow, database user schema, and key technology decisions for **Krikbuzz Live**.

## System Architecture

```mermaid
flowchart LR
  subgraph Client["Frontend (client/) — React + TypeScript + Vite"]
    UI["Login / Signup / Dashboard Pages"]
    AuthCtx["AuthContext & API Client"]
    Storage["localStorage (JWT)"]
    UI --> AuthCtx
    AuthCtx <--> Storage
  end

  subgraph Server["Backend (server/) — Node.js + Express + TypeScript"]
    HTTP["HTTP Server"]
    Middleware["Helmet · CORS · JSON Parser"]
    AuthMW["authenticate / authorize Middleware"]
    Routes["/api/health · /api/auth · /api/test"]
    ErrorMW["Centralized Error Handler"]
    IO["Socket.IO Server (ready for live events)"]

    HTTP --> Middleware --> Routes
    HTTP --> IO
    Routes --> AuthMW
    Routes --> ErrorMW
  end

  DB[("MongoDB Atlas\n(Mongoose User Model)")]

  AuthCtx -- "HTTPS / JSON + Bearer JWT" --> HTTP
  Routes -- "Mongoose Queries" --> DB
  AuthMW -- "User Lookup" --> DB
```

### Separation of Concerns

- **`client/`**: Owns presentation, client-side validation UX, JWT storage, and authenticated HTTP requests. It contains no secrets and never talks directly to MongoDB.
- **`server/`**: Owns security headers, CORS policy, input validation, password hashing, JWT signing/verification, role authorization, centralized error formatting, and Socket.IO transport setup.
- **`server/src/app.ts` vs `server/src/index.ts`**: Express app creation is decoupled from database startup and `httpServer.listen()`, keeping the server modular and testable.

## Authentication Flow

```mermaid
sequenceDiagram
  actor User
  participant Client as React Client
  participant API as Express API
  participant DB as MongoDB Atlas

  User->>Client: Submit signup (name, email, password)
  Client->>Client: Client-side validation
  Client->>API: POST /api/auth/signup
  API->>API: Server-side validation (ignore any role field)
  API->>DB: Check existing email
  alt Email already exists
    DB-->>API: Existing user found
    API-->>Client: 409 Conflict
  else New email
    API->>API: bcrypt.hash(password, 12)
    API->>DB: Create User (role: "fan")
    DB-->>API: Saved User document
    API->>API: Sign HS256 JWT (sub, email, role)
    API-->>Client: 201 Created { token, user }
    Client->>Client: Store JWT in localStorage & update AuthContext
  end

  User->>Client: Request protected or admin endpoint
  Client->>API: GET /api/test/admin (Authorization: Bearer JWT)
  API->>API: Verify JWT signature & expiry (HS256)
  API->>DB: Load user by token.sub (authoritative role)
  alt Missing / invalid token or deleted user
    API-->>Client: 401 Unauthorized
  else Authenticated but role !== "admin"
    API-->>Client: 403 Forbidden
  else Authenticated admin
    API-->>Client: 200 OK
  end
```

### Security Highlights

- **Password Storage**: Plain-text passwords are never persisted or logged. `bcryptjs` hashes passwords with a cost factor of `12`.
- **Projection Protection**: `passwordHash` is defined with `select: false` in the Mongoose schema and responses are serialized through `toPublicUser()`.
- **Role Integrity**: Public signup always hardcodes `role: 'fan'`. Admin creation is restricted exclusively to the server-side `seedAdmin.ts` script reading `ADMIN_*` environment variables.
- **Token Verification**: JWTs are signed and verified using `HS256` pinned explicitly with `JWT_SECRET`. The `authenticate` middleware fetches the user from MongoDB on protected requests so deleted accounts cannot keep using issued tokens and role checks stay authoritative.
- **Generic Login Errors**: Unknown emails and incorrect passwords return the same `401 Invalid email or password.` message to avoid account enumeration.

## Database User Model

Collection: `users` (Mongoose model: `User` in `server/src/models/User.ts`)

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `_id` | `ObjectId` | Primary key | Exposed in API responses as string `id` |
| `name` | `String` | Required, trimmed, length 2–80 | User display name |
| `email` | `String` | Required, unique, lowercase, trimmed, max 254, email format regex | Indexed uniquely to prevent duplicates |
| `passwordHash` | `String` | Required, `select: false` | `bcryptjs` hash (never returned to clients) |
| `role` | `String` | Required, enum `['fan', 'admin']`, default `'fan'` | Enforced server-side |
| `createdAt` | `Date` | Auto-managed (`timestamps: true`) | Account creation timestamp |
| `updatedAt` | `Date` | Auto-managed (`timestamps: true`) | Last modification timestamp |

`versionKey` (`__v`) is disabled for cleaner documents.

## Technology Choices

- **React + TypeScript + Vite**: Fast local development, strict compile-time typing for API contracts, and clean production bundling.
- **Tailwind CSS v4**: Utility-first styling via `@tailwindcss/vite` with zero extra config files, keeping the UI consistent and responsive.
- **Lightweight History Router**: Day 1 only requires `/login`, `/signup`, and `/`, so a minimal `pushState` router avoids unnecessary routing library overhead.
- **Node.js + Express + TypeScript**: Straightforward REST layering with strong type safety for middleware, DTOs, and error handling.
- **Socket.IO**: Attached to the HTTP server on Day 1 so upcoming match rooms and ball-by-ball updates can reuse the same origin/CORS configuration without refactoring server startup.
- **MongoDB Atlas + Mongoose**: Flexible document storage well suited for upcoming cricket match state, innings scorecards, and commentary events, paired with strict schema validation.
- **JWT + bcryptjs**: Stateless bearer authentication appropriate for a separate SPA + API architecture; `bcryptjs` avoids native C++ build friction across platforms.
- **Explicit Manual Validators**: Small, dependency-free validators in `server/src/validators/` keep the Day 1 dependency footprint lean and easy to audit.

## Future Expansion (Beyond Day 1)

- Socket.IO JWT handshake authentication when subscribing to match/admin rooms.
- Live matches, teams, innings, and ball-by-ball commentary Mongoose models.
- Admin match control console and real-time fan match-centre scoreboard UI.
- Refresh/revocation strategy or HTTP-only cookie hardening for production deployment.
