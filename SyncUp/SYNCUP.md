# SyncUp mobile

The Expo SDK 58 app lives here. The Express service is in the sibling Backend directory. Use Node 22.23+ and a PostgreSQL database.

## Start the API

From the parent directory in PowerShell, configure Backend/.env using Backend/README.md. Keep the database URL and JWT secret in Backend only. The default browser allowlist includes http://localhost:8081. Add other browser origins to CORS_ORIGINS and restart Express if needed.

```powershell
Set-Location Backend
npm.cmd ci
npm.cmd run migrate
npm.cmd start
```

On a fresh database run `npm.cmd run bootstrap -- founder@example.org` once after migrating, before starting the server. Keep the generated password. Sign in as founder to approve requests from Settings. Check `curl.exe -i http://localhost:3000/ready` for 200.

## Start Expo

From the parent directory in another PowerShell terminal:

```powershell
Set-Location SyncUp
npm.cmd ci
$env:EXPO_PUBLIC_API_URL = "http://localhost:3000"
npx.cmd expo start --clear
```

Use the server origin without /api. You can also copy .env.example to .env.local and set EXPO_PUBLIC_API_URL there. Restart Metro after changes. For Android Studio use http://10.0.2.2:3000. For a physical device use the computer's LAN IPv4 address with port 3000, on the same trusted Wi-Fi network. Allow inbound development traffic on your private network. Use HTTPS outside local development and for builds that restrict cleartext. Use a compatible SDK 58 client or a development build with the installed native modules. Press w for web.

## Verification

```powershell
npx.cmd tsc --noEmit
npx.cmd expo lint
npx.cmd expo export --platform android --output-dir .expo/android-check
```

Use two accounts on separate devices or browser tabs. All paths below are relative to /api.

- Onboarding uses auth/login, auth/register and vouch/request. Approve via Settings using vouch/requests and vouch/requests/:id/approve. Unused codes are available in Settings. Registration saves track and badge through users/me.
- Feed and threads use posts, posts/:id, upvote, vote, replies, status and status/me. Try the three tabs, a nested reply, a changed vote and a repost. The composer accepts one image in addition to the text limit.
- Circles use circles, :slug/join, :slug/leave and :slug/board. Check a note from a second member. Circle posts and role mix use the latest 100 joined-circle posts. Membership totals by role are unavailable.
- ChaiBreak uses breaks, :id/join and :id/leave with a server countdown. Test with two accounts and leave as the final speaker. The API supplies occupancy and the local role, without a roster, audio transport, hand signals or voice activity.
- Chats use connections, connections/ping, connections/pings/:id and messages/:userId. Test accept, ignore, message delivery and safety/block/:userId or safety/report/:userId. Unblock in Settings.
- Profile uses users/me, connections, circles and the latest 100 feed posts. It shows actual remaining vouches. The server has no score or author history endpoint. Skills, bookmarks, replied thread IDs and current room are scoped to the account on this device. Blocks and preferences persist server-side.
- Native tokens use SecureStore. Web preview uses sessionStorage. Check auth/refresh after access expiry. Events stream via bearer-authenticated events and refetch focused REST data on reconnect. Alerts are in-app only. Failed HTTP requests log the request ID without tokens or message bodies.


## Photos

Run `npm.cmd ci` in Backend and SyncUp to install the locked dependencies. For adding dependencies to an earlier checkout, the backend uses `npm.cmd install sharp@^0.35.6` and the app uses `npx.cmd expo install expo-image-picker expo-image-manipulator expo-image`. Apply `npm.cmd run migrate` in Backend and restart both servers. Rebuild any custom development client after adding native packages.

1. Profile > Edit profile > Gallery or Camera. Preview the photo, save, and check the avatar after relaunching. A connected account should see it in Chats. Remove and save to restore initials.
2. Home > Post > Gallery. Remove and reselect a photo. Publish with or without text. Check the framed photo in the thread and feed.
3. Enable Low data in Settings. New selections use smaller dimensions and post images wait for a tap. Compression changes JPEG upload quality. Linked images on older posts remain readable.
4. Deny camera access and verify that the editor stays open. With the API offline, verify an upload error leaves the preview available to retry.

