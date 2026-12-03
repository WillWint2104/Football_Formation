-- Deterministic presentation revision conflicts use HTTP 409 without a serialization retry.
-- Preserve the existing function owner, ACL, and transactional behavior.
begin;

create or replace function public.save_presentation(p_organization_id text, p_actor uuid, p_expected_revision bigint, p_payload jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_current bigint; v_id text;
begin
  -- Lock membership against revocation for the entire write, matching coaching persistence.
  perform 1 from public.organization_memberships where organization_id=p_organization_id and user_id=p_actor and active for share;
  if not found then raise exception 'Organization unavailable' using errcode='42501'; end if;
  v_id := p_payload->>'id';
  if p_expected_revision is null or p_expected_revision < 0 or p_expected_revision >= 9007199254740991
    or jsonb_typeof(p_payload) is distinct from 'object'
    or v_id is null or v_id !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$'
    or p_payload->>'organizationId' is distinct from p_organization_id
    or p_payload->>'schemaVersion' is distinct from '1.0'
    or p_payload->>'revision' is distinct from (p_expected_revision+1)::text
    or jsonb_typeof(p_payload->'blocks') is distinct from 'array'
    or octet_length(p_payload::text)>3145728 then
    raise exception 'Invalid presentation' using errcode='22023';
  end if;
  insert into public.presentation_heads(organization_id,id) values (p_organization_id,v_id) on conflict do nothing;
  select current_revision into v_current from public.presentation_heads where organization_id=p_organization_id and id=v_id for update;
  if v_current <> p_expected_revision then raise exception 'Presentation changed' using errcode='PT409'; end if;
  insert into public.presentation_revisions(organization_id,id,revision,payload) values (p_organization_id,v_id,v_current+1,p_payload);
  update public.presentation_heads set current_revision=v_current+1 where organization_id=p_organization_id and id=v_id;
  return v_current+1;
end $$;

commit;
