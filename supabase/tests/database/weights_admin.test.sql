-- Weights admin rules (S-04): value range, column grant, history trigger, atomic save RPC. Each assertion names one rule.
-- Roles are simulated like PostgREST does: SET ROLE plus request.jwt.claims, which auth.jwt() reads.
-- History starts empty and only the admin RPC writes to it until the no-JWT and CHECK sections at the end,
-- so earlier assertions can count rows exactly. The file rolls back, so changed weights never leak.
begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

-- Admin: column grant and atomic save
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","app_metadata":{"role":"admin"}}';

select throws_ok($$ update public.scoring_weights set key = 'x' where key = 'major' $$, '42501', null,
  'admin: updating key denied by column grant');

select lives_ok($$ select public.update_scoring_weights(1, 5, 12, 15, 3, 1) $$,
  'admin rpc: saves six weights');
select results_eq(
  $$ select key, old_value, new_value, account from public.scoring_weight_changes $$,
  $$ values ('major'::text, 10.0::numeric, 12::numeric, 'admin'::text) $$,
  'admin rpc: one changed value writes exactly one history row with key, old, new and role');
select is((select value from public.scoring_weights where key = 'major'), 12::numeric,
  'admin rpc: changed value is saved');

select lives_ok($$ select public.update_scoring_weights(1, 5, 12, 15, 3, 1) $$,
  'admin rpc: unchanged values succeed');
select is((select count(*) from public.scoring_weight_changes), 1::bigint,
  'admin rpc: unchanged values write no history');

select throws_ok($$ select public.update_scoring_weights(2, 6, 13, 1000.01, 4, 2) $$, '23514', null,
  'admin rpc: one out-of-range value rejects the whole call');
select results_eq(
  $$ select key, value from public.scoring_weights order by key $$,
  $$ values ('critical'::text, 15.0::numeric), ('customer', 3.0), ('major', 12.0),
            ('minor', 5.0), ('service', 1.0), ('warning', 1.0) $$,
  'admin rpc: out-of-range call leaves all six weights unchanged');

-- Admin: reads history, cannot write it
select is((select count(*) from public.scoring_weight_changes), 1::bigint,
  'admin: can select history');
select throws_ok(
  $$ insert into public.scoring_weight_changes (key, old_value, new_value, account)
     values ('major', 1, 2, 'admin') $$,
  '42501', null, 'admin: insert into history denied');

-- History is append-only for everyone who signs in, the admin included
select throws_ok($$ update public.scoring_weight_changes set new_value = 1 $$, '42501', null,
  'admin: update of history denied');
select throws_ok($$ delete from public.scoring_weight_changes $$, '42501', null,
  'admin: delete of history denied');

-- Operator: no history, no writes, no save
set local request.jwt.claims = '{"role":"authenticated","app_metadata":{"role":"operator"}}';

select is_empty($$ select * from public.scoring_weight_changes $$, 'operator: history sees nothing');
select throws_ok(
  $$ insert into public.scoring_weight_changes (key, old_value, new_value, account)
     values ('major', 1, 2, 'operator') $$,
  '42501', null, 'operator: insert into history denied');
select throws_ok($$ select public.update_scoring_weights(2, 6, 13, 16, 4, 2) $$, '42501', null,
  'operator rpc: denied');
select results_eq(
  $$ select key, value from public.scoring_weights order by key $$,
  $$ values ('critical'::text, 15.0::numeric), ('customer', 3.0), ('major', 12.0),
            ('minor', 5.0), ('service', 1.0), ('warning', 1.0) $$,
  'operator rpc: changes nothing');

select throws_ok($$ update public.scoring_weight_changes set new_value = 1 $$, '42501', null,
  'operator: update of history denied');
select throws_ok($$ delete from public.scoring_weight_changes $$, '42501', null,
  'operator: delete of history denied');

