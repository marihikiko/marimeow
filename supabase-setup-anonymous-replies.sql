-- Run this in Supabase Dashboard -> SQL Editor.
-- Anonymous users must not be able to read or write this table directly.
-- The Edge Function uses the service role after validating sender tokens / owner key.

create table if not exists public.anonymous_messages (
  id uuid primary key default gen_random_uuid(),
  message text not null check (char_length(btrim(message)) between 1 and 1000),
  created_at timestamptz not null default now()
);

alter table public.anonymous_messages
  add column if not exists sender_token_hash text,
  add column if not exists reply text,
  add column if not exists replied_at timestamptz;

alter table public.anonymous_messages enable row level security;

-- Remove direct public API access, including the old insert-only permission.
drop policy if exists "Allow anonymous message submissions" on public.anonymous_messages;
revoke all on table public.anonymous_messages from PUBLIC, anon, authenticated;
grant usage on schema public to service_role;
grant all on table public.anonymous_messages to service_role;

-- Index used by the sender's private inbox. Existing rows are retained.
create index if not exists anonymous_messages_sender_token_hash_idx
  on public.anonymous_messages (sender_token_hash);

-- Do not create anon/authenticated SELECT, INSERT, UPDATE, or DELETE policies.
-- Existing rows from the old version have a NULL sender_token_hash. They remain
-- visible in the owner inbox, but cannot be linked back to their senders.
