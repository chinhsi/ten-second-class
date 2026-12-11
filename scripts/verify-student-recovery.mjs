// Explicitly seeded synthetic fixture only. Never reads real teacher credentials
// or creates recordings / AI jobs. The caller seeds and cleans the exact UUIDs.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
const fixturePath = process.argv[2];
if (!fixturePath) throw Error("Pass a private synthetic fixture JSON file");
const f = JSON.parse(readFileSync(fixturePath, "utf8"));
const endpoint = "https://fdfhyekuehybjkfyatjn.supabase.co/functions/v1/ten-second";
const results = [];
async function call(action, body) {
  const r = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...body }), signal: AbortSignal.timeout(30000) });
  return { status: r.status, data: await r.json() };
}
function status(r, expected, label) { assert.equal(r.status, expected, label + ": " + JSON.stringify(r.data)); results.push(label); }
const owner = f.teacherKeyA, code = f.codeA;
status(await call("issue_member_recovery", { id: f.member, owner: "deliberately-invalid-test-code" }), 401, "invalid teacher denied");
status(await call("issue_member_recovery", { id: f.member, owner: f.teacherKeyB, classId: f.classB }), 403, "cross-teacher member recovery denied");
status(await call("recover_member", { code, token: f.newTokenA, recovery: "0".repeat(64) }), 403, "incorrect secret denied");
status(await call("recover_member", { code, token: f.newTokenA, recovery: f.expiredSecret }), 403, "expired secret denied");
const before = await call("state", { code, token: f.oldToken }); status(before, 200, "original browser works");
status(await call("join", { code, token: f.newTokenA, name: "Recovery Test Student", studentId: "RECOVERY-TEST" }), 409, "duplicate ID offers recovery without creating member");
const first = await call("issue_member_recovery", { owner, id: f.member }); status(first, 200, "teacher issues first link");
const second = await call("issue_member_recovery", { owner, id: f.member }); status(second, 200, "teacher replaces link");
assert.ok(Date.parse(second.data.expiresAt) - Date.now() > 850000);
status(await call("recover_member", { code, token: f.newTokenA, recovery: first.data.recovery }), 403, "superseded link denied");
status(await call("recover_member", { code: f.codeB, token: f.newTokenA, recovery: second.data.recovery }), 403, "wrong classroom denied");
status(await call("state", { code, token: f.oldToken }), 200, "issuing links does not revoke original browser");
const racers = await Promise.all([f.newTokenA, f.newTokenB].map(token => call("recover_member", { code, token, recovery: second.data.recovery })));
assert.deepEqual(racers.map(r => r.status).sort(), [200, 403]); results.push("two concurrent browsers: exactly one restores");
f.restoredToken = racers[0].status === 200 ? f.newTokenA : f.newTokenB;
const loserToken = racers[0].status === 200 ? f.newTokenB : f.newTokenA;
assert.equal(racers.find(r => r.status === 200).data.id, f.member);
status(await call("recover_member", { code, token: loserToken, recovery: second.data.recovery }), 403, "replay on other browser denied");
status(await call("recover_member", { code, token: f.restoredToken, recovery: second.data.recovery }), 200, "same browser can retry after a lost response");
const old = await call("state", { code, token: f.oldToken }); status(old, 401, "original browser revoked after restore"); assert.equal(old.data.code, "REJOIN");
const after = await call("state", { code, token: f.restoredToken }); status(after, 200, "restored browser reads existing state");
assert.deepEqual(after.data.responses, before.data.responses); results.push("saved response IDs and complete results unchanged");
const dashboard = await call("dashboard", { owner, classId: f.classA }); status(dashboard, 200, "teacher dashboard remains available");
assert.equal(dashboard.data.members.length, 2); assert.equal(dashboard.data.responses[0].id, f.response);
assert.equal(dashboard.data.responses[0].result.transcript, "Previously saved answer for recovery verification");
assert.equal(dashboard.data.members.some(m => "token_hash" in m || "recovery_hash" in m), false);
results.push("member count unchanged and secrets excluded from dashboard");
writeFileSync(fixturePath, JSON.stringify(f), { mode: 0o600 });
writeFileSync(new URL("../reviews/student-recovery-20261211/live-checks.json", import.meta.url), JSON.stringify({ completedAt: new Date().toISOString(), passed: results }, null, 2));
console.log(`${results.length} live recovery checks passed; synthetic fixtures only, no audio or AI calls.`);
