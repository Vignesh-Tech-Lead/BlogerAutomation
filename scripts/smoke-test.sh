#!/usr/bin/env bash
# BlogFlow smoke test — exercises auth, the recycle engine, admin, API keys, MCP.
#
#   npm run dev            # in another terminal (API on :4000, Vite on :5173)
#   npm run smoke
#
# Safe against a production-shaped database: every run creates its own throwaway
# account (tester+<stamp>@blogflow.test) and cleans up after itself. It never
# touches existing accounts and asserts that no demo/seed data exists.
B=${B:-http://localhost:4000/api}
export DATABASE_URL=${DATABASE_URL:-"postgres://postgres@/postgres?host=/tmp/pgdata"}
STAMP=$(date +%s)
TEST_EMAIL="tester+$STAMP@blogflow.test"
TEST_PASS="Strong#Pass2026"
J='content-type: application/json'
pass=0; fail=0
check() { # name, expected, actual
  if [ "$2" = "$3" ]; then echo "  PASS  $1"; pass=$((pass+1)); else echo "  FAIL  $1 (expected $2, got $3)"; fail=$((fail+1)); fi
}
jget() { node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{const j=JSON.parse(d);console.log(eval(process.argv[1]))}catch(e){console.log('__err__')}})" "$1"; }

echo "== 1. Production hygiene: no seeded demo account"
DEMO=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/auth/login -H "$J" -d '{"email":"demo@blogflow.app","password":"BlogFlow@2026"}')
check "demo@blogflow.app cannot sign in" 401 "$DEMO"

echo "== 2. Public signup policy is served without auth"
POL=$(curl -s $B/auth/policy)
check "policy min_length exposed" 12 "$(echo "$POL" | jget 'j.policy.min_length')"
check "policy has 4+ rule checks" true "$(echo "$POL" | jget 'j.checks.length >= 4')"

echo "== 3. Weak password rejected by the backend"
WEAK=$(curl -s -o /tmp/w.json -w "%{http_code}" -X POST $B/auth/register -H "$J" -d '{"name":"Test User","email":"weak@test.dev","password":"abc"}')
check "weak password rejected" 400 "$WEAK"

echo "== 4. Register a real account (own workspace)"
GOOD=$(curl -s -c /tmp/u.txt -o /tmp/g.json -w "%{http_code}" -X POST $B/auth/register -H "$J" \
  -d "{\"name\":\"Test User\",\"email\":\"$TEST_EMAIL\",\"password\":\"$TEST_PASS\"}")
check "valid registration" 201 "$GOOD"
NEWROLE=$(cat /tmp/g.json | jget 'j.user.role')
echo "  role of the new account: $NEWROLE"

echo "== 5. Duplicate email rejected / wrong password rejected"
DUP=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/auth/register -H "$J" -d "{\"name\":\"Test User\",\"email\":\"$TEST_EMAIL\",\"password\":\"$TEST_PASS\"}")
check "duplicate email rejected" 409 "$DUP"
BAD=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/auth/login -H "$J" -d "{\"email\":\"$TEST_EMAIL\",\"password\":\"wrong\"}")
check "wrong password rejected" 401 "$BAD"

echo "== 6. Fresh workspace is genuinely empty (no seed data)"
EMPTY=$(curl -s -b /tmp/u.txt $B/overview | jget 'j.stats.posts === 0 && j.recentPosts.length === 0 && j.activity.filter(a=>a.kind!=="account"&&a.kind!=="login").length === 0')
check "new workspace has zero posts and no fabricated activity" true "$EMPTY"

echo "== 7. Create + publish a post; recycle date = publish + period"
NEW=$(curl -s -b /tmp/u.txt -X POST $B/posts -H "$J" -d '{"title":"Recycle engine test post","content":"Body copy for the recycle engine test.","category":"Automation","tags":["test"]}')
PID=$(echo "$NEW" | jget 'j.post.id')
check "post created as draft" draft "$(echo "$NEW" | jget 'j.post.status')"
PUB=$(curl -s -b /tmp/u.txt -X POST $B/posts/$PID/publish)
DELTA=$(curl -s -b /tmp/u.txt $B/posts/$PID | jget 'Math.round((new Date(j.post.unpublish_at)-new Date(j.post.published_at))/86400000)')
check "recycle date is 30 days out" 30 "$DELTA"
LEFT=$(curl -s -b /tmp/u.txt $B/posts/$PID | jget 'j.post.days_left')
check "days_left counts 30 days remaining" 30 "$LEFT"

echo "== 8. Change recycle period to 5 days -> live post re-stamped"
SAVE=$(curl -s -b /tmp/u.txt -X PUT $B/settings/api -H "$J" -d '{"recycle_period_days":5,"auto_recycle_enabled":true,"grace_period_days":2}')
check "one live post restamped" 1 "$(echo "$SAVE" | jget 'j.restamped')"
check "post re-stamped to 5 days" 5 "$(curl -s -b /tmp/u.txt $B/posts/$PID | jget 'Math.round((new Date(j.post.unpublish_at)-new Date(j.post.published_at))/86400000)')"

echo "== 9. Invalid recycle period rejected"
BADP=$(curl -s -o /dev/null -w "%{http_code}" -b /tmp/u.txt -X PUT $B/settings/api -H "$J" -d '{"recycle_period_days":900}')
check "period 900 rejected" 400 "$BADP"

echo "== 10. Sweep removes a post whose period has elapsed"
node scripts/backdate-post.mjs "$PID" 3 > /dev/null
SW=$(curl -s -b /tmp/u.txt $B/overview | jget '(j.sweep?.recycled||[]).map(r=>r.title).join("|")')
check "sweep recycled the overdue post" "Recycle engine test post" "$SW"
check "post status now recycled" recycled "$(curl -s -b /tmp/u.txt $B/posts/$PID | jget 'j.post.status')"

