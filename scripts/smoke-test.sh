#!/usr/bin/env bash
# BlogFlow smoke test — exercises auth, the recycle engine, API keys, policy and MCP.
# Usage: npm run dev  (in another terminal) then:  bash scripts/smoke-test.sh
B=${B:-http://localhost:4000/api}
export DATABASE_URL=${DATABASE_URL:-"postgres://postgres@/postgres?host=/tmp/pgdata"}
STAMP=$(date +%s)
TEST_EMAIL="tester+$STAMP@blogflow.dev"
J='content-type: application/json'
pass=0; fail=0
check() { # name, expected, actual
  if [ "$2" = "$3" ]; then echo "  PASS  $1"; pass=$((pass+1)); else echo "  FAIL  $1 (expected $2, got $3)"; fail=$((fail+1)); fi
}

echo "== 1. Register with a weak password (server-side policy enforcement)"
WEAK=$(curl -s -o /tmp/w.json -w "%{http_code}" -X POST $B/auth/register -H "$J" -d '{"name":"Test User","email":"weak@test.dev","password":"abc"}')
check "weak password rejected" 400 "$WEAK"
grep -o '"error":"[^"]*"' /tmp/w.json | head -1

echo "== 2. Register a valid account"
GOOD=$(curl -s -c /tmp/u.txt -o /tmp/g.json -w "%{http_code}" -X POST $B/auth/register -H "$J" -d "{\"name\":\"Test User\",\"email\":\"$TEST_EMAIL\",\"password\":\"Strong#Pass2026\"}")
check "valid registration" 201 "$GOOD"

echo "== 3. Duplicate email rejected"
DUP=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/auth/register -H "$J" -d "{\"name\":\"Test User\",\"email\":\"$TEST_EMAIL\",\"password\":\"Strong#Pass2026\"}")
check "duplicate email rejected" 409 "$DUP"

echo "== 4. Bad login rejected"
BAD=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/auth/login -H "$J" -d "{\"email\":\"$TEST_EMAIL\",\"password\":\"wrong\"}")
check "wrong password rejected" 401 "$BAD"

echo "== 5. Demo login + overview"
curl -s -c /tmp/d.txt -o /dev/null -X POST $B/auth/login -H "$J" -d '{"email":"demo@blogflow.app","password":"BlogFlow@2026"}'
# start from a known policy so repeated runs agree
curl -s -b /tmp/d.txt -X PUT $B/settings/api -H "$J" -d '{"recycle_period_days":30,"auto_recycle_enabled":true,"grace_period_days":3}' -o /dev/null
OV=$(curl -s -b /tmp/d.txt $B/overview | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const j=JSON.parse(d);console.log(j.stats.posts>0?'ok':'bad')})")
check "overview returns stats" ok "$OV"

echo "== 6. Create + publish a post; recycle date = publish + period"
NEW=$(curl -s -b /tmp/d.txt -X POST $B/posts -H "$J" -d '{"title":"Recycle engine test post","content":"Body copy for the recycle engine test.","category":"Automation","tags":["test"]}')
PID=$(echo "$NEW" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).post.id))")
check "post created" "draft" "$(echo "$NEW" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).post.status))")"
PUB=$(curl -s -b /tmp/d.txt -X POST $B/posts/$PID/publish)
DELTA=$(echo "$PUB" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const p=JSON.parse(d).post;console.log(Math.round((new Date(p.unpublish_at)-new Date(p.published_at))/86400000))})")
check "recycle date is 30 days out" 30 "$DELTA"

echo "== 7. Change recycle period to 5 days -> live post re-stamped"
SAVE=$(curl -s -b /tmp/d.txt -X PUT $B/settings/api -H "$J" -d '{"recycle_period_days":5,"auto_recycle_enabled":true,"grace_period_days":2}')
REST=$(echo "$SAVE" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).restamped))")
echo "  restamped live posts: $REST"
NEWDELTA=$(curl -s -b /tmp/d.txt $B/posts/$PID | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const p=JSON.parse(d).post;console.log(Math.round((new Date(p.unpublish_at)-new Date(p.published_at))/86400000))})")
check "post re-stamped to 5 days" 5 "$NEWDELTA"

echo "== 8. Invalid recycle period rejected"
BADP=$(curl -s -o /dev/null -w "%{http_code}" -b /tmp/d.txt -X PUT $B/settings/api -H "$J" -d '{"recycle_period_days":900}')
check "period 900 rejected" 400 "$BADP"

echo "== 9. Sweep removes a post whose period has elapsed"
node scripts/backdate-post.mjs "$PID" 3
SW=$(curl -s -b /tmp/d.txt $B/overview | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const j=JSON.parse(d);console.log((j.sweep?.recycled||[]).map(r=>r.title).join('|'))})")
check "sweep recycled the overdue post" "Recycle engine test post" "$SW"
ST=$(curl -s -b /tmp/d.txt $B/posts/$PID | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).post.status))")
check "post status now recycled" recycled "$ST"