From Backend run `npm.cmd test` for the isolated PGlite checks. For a live PowerShell check use a test account and set $env:TOKEN to its access token. The upload below creates a private test asset. The authenticated GET should return image/jpeg. No token should return 401.

```powershell
$api = 'http://localhost:3000/api'
$path = (Resolve-Path '../SyncUp/assets/images/syncup-icon.png').Path
$payload = @{ mime_type='image/png'; base64=[Convert]::ToBase64String([IO.File]::ReadAllBytes($path)) } | ConvertTo-Json -Compress
$headers = @{ Authorization="Bearer $env:TOKEN" }
$asset = Invoke-RestMethod "$api/uploads/image" -Method Post -Headers $headers -ContentType 'application/json' -Body $payload
$url = 'http://localhost:3000' + $asset.data.url
curl.exe -sS -D - -o NUL -H "Authorization: Bearer $env:TOKEN" $url
curl.exe -i $url
```

POST /api/uploads/image returns 201 and data.url. Supply that relative path as avatar_url on PATCH /api/users/me or image_url on POST /api/posts. Accepted upload bodies contain mime_type and canonical base64 for a single JPEG, PNG or WebP up to 5 MiB and 25 megapixels. PostgreSQL stores normalized JPEGs. Uploads remain stored until the owning account is deleted, including replaced photos and abandoned uploads.

## Actions and settings

After updating, restart the backend and Expo. Run the following in separate PowerShell terminals from the parent folder. A custom native development client needs a rebuild for expo-clipboard.

```powershell
Set-Location Backend
npm.cmd ci
npm.cmd run migrate
npm.cmd test
npm.cmd start
```

```powershell
Set-Location SyncUp
npm.cmd ci
npx.cmd tsc --noEmit
npx.cmd expo lint
npx.cmd expo start --clear
```

### Verify with two accounts

- Open the three-dot menu on your own post. Edit the text, copy/share its link, try Cancel, then confirm deletion. Deletion removes replies, polls and votes. Deleting a single reply promotes child replies one level. Board authors can delete their own items.
- Hide a sent message and check that the other account still sees it. In Chats withdraw a sent ping or remove an accepted connection. The history remains stored and can return when the pair reconnects.
- In ChaiBreak leave as a participant or end the room as its host. Only hosts can end the room for everyone.
- Profile lets you copy or share a link and edit your bio and device-local skills. Bookmarks are device-local. Shared links require a signed-in viewer with access and a reachable app URL.
- In Settings switch Light, Dark and System and relaunch the app. Toggle compact layout, compression, low data and individual foreground alerts. Profile visibility controls the profile page. Existing posts and bylines retain their original audiences. Ping limits apply to new requests.
- Generate an invite, copy it and check remaining quota. Generating a code or approving a vouch costs one slot. Unused codes expire after 48 hours.
- Use a disposable account for deactivation. Confirm with the current password. Login and refresh are disabled, unused invites are revoked and past contributions remain. Restoration requires administrator intervention.

### PowerShell API checks

Set $env:TOKEN to a test account access token. This creates and deletes only a new test post. Expect 200 for preferences, 201 for creation, 200 for deletion and 404 for a second deletion. A different account gets 403 on the first account's post. Missing authentication gives 401 and invalid UUIDs give 400.

```powershell
$api = 'http://localhost:3000/api'
$auth = "Authorization: Bearer $env:TOKEN"
curl.exe -i -H $auth "$api/users/me/preferences"
curl.exe -i -H $auth "$api/users/me/invites"
$headers = @{Authorization="Bearer $env:TOKEN"}
$p = Invoke-RestMethod "$api/posts" -Method Post -Headers $headers -ContentType 'application/json' -Body '{"body":"Delete workflow test"}'
curl.exe -i -X DELETE -H $auth "$api/posts/$($p.data.id)"
curl.exe -i -X DELETE -H $auth "$api/posts/$($p.data.id)"
```
