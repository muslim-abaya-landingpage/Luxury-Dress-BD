-- Live support: bad-word filter. Additive only.
--   * support_bad_words: the word list (Bangla, Banglish, English). Agents read, add and remove words
--     from the inbox ("শব্দ তালিকা"). A short starting list is seeded; the owner edits it.
--   * A customer message containing a listed word (as a whole word or phrase) marks the chat
--     needs_review = true. The message is still delivered; nobody is blocked automatically.
--   * Flagged chats send no Telegram team alert (telegram-support notifyTeam) and make no sound in the
--     inbox. An agent clears the flag with support_agent_clear_review.

alter table public.support_conversations
  add column if not exists needs_review boolean not null default false,
  add column if not exists review_reason text,
  add column if not exists flagged_at timestamptz;

create table if not exists public.support_bad_words (
  id uuid primary key default gen_random_uuid(),
  word text not null check (length(trim(word)) between 2 and 60),
  created_by text,
  created_at timestamptz not null default now()
);
create unique index if not exists support_bad_words_word_uidx on public.support_bad_words (lower(trim(word)));

alter table public.support_bad_words enable row level security;
revoke all on table public.support_bad_words from public, anon, authenticated;
grant select, insert, delete on table public.support_bad_words to authenticated;
grant all on table public.support_bad_words to service_role;

drop policy if exists support_bad_words_read_agent on public.support_bad_words;
create policy support_bad_words_read_agent on public.support_bad_words
  for select to authenticated using ((select private.is_support_agent()));
drop policy if exists support_bad_words_insert_agent on public.support_bad_words;
create policy support_bad_words_insert_agent on public.support_bad_words
  for insert to authenticated with check ((select private.is_support_agent()));
drop policy if exists support_bad_words_delete_agent on public.support_bad_words;
create policy support_bad_words_delete_agent on public.support_bad_words
  for delete to authenticated using ((select private.is_support_agent()));

-- Unicode NFC (so য় typed two ways matches), lower case, punctuation and symbols to spaces, single spaces, padded: " word word ".
create or replace function private.support_normalize_text(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select ' ' || trim(regexp_replace(regexp_replace(lower(normalize(coalesce(p, ''), NFC)),
           '[^[:alnum:]ঀ-৿]+', ' ', 'g'), '\s+', ' ', 'g')) || ' ';
$$;
revoke all on function private.support_normalize_text(text) from public, anon, authenticated;

-- First listed word found in the text (whole word / phrase), or null.
create or replace function private.support_first_bad_word(p_body text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select w.word
    from public.support_bad_words w
   where position(private.support_normalize_text(w.word) in private.support_normalize_text(p_body)) > 0
   order by length(w.word) desc
   limit 1;
$$;
revoke all on function private.support_first_bad_word(text) from public, anon, authenticated;

create or replace function private.flag_support_bad_words()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_word text;
begin
  if new.sender_role <> 'customer' then
    return new;
  end if;
  v_word := private.support_first_bad_word(new.body);
  if v_word is not null then
    update public.support_conversations
       set needs_review = true,
           review_reason = left('খারাপ শব্দ: ' || v_word, 120),
           flagged_at = now()
     where id = new.conversation_id and needs_review = false;
  end if;
  return new;
end;
$$;
revoke all on function private.flag_support_bad_words() from public, anon, authenticated;

-- AFTER INSERT: runs only for messages that were actually saved (blocks and rate limits come first).
drop trigger if exists support_message_bad_words on public.support_messages;
create trigger support_message_bad_words
after insert on public.support_messages
for each row execute function private.flag_support_bad_words();

create or replace function public.support_agent_clear_review(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not (select private.is_support_agent()) then
    raise exception 'Active support agent required' using errcode = '42501';
  end if;
  update public.support_conversations
     set needs_review = false, review_reason = null, flagged_at = null
   where id = p_conversation_id;
  if not found then
    raise exception 'Conversation not found' using errcode = 'P0002';
  end if;
end;
$$;
revoke all on function public.support_agent_clear_review(uuid) from public, anon;
grant execute on function public.support_agent_clear_review(uuid) to authenticated;

-- Starting list (the owner adds or removes words in the inbox). Whole words only, so ordinary
-- words that merely contain these letters are not flagged.
insert into public.support_bad_words (word, created_by) values
  ('মাগি', 'starter'), ('মাগী', 'starter'), ('খানকি', 'starter'), ('খানকির', 'starter'), ('চুদি', 'starter'),
  ('চোদা', 'starter'), ('চুদা', 'starter'), ('চোদ', 'starter'), ('বোকাচোদা', 'starter'), ('মাদারচোদ', 'starter'),
  ('চুতমারানি', 'starter'), ('হারামজাদা', 'starter'), ('হারামজাদি', 'starter'), ('হারামি', 'starter'),
  ('শুয়োরের বাচ্চা', 'starter'), ('কুত্তার বাচ্চা', 'starter'), ('বাল', 'starter'), ('বালের', 'starter'),
  ('magi', 'starter'), ('khanki', 'starter'), ('khankir', 'starter'), ('chudi', 'starter'), ('choda', 'starter'),
  ('chuda', 'starter'), ('chod', 'starter'), ('bokachoda', 'starter'), ('madarchod', 'starter'),
  ('haramjada', 'starter'), ('haramzada', 'starter'), ('harami', 'starter'), ('kuttar baccha', 'starter'),
  ('shuorer baccha', 'starter'), ('baler', 'starter'),
  ('fuck', 'starter'), ('fucking', 'starter'), ('fucker', 'starter'), ('motherfucker', 'starter'),
  ('bitch', 'starter'), ('bastard', 'starter'), ('asshole', 'starter'), ('slut', 'starter'), ('whore', 'starter')
on conflict do nothing;