echo "== 11. Restore recycled post"
check "restore -> draft" draft "$(curl -s -b /tmp/u.txt -X POST $B/posts/$PID/restore | jget 'j.post.status')"

echo "== 12. API keys: create, authenticate, rotate, revoke"
KC=$(curl -s -b /tmp/u.txt -X POST $B/settings/api-keys -H "$J" -d '{"name":"Test key","scopes":["posts:read"]}')
KSEC=$(echo "$KC" | jget 'j.secret')
KID=$(echo "$KC" | jget 'j.key.id')
check "api key authenticates" 200 "$(curl -s -o /dev/null -w "%{http_code}" -H "x-api-key: $KSEC" $B/posts)"
ROT=$(curl -s -b /tmp/u.txt -X POST $B/settings/api-keys/$KID/rotate | jget 'j.secret')
check "old secret invalid after rotation" 401 "$(curl -s -o /dev/null -w "%{http_code}" -H "x-api-key: $KSEC" $B/posts)"
check "new secret works" 200 "$(curl -s -o /dev/null -w "%{http_code}" -H "x-api-key: $ROT" $B/posts)"
curl -s -b /tmp/u.txt -X DELETE $B/settings/api-keys/$KID > /dev/null
check "revoked key rejected" 401 "$(curl -s -o /dev/null -w "%{http_code}" -H "x-api-key: $ROT" $B/posts)"

echo "== 13. Per-user password policy + backend enforcement"
curl -s -b /tmp/u.txt -X PUT $B/auth/password-policy -H "$J" -d '{"min_length":8,"require_upper":false,"require_lower":true,"require_number":false,"require_symbol":false,"expiry_days":60}' -o /dev/null
check "loose policy accepts 'abcdefgh'" true "$(curl -s -b /tmp/u.txt -X POST $B/auth/password-policy/preview -H "$J" -d '{"password":"abcdefgh"}' | jget 'j.valid')"
check "min_length 5 rejected" 400 "$(curl -s -o /dev/null -w "%{http_code}" -b /tmp/u.txt -X PUT $B/auth/password-policy -H "$J" -d '{"min_length":5,"require_upper":true,"require_lower":true,"require_number":true,"require_symbol":true,"expiry_days":60}')"
curl -s -b /tmp/u.txt -X PUT $B/auth/password-policy -H "$J" -d '{"min_length":12,"require_upper":true,"require_lower":true,"require_number":true,"require_symbol":true,"expiry_days":90}' -o /dev/null
check "strict policy rejects 'abcdefgh'" false "$(curl -s -b /tmp/u.txt -X POST $B/auth/password-policy/preview -H "$J" -d '{"password":"abcdefgh"}' | jget 'j.valid')"
check "change-password enforces policy" 400 "$(curl -s -o /dev/null -w "%{http_code}" -b /tmp/u.txt -X POST $B/auth/change-password -H "$J" -d "{\"currentPassword\":\"$TEST_PASS\",\"newPassword\":\"weak\"}")"

echo "== 14. MCP register / ping / delete"
MC=$(curl -s -b /tmp/u.txt -X POST $B/settings/mcp -H "$J" -d '{"name":"Test server","endpoint":"https://mcp.test/sse","transport":"sse","tools":"ping"}' | jget 'j.server.id')
check "mcp ping" ok "$(curl -s -b /tmp/u.txt -X POST $B/settings/mcp/$MC/ping | jget 'j.server.last_ping_at?"ok":"bad"')"
curl -s -b /tmp/u.txt -X DELETE $B/settings/mcp/$MC > /dev/null

echo "== 15. Linked app connect/disconnect"
LA=$(curl -s -b /tmp/u.txt -X POST $B/linked-apps -H "$J" -d '{"platform":"Substack","account":"test.substack.com"}' | jget 'j.app.id')
check "linked app created" found "$(curl -s -b /tmp/u.txt $B/linked-apps | jget 'j.apps.some(a=>a.platform==="Substack")?"found":"missing"')"
curl -s -b /tmp/u.txt -X DELETE $B/linked-apps/$LA > /dev/null

echo "== 16. Admin surface behaves by role"
if [ "$NEWROLE" = "admin" ]; then
  # Brand-new database: the very first account owns the workspace.
  check "first account was promoted to admin" 200 "$(curl -s -o /dev/null -w "%{http_code}" -b /tmp/u.txt $B/admin/users)"
else
  check "admin route rejects a non-admin" 403 "$(curl -s -o /dev/null -w "%{http_code}" -b /tmp/u.txt $B/admin/users)"
fi
check "admin route rejects anonymous" 401 "$(curl -s -o /dev/null -w "%{http_code}" $B/admin/policy)"

echo "== 17. Auth required on protected routes"
check "overview requires auth" 401 "$(curl -s -o /dev/null -w "%{http_code}" $B/overview)"

echo "== 18. Clean up the throwaway account"
CLEAN=$(node -e "
import('./server/src/db.js').then(async ({sql}) => {
  await sql\`DELETE FROM users WHERE email = \${'$TEST_EMAIL'}\`;
  await sql.end({timeout: 3});
  console.log('ok');
});" 2>/dev/null || echo "skip")
if [ "$CLEAN" = "ok" ]; then echo "  PASS  test account removed"; pass=$((pass+1)); else echo "  SKIP  test account removed (no direct DB access)"; fi

echo
echo "RESULT: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
