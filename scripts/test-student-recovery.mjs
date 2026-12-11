import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
// Reuse the installed isolated PostgreSQL test runtime; no product dependency.
const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE ||
  `${process.env.HOME}/.cache/interact-timing-tools/node_modules/@electric-sql/pglite/dist/index.js`));
const db = new PGlite();
const ids = Array.from({ length: 7 }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`);
const [teacher, otherTeacher, classroom, otherClass, legacy, member, legacyMember] = ids;
const old = "a".repeat(64), next = "b".repeat(64), link = "c".repeat(64), replacement = "d".repeat(64);
await db.exec(`
create role anon; create role authenticated; create role service_role;
create table public.ts_classes(id uuid primary key,code text,status text,teacher_id uuid);
create table public.ts_members(id uuid primary key,class_id uuid references public.ts_classes,
name text,student_id text,token_hash text unique);
create table public.ts_responses(id int,member_id uuid,result jsonb,path text);
insert into public.ts_classes values('${classroom}','CLASS','active','${teacher}'),
('${otherClass}','OTHER','active','${otherTeacher}'),('${legacy}','LEGACY','active',null);
insert into public.ts_members values('${member}','${classroom}','Test Student','TEST', '${old}'),
('${legacyMember}','${legacy}','Legacy Student','LEGACY','${"e".repeat(64)}');
insert into public.ts_responses values(1,'${member}','{"score":4,"transcript":"saved answer"}','saved.wav');
`);
await db.exec(readFileSync("supabase/migrations/20261211134229_student_recovery.sql", "utf8"));
const issue = (target = member, owner = teacher, value = link) => db.query(
  "select * from ts_issue_member_recovery($1,$2,$3)", [target, owner, value]);
const recover = (value = link, token = next, cls = classroom) => db.query(
  "select * from ts_recover_member($1,$2,$3)", [cls, value, token]);
const row = async () => (await db.query("select * from ts_members where id=$1", [member])).rows[0];
const saved = (await db.query("select * from ts_responses")).rows;
assert.equal((await issue(member, otherTeacher)).rows.length, 0, "other teacher denied");
assert.equal((await issue(member, null)).rows.length, 0, "admin is not a wildcard");
assert.equal((await issue(legacyMember, null)).rows.length, 1, "admin owns legacy classes");
assert.equal((await issue(legacyMember, teacher)).rows.length, 0);
const issued = (await issue()).rows[0];
assert.equal(issued.code, "CLASS");
assert.ok(new Date(issued.expires_at).getTime() - Date.now() > 890000);
assert.equal((await row()).token_hash, old, "issuing preserves existing browser");
assert.equal((await recover(link, next, otherClass)).rows.length, 0, "wrong class denied");
assert.equal((await recover(replacement)).rows.length, 0, "wrong secret denied");
await issue(member, teacher, replacement);
assert.equal((await recover()).rows.length, 0, "replacement invalidates earlier link");
await db.query("update ts_members set recovery_expires_at=now()-interval '1 second' where id=$1", [member]);
assert.equal((await recover(replacement)).rows.length, 0, "expiry enforced by database clock");
assert.equal((await row()).token_hash, old);
await issue();
await db.query("update ts_classes set status='ended' where id=$1", [classroom]);
assert.equal((await issue()).rows.length, 0, "ended class cannot issue");
assert.equal((await recover()).rows.length, 0, "ended class cannot redeem");
await db.query("update ts_classes set status='active' where id=$1", [classroom]);
const attempts = await Promise.all([recover(link, next), recover(link, "f".repeat(64))]);
assert.equal(attempts.reduce((n, r) => n + r.rows.length, 0), 1, "exactly one redemption wins");
assert.equal(attempts[0].rows[0].id, member, "same student, no duplicate");
assert.equal((await row()).token_hash, next, "new browser credential installed");
assert.equal((await row()).recovery_hash, null, "secret consumed");
assert.equal((await recover()).rows.length, 0, "replay denied");
assert.deepEqual((await db.query("select * from ts_responses")).rows, saved, "recordings/results preserved");
for (const role of ["anon", "authenticated"]) {
  const access = (await db.query("select has_function_privilege($1,'ts_recover_member(uuid,text,text)','EXECUTE') as redeem, has_function_privilege($1,'ts_issue_member_recovery(uuid,uuid,text)','EXECUTE') as issue", [role])).rows[0];
  assert.deepEqual(access, { redeem: false, issue: false }, `${role} cannot bypass API`);
}
assert.equal((await db.query("select has_function_privilege('service_role','ts_recover_member(uuid,text,text)','EXECUTE') as allowed")).rows[0].allowed, true);
await db.close();
console.log("Student recovery PostgreSQL checks passed: ownership, expiry, replacement, single use, preservation and RPC grants.");
