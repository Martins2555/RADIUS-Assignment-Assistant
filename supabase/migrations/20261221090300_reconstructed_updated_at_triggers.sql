-- ============================================================================
-- RECONSTRUCTED / UNVERIFIED — DO NOT RUN AGAINST PRODUCTION WITHOUT REVIEW
-- ----------------------------------------------------------------------------
-- Inferred behaviour: src/App.jsx orders conversations by `updated_at desc`
-- (src/App.jsx loadConversations) and sorts new chats to the top, but client code
-- never writes `updated_at` itself when inserting messages. That strongly implies
-- the live database maintains `conversations.updated_at` via a database trigger
-- (or equivalent SQL not in this repo). Below is a clean reference implementation
-- for fresh/staging databases; verify whether the live DB already has such a trigger
-- before applying anywhere shared.
-- ============================================================================

create or replace function public.set_updated_at_timestamp()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists radius_conversations_touch_updated_at on public.conversations;
create trigger radius_conversations_touch_updated_at
  before update on public.conversations
  for each row
  execute function public.set_updated_at_timestamp();

create or replace function public.touch_parent_conversation_timestamp()
returns trigger
language plpgsql
as $$
begin
  update public.conversations
     set updated_at = now()
   where id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists radius_messages_touch_conversation_updated_at on public.messages;
create trigger radius_messages_touch_conversation_updated_at
  after insert on public.messages
  for each row
  execute function public.touch_parent_conversation_timestamp();