echo "== 10. Restore recycled post"
RS=$(curl -s -b /tmp/d.txt -X POST $B/posts/$PID/restore | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).post.status))")
check "restore -> draft" draft "$RS"

echo "== 11. API keys: create, rotate, revoke"
KC=$(curl -s -b /tmp/d.txt -X POST $B/settings/api-keys -H "$J" -d '{"name":"Test key","scopes":["posts:read"]}')
KSEC=$(echo "$KC" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).secret))")
KID=$(echo "$KC" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).key.id))")
echo "  secret prefix: ${KSEC:0:16}…"
AUTH=$(curl -s -o /dev/null -w "%{http_code}" -H "x-api-key: $KSEC" $B/posts)
check "api key authenticates" 200 "$AUTH"
ROT=$(curl -s -b /tmp/d.txt -X POST $B/settings/api-keys/$KID/rotate | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).secret))")
OLD=$(curl -s -o /dev/null -w "%{http_code}" -H "x-api-key: $KSEC" $B/posts)
check "old secret invalid after rotation" 401 "$OLD"
NEWK=$(curl -s -o /dev/null -w "%{http_code}" -H "x-api-key: $ROT" $B/posts)
check "new secret works" 200 "$NEWK"
curl -s -b /tmp/d.txt -X DELETE $B/settings/api-keys/$KID > /dev/null
REV=$(curl -s -o /dev/null -w "%{http_code}" -H "x-api-key: $ROT" $B/posts)
check "revoked key rejected" 401 "$REV"

echo "== 12. Password policy save + effect on change-password"
curl -s -b /tmp/d.txt -X PUT $B/settings/password-policy -H "$J" -d '{"min_length":6,"require_upper":false,"require_lower":true,"require_number":false,"require_symbol":false,"expiry_days":60}' -o /dev/null
PV=$(curl -s -b /tmp/d.txt -X PUT $B/settings/password-policy -H "$J" -d '{"min_length":5,"require_upper":true,"require_lower":true,"require_number":true,"require_symbol":true,"expiry_days":60}' -o /dev/null -w "%{http_code}")
check "min_length 5 rejected" 400 "$PV"
PREV=$(curl -s -b /tmp/d.txt -X POST $B/settings/password-policy/preview -H "$J" -d '{"password":"abcdef"}' | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).valid))")
check "loose policy accepts 'abcdef'" true "$PREV"
curl -s -b /tmp/d.txt -X PUT $B/settings/password-policy -H "$J" -d '{"min_length":10,"require_upper":true,"require_lower":true,"require_number":true,"require_symbol":true,"expiry_days":90}' -o /dev/null
PREV2=$(curl -s -b /tmp/d.txt -X POST $B/settings/password-policy/preview -H "$J" -d '{"password":"abcdef"}' | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).valid))")
check "strict policy rejects 'abcdef'" false "$PREV2"
CP=$(curl -s -o /dev/null -w "%{http_code}" -b /tmp/d.txt -X POST $B/auth/change-password -H "$J" -d '{"currentPassword":"BlogFlow@2026","newPassword":"weak"}')
check "change-password enforces policy" 400 "$CP"

echo "== 13. MCP register / ping / toggle"
MC=$(curl -s -b /tmp/d.txt -X POST $B/settings/mcp -H "$J" -d '{"name":"Test server","endpoint":"https://mcp.test/sse","transport":"sse","tools":"ping"}' | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).server.id))")
PING=$(curl -s -b /tmp/d.txt -X POST $B/settings/mcp/$MC/ping | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).server.last_ping_at?'ok':'bad'))")
check "mcp ping" ok "$PING"
curl -s -b /tmp/d.txt -X DELETE $B/settings/mcp/$MC > /dev/null

echo "== 14. Linked app connect/disconnect"
LA=$(curl -s -b /tmp/d.txt -X POST $B/linked-apps -H "$J" -d '{"platform":"Substack","account":"test.substack.com"}' | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).app.id))")
LG=$(curl -s -b /tmp/d.txt $B/linked-apps | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).apps.some(a=>a.platform==='Substack')?'found':'missing'))")
check "linked app created" found "$LG"
curl -s -b /tmp/d.txt -X DELETE $B/linked-apps/$LA > /dev/null

echo "== 15. Auth required on protected routes"
NOAUTH=$(curl -s -o /dev/null -w "%{http_code}" $B/overview)
check "overview requires auth" 401 "$NOAUTH"

echo
echo "RESULT: $pass passed, $fail failed"
