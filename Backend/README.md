# SyncUp backend

Use Node 22+, npm and PostgreSQL 14+. From Backend in PowerShell, run the following once with a local PostgreSQL administrator account.

```powershell
npm.cmd ci
createdb -U postgres syncup
if (Test-Path .env) { throw 'Keep existing .env and its encryption key' }
Copy-Item .env.example .env
node -e "const fs=require('node:fs');fs.writeFileSync('.env',fs.readFileSync('.env','utf8').replace('IDENTITY_KEY=', 'IDENTITY_KEY='+require('node:crypto').randomBytes(32).toString('hex')))"
node -e "const fs=require('node:fs');fs.writeFileSync('.env',fs.readFileSync('.env','utf8').replace('JWT_SECRET=', 'JWT_SECRET='+require('node:crypto').randomBytes(48).toString('hex')))"
```

Set DATABASE_URL in .env to your actual PostgreSQL connection URI. Encode special characters in credentials. Run the initial migration once per empty database. Replace the example founder email with your own and save the printed password securely.

```powershell
npm.cmd run migrate
npm.cmd run bootstrap -- founder@example.org
npm.cmd start
```

Bootstrap creates the first EMPLOYEE with handle founder only when users is empty. The API defaults to http://localhost:3000. Use JSON bodies and Authorization bearer access tokens. Login accepts password and one of email, handle or identifier. Access tokens last 15 minutes. Refresh tokens last 7 days. POST /api/auth/refresh with JSON `{"refresh_token":"..."}` to receive data.access_token. Keep the original refresh token.

## Institutional signup

Set these server environment variables and restart the API. Use a sending-only Resend key and an address on a verified sending domain. Example values below are placeholders.

```dotenv
APPROVED_EMAIL_DOMAINS=students.college.example,company.example
RESEND_FROM=signup@syncup.example
RESEND_API_KEY=
```

Approve exact domains only after checking who can obtain an inbox. Include each student subdomain separately. Do not include public mail providers or broad suffixes. A code proves mailbox access only. Both roles share one network. An invite still permits personal email registration without mailbox verification. Only OTP signup sets email_verified_at.

Use Sign up to request a six-digit code, verify within five minutes and finish within 15 minutes. Each address has five attempts per code, one send per minute and five sends per hour. No sender or domain list leaves invites and existing sign-in available. Use HTTPS for real users. HTTP in a development build can expose credentials on the network.

Keep IDENTITY_KEY in a secret manager and back it up separately before migrating existing databases. All API instances must use the same key. Replacing it without a re-encryption migration makes encrypted data inaccessible. Keep historical plaintext backups private. Run npm run migrate before starting the updated API. Migration encrypts account and applicant addresses and retrievable invites, and preserves existing bcrypt hashes. Profiles, messages and other community content are outside this field encryption.

## Activity and device alerts

Run the migration and restart the API. New events populate the Activity inbox for 30 days. Turning off a category hides its entries and suppresses alerts. Turning it back on restores visible history. A block clears activity between those accounts. The inbox has no endpoint for client-created alerts.

For optional mobile push, link the Expo project to EAS and configure Android FCM and iOS APNs credentials. Enable enhanced push security in Expo and provide EXPO_ACCESS_TOKEN only to the backend. Build with an HTTPS EXPO_PUBLIC_API_URL and the expo-notifications plugin, then test on a physical device. Use Settings to enable generic alerts for seven days. Device registration is encrypted and revoked on successful sign-out. If offline, disable notifications in device settings. Delivery is best effort, limited to one alert per device per minute. SyncUp never sends names, post text or message previews in push payloads.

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
