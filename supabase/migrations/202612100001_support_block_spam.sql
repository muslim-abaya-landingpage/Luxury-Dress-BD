-- Live support: block abusive visitors, a Spam folder, and a block list.
-- Additive only: existing chats and messages are not changed.
--   * support_conversations.is_spam: the chat leaves the normal lists and alerts (Spam filter shows it).
--   * support_blocks: one row per blocked website visitor (anonymous user id) or Telegram chat.
--     A blocked website visitor cannot open a new chat or send a message (SUPPORT_BLOCKED);
--     a blocked Telegram chat is ignored by the telegram-support function and cannot be reopened.
--   * Agents block / unblock / mark spam only through the RPCs below (agent check inside each).

alter table public.support_conversations
  add column if not exists is_spam boolean not null default false,
  add column if not exists spam_marked_at timestamptz;

create index if not exists support_conversations_spam_activity_idx
  on public.support_conversations (is_spam, last_message_at desc);

create table if not exists public.support_blocks (
  id uuid primary key default gen_random_uuid(),
  visitor_id uuid references auth.users(id) on delete cascade,
  telegram_chat_id bigint,
  conversation_id uuid references public.support_conversations(id) on delete set null,
  display_name text check (display_name is null or length(display_name) <= 120),
  reason text check (reason is null or length(reason) <= 300),
  blocked_by text not null,
  created_at timestamptz not null default now(),
  constraint support_blocks_one_target check ((visitor_id is not null) <> (telegram_chat_id is not null))
);
create unique index if not exists support_blocks_visitor_uidx on public.support_blocks (visitor_id) where visitor_id is not null;
create unique index if not exists support_blocks_telegram_uidx on public.support_blocks (telegram_chat_id) where telegram_chat_id is not null;

alter table public.support_blocks enable row level security;
revoke all on table public.support_blocks from public, anon, authenticated;
grant select on table public.support_blocks to authenticated;
grant all on table public.support_blocks to service_role;

drop policy if exists support_blocks_read_agent on public.support_blocks;
create policy support_blocks_read_agent
  on public.support_blocks for select to authenticated
  using ((select private.is_support_agent()));

create or replace function private.support_is_blocked(p_visitor uuid, p_telegram bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.support_blocks b
     where (p_visitor is not null and b.visitor_id = p_visitor)
        or (p_telegram is not null and b.telegram_chat_id = p_telegram)
  );
$$;
revoke all on function private.support_is_blocked(uuid, bigint) from public, anon, authenticated;

-- New chat from a blocked visitor: refused. Reopening a blocked chat (e.g. the Telegram bot on a new
-- message) keeps it closed; an agent can still change the status by hand.
create or replace function private.enforce_support_conversation_block()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if private.support_is_blocked(new.visitor_id, new.telegram_chat_id) then
      raise exception 'SUPPORT_BLOCKED' using errcode = 'P0001';
    end if;
  elsif new.status is distinct from old.status and old.status = 'closed' and new.status <> 'closed'
        and not (select private.is_support_agent())
        and private.support_is_blocked(new.visitor_id, new.telegram_chat_id) then
    new.status := 'closed';
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_support_conversation_block() from public, anon, authenticated;

drop trigger if exists support_conversation_block on public.support_conversations;
create trigger support_conversation_block
before insert or update of status on public.support_conversations
for each row execute function private.enforce_support_conversation_block();

-- Customer message in a blocked visitor's chat: refused (agents can still write).
create or replace function private.enforce_support_message_block()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_visitor uuid;
  v_telegram bigint;
begin
  if new.sender_role <> 'customer' then
    return new;
  end if;
  select c.visitor_id, c.telegram_chat_id into v_visitor, v_telegram
    from public.support_conversations c where c.id = new.conversation_id;
  if private.support_is_blocked(v_visitor, v_telegram) then
    raise exception 'SUPPORT_BLOCKED' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_support_message_block() from public, anon, authenticated;

drop trigger if exists support_message_block on public.support_messages;
create trigger support_message_block
before insert on public.support_messages
for each row execute function private.enforce_support_message_block();

-- Agent actions ---------------------------------------------------------------

create or replace function public.support_agent_set_spam(p_conversation_id uuid, p_spam boolean)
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
     set is_spam = coalesce(p_spam, false),
         spam_marked_at = case when coalesce(p_spam, false) then now() else null end
   where id = p_conversation_id;
  if not found then
    raise exception 'Conversation not found' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.support_agent_block_conversation(p_conversation_id uuid, p_reason text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conv public.support_conversations%rowtype;
  v_id uuid;
  v_agent text := lower(coalesce((select auth.jwt() ->> 'email'), ''));
  v_name text;
begin
  if (select auth.uid()) is null or not (select private.is_support_agent()) then
    raise exception 'Active support agent required' using errcode = '42501';
  end if;
  select * into v_conv from public.support_conversations where id = p_conversation_id for update;
  if not found then
    raise exception 'Conversation not found' using errcode = 'P0002';
  end if;
  v_name := left(nullif(concat_ws(' · ', v_conv.customer_name, v_conv.customer_phone), ''), 120);
  select b.id into v_id from public.support_blocks b
   where (v_conv.visitor_id is not null and b.visitor_id = v_conv.visitor_id)
      or (v_conv.telegram_chat_id is not null and b.telegram_chat_id = v_conv.telegram_chat_id)
   limit 1;
  if v_id is null then
    insert into public.support_blocks (visitor_id, telegram_chat_id, conversation_id, display_name, reason, blocked_by)
    values (v_conv.visitor_id, v_conv.telegram_chat_id, v_conv.id, v_name,
            left(nullif(trim(coalesce(p_reason, '')), ''), 300), v_agent)
    returning id into v_id;
  end if;
  update public.support_conversations
     set is_spam = true, spam_marked_at = coalesce(spam_marked_at, now()), status = 'closed'
   where id = v_conv.id;
  return v_id;
end;
$$;

create or replace function public.support_agent_unblock(p_block_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not (select private.is_support_agent()) then
    raise exception 'Active support agent required' using errcode = '42501';
  end if;
  delete from public.support_blocks where id = p_block_id;
  if not found then
    raise exception 'Block not found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.support_agent_set_spam(uuid, boolean) from public, anon;
revoke all on function public.support_agent_block_conversation(uuid, text) from public, anon;
revoke all on function public.support_agent_unblock(uuid) from public, anon;
grant execute on function public.support_agent_set_spam(uuid, boolean) to authenticated;
grant execute on function public.support_agent_block_conversation(uuid, text) to authenticated;
grant execute on function public.support_agent_unblock(uuid) to authenticated;
