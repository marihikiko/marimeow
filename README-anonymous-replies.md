# Anonymous messages with private replies

The anonymous-message box now has two private views:

- Visitors can submit messages and see only messages sent from their own browser profile, plus replies to those messages.
- The site owner can sign in to a private inbox, read all submissions, and reply.

Each browser receives a random 256-bit sender token. Only its SHA-256 hash is stored in the database; the raw token stays in that browser's local storage. The owner key is stored as a Supabase Edge Function secret and is never included in the repository.

## Files

- `index.html` — updated Marimeowzilla page.
- `supabase-setup.sql` — migration for the existing `anonymous_messages` table.
- `supabase/functions/anonymous-messages/index.ts` — Supabase Edge Function that handles submissions, private inbox reads, owner login, and replies.
- `supabase/config.toml.snippet` — function configuration to merge into the existing Supabase config.

## Supabase setup

1. Open the Supabase project's SQL Editor and run `supabase-setup.sql`.
2. In Edge Functions → Secrets, set `ANONYMOUS_MESSAGES_OWNER_KEY` to the owner code you want to use. It can be the same code used by the existing guestbook owner login.
3. Merge the section from `supabase/config.toml.snippet` into your existing `supabase/config.toml`. Do not replace other project configuration.
4. Deploy the function with platform JWT verification disabled because the function validates sender tokens and the owner key itself:

   ```bash
   supabase functions deploy anonymous-messages --no-verify-jwt
   ```

5. Confirm the updated `index.html` is deployed over HTTPS. Test a new message in one browser profile, then open a separate profile and confirm it cannot see the first profile's messages. Sign in through **Owner inbox login** to verify that the owner can reply.

Do not put a Supabase secret/service-role key or the owner code in HTML, JavaScript, or a public repository.

## Privacy and compatibility notes

- Sender access is tied to the same browser profile through local storage. Clearing site data or switching browsers/devices loses access. Anyone with access to that browser profile can see its inbox, so do not use a shared profile for private messages.
- The owner inbox lists up to 500 messages. Each sender inbox lists up to 100 messages.
- Messages submitted before this update have no sender token. They remain visible in the owner inbox and can be replied to, but their original senders cannot see those older replies through the site.
- The site does not identify senders by name or account; it links messages to the secret token held by the sender's browser.