-- user_metadata is writable by its own user, so a role claimed there must grant nothing
set local request.jwt.claims =
  '{"role":"authenticated","app_metadata":{"role":"operator"},"user_metadata":{"role":"admin"}}';
select throws_ok($$ select public.update_scoring_weights(2, 6, 13, 16, 4, 2) $$, '42501', null,
  'operator claiming admin in user_metadata: rpc denied');
select is_empty($$ select * from public.scoring_weight_changes $$,
  'operator claiming admin in user_metadata: history sees nothing');

-- Anon: no privileges at all
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';

select throws_ok($$ select public.update_scoring_weights(2, 6, 13, 16, 4, 2) $$, '42501', null,
  'anon rpc: denied');
select throws_ok($$ select * from public.scoring_weight_changes $$, '42501', null,
  'anon: history select denied');
-- The anon rpc call above would also fail on the function's own role check, so pin the EXECUTE revokes directly.
select ok(
  not has_function_privilege('anon', 'public.update_scoring_weights(numeric,numeric,numeric,numeric,numeric,numeric)', 'execute'),
  'anon: execute on update_scoring_weights revoked');
select ok(
  not has_function_privilege('authenticated', 'public.log_scoring_weight_change()', 'execute'),
  'authenticated: execute on the history trigger function revoked');

-- Signed in without a role claim: fails closed
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated"}';

select throws_ok($$ select public.update_scoring_weights(2, 6, 13, 16, 4, 2) $$, '42501', null,
  'no role: rpc denied');
select is_empty($$ select * from public.scoring_weight_changes $$, 'no role: history sees nothing');

-- Superuser view: the denied calls above wrote no history
reset role;
select is((select count(*) from public.scoring_weight_changes), 1::bigint,
  'denied rpc calls write no history');

-- No JWT (Studio SQL editor, service role, data-fix migration): still recorded, as the database role
set local request.jwt.claims = '';
update public.scoring_weights set value = 9 where key = 'warning';
-- current_user is type name (collation "C"), so compare with an explicit COLLATE; results_eq would fail on the mix.
select ok(
  (select account from public.scoring_weight_changes where key = 'warning') = (current_user::text collate "default"),
  'no jwt: update succeeds and history records the database role as account');
update public.scoring_weights set value = 1.0 where key = 'warning';

-- Value range CHECK (superuser, so only the constraint can reject). Restore instead of a savepoint.
select throws_ok($$ update public.scoring_weights set value = -1 where key = 'minor' $$, '23514', null,
  'check: negative value rejected');
select throws_ok($$ update public.scoring_weights set value = 1000.01 where key = 'minor' $$, '23514', null,
  'check: value above 1000 rejected');
select throws_ok($$ update public.scoring_weights set value = 'NaN' where key = 'minor' $$, '23514', null,
  'check: NaN rejected');
select throws_ok($$ update public.scoring_weights set value = 'Infinity' where key = 'minor' $$, '23514', null,
  'check: Infinity rejected');
select throws_ok($$ update public.scoring_weights set value = 1.234 where key = 'minor' $$, '23514', null,
  'check: more than two decimals rejected');
select lives_ok($$ update public.scoring_weights set value = 0 where key = 'minor' $$,
  'check: zero accepted');
select lives_ok($$ update public.scoring_weights set value = 1000 where key = 'minor' $$,
  'check: 1000 accepted');
select lives_ok($$ update public.scoring_weights set value = 2.5 where key = 'minor' $$,
  'check: two-decimal value accepted');
update public.scoring_weights set value = 5.0 where key = 'minor';

-- A missing weight row must fail the save, not silently write fewer than six (superuser removes it; file rolls back).
delete from public.scoring_weights where key = 'service';
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","app_metadata":{"role":"admin"}}';
select throws_ok($$ select public.update_scoring_weights(1, 5, 12, 15, 3, 1) $$, 'P0001', null,
  'admin rpc: fewer than six weight rows fails the save');
reset role;

select * from finish();
rollback;
