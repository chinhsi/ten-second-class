-- Recovery never deletes a member or changes any response/audio records.
begin;
alter table public.ts_members add column if not exists recovery_hash text;
alter table public.ts_members add column if not exists recovery_expires_at timestamptz;

create or replace function public.ts_issue_member_recovery(
  target uuid, teacher uuid, recovery text
) returns table (code text, expires_at timestamptz)
language sql security invoker set search_path = '' as $$
  update public.ts_members m
  set recovery_hash = recovery, recovery_expires_at = now() + interval '15 minutes'
  from public.ts_classes c
  where m.id = target and c.id = m.class_id and c.status <> 'ended'
    and c.teacher_id is not distinct from teacher
    and recovery ~ '^[a-f0-9]{64}$'
  returning c.code, m.recovery_expires_at;
$$;

create or replace function public.ts_recover_member(
  classroom uuid, recovery text, new_token_hash text
) returns table (id uuid, name text, student_id text)
language sql security invoker set search_path = '' as $$
  -- One conditional UPDATE consumes the link and rotates the browser credential.
  -- Concurrent requests recheck the predicate after the row lock is acquired.
  update public.ts_members m
  set token_hash = new_token_hash, recovery_hash = null, recovery_expires_at = null
  from public.ts_classes c
  where m.class_id = classroom and c.id = m.class_id and c.status <> 'ended'
    and m.recovery_hash = recovery and m.recovery_expires_at > now()
    and recovery ~ '^[a-f0-9]{64}$' and new_token_hash ~ '^[a-f0-9]{64}$'
  returning m.id, m.name, m.student_id;
$$;
revoke all on function public.ts_issue_member_recovery(uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.ts_recover_member(uuid,text,text) from public,anon,authenticated;
grant execute on function public.ts_issue_member_recovery(uuid,uuid,text) to service_role;
grant execute on function public.ts_recover_member(uuid,text,text) to service_role;
commit;
