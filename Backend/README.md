# SyncUp backend

Use Node 22+, npm and PostgreSQL 14+. From Backend in PowerShell, run the following once with a local PostgreSQL administrator account.

```powershell
npm.cmd ci
createdb -U postgres syncup
Copy-Item .env.example .env
node -e "const fs=require('node:fs');fs.writeFileSync('.env',fs.readFileSync('.env','utf8').replace('JWT_SECRET=', 'JWT_SECRET='+require('node:crypto').randomBytes(48).toString('hex')))"
```

Set DATABASE_URL in .env to your actual PostgreSQL connection URI. Encode special characters in credentials. Run the initial migration once per empty database. Replace the example founder email with your own and save the printed password securely.

```powershell
npm.cmd run migrate
npm.cmd run bootstrap -- founder@example.org
npm.cmd start
```

Bootstrap creates the first EMPLOYEE with handle founder only when users is empty. The API defaults to http://localhost:3000. Use JSON bodies and Authorization bearer access tokens. Login accepts password and one of email, handle or identifier. Access tokens last 15 minutes. Refresh tokens last 7 days. POST /api/auth/refresh with JSON `{"refresh_token":"..."}` to receive data.access_token. Keep the original refresh token.

## Events and readiness

Use GET /api/events with Authorization bearer access via a streaming HTTP client (fetch with a readable response body). Each SSE data line contains the usual success envelope. Reconnect with a fresh access token at expiry. Reload REST state after reconnect because this single-process stream has no replay.

- dm.new and connection.ping carry id, sender_id and recipient_id for the two participants.
- status.updated carries user_id and expires_at (null on clear). Hide expired entries locally.
- break.joined, break.left and break.closed carry room_id. Reload GET /api/breaks for counts. Host creation counts as a join. Room expiry timers run in the creating process.

Set CORS_ORIGINS to comma-separated browser origins including scheme and port. X-Request-ID is returned on responses. GET /ready and /health return 200 after a pool ping or 503 on failure.

Any member can see pending applications and approve them. Approval spends one quota immediately. Share the returned 48-hour bearer invite privately with the applicant. Anyone holding it can redeem it once with any email. No email domain restriction or email ownership verification applies. Handles use 3-30 letters, digits or underscores. Passwords require at least 8 characters and at most 72 UTF-8 bytes.

## Verification checklist

Run `npm.cmd test` from Backend. It starts a temporary HTTP server and applies the real migration to in-memory PGlite. No .env or running database required. See test/api.test.js for complete request bodies. PGlite serializes transactions, so these checks do not exercise PostgreSQL multi-connection locking.

- GET /health returns 200
- POST /api/auth/login with handle or email returns 200
- POST /api/vouch/request returns 201
- GET /api/vouch/requests returns 401 anonymously and 200 with access
- POST /api/vouch/requests/:id/approve returns 200, 403 with depleted quota and 409 on repeat
- POST /api/auth/register returns 409 on handle conflict, 201 on success and 400 on reuse
- GET /api/users/me returns 200 with access and 401 with refresh
- PATCH /api/users/me returns 200 for profile changes and 400 for quota edits or long bios

For a live DB ping after starting the server, run `curl.exe -i http://localhost:3000/health` and expect 200.
