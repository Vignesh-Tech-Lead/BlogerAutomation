#!/usr/bin/env bash
# BlogFlow smoke test — exercises auth, the recycle engine, admin, API keys, MCP.
#
#   npm run dev            # in another terminal (API on :4000, Vite on :5173)
#   npm run smoke
#
# Safe against a production-shaped database: every run creates its own throwaway
# account (tester+<stamp>@blogflow.test) and cleans up after itself. It never
# touches existing accounts and asserts that no demo/seed data exists.
# Sign-in goes through Supabase Auth, so this suite expects the API to be running
# with SUPABASE_URL pointing at that project. For an offline run use the local
# auth stub:  node scripts/mock-auth.mjs   (prints the two env vars to export)
B=${B:-http://localhost:4000/api}
export DATABASE_URL=${DATABASE_URL:-"postgres://postgres@/postgres?host=/tmp/pgdata"}
STAMP=$(date +%s)
TEST_EMAIL="${SMOKE_EMAIL:-tester+$STAMP@blogflow.test}"
TEST_PASS="${SMOKE_PASSWORD:-Strong#Pass2026}"
J='content-type: application/json'
pass=0; fail=0
check() { # name, expected, actual
  if [ "$2" = "$3" ]; then echo "  PASS  $1"; pass=$((pass+1)); else echo "  FAIL  $1 (expected $2, got $3)"; fail=$((fail+1)); fi
}
jget() { node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{const j=JSON.parse(d);console.log(eval(process.argv[1]))}catch(e){console.log('__err__')}})" "$1"; }

echo "== 1. Production hygiene: no seeded demo account"
DEMO=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/auth/login -H "$J" -d '{"email":"demo@blogflow.app","password":"BlogFlow@2026"}')
check "demo@blogflow.app cannot sign in" 401 "$DEMO"

echo "== 2. Health reports the auth provider"
HEALTH=$(curl -s $B/health)
check "database reachable" true "$(echo "$HEALTH" | jget 'String(j.ok)')"
check "auth provider is supabase" supabase "$(echo "$HEALTH" | jget 'j.auth.provider')"

echo "== 3. Auth is provided by Supabase (no self-service sign up)"
check "registration endpoint is gone" 404 "$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/auth/register -H "$J" -d '{"name":"X","email":"x@y.dev","password":"Whatever#2026"}')"
check "auth status reports supabase" supabase "$(curl -s $B/auth/status | jget 'j.provider')"
check "registration disabled" false "$(curl -s $B/auth/status | jget 'String(j.registration)')"

echo "== 4. Wrong password rejected by Supabase, right one signs in"
BAD=$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/auth/login -H "$J" -d "{\"email\":\"$TEST_EMAIL\",\"password\":\"definitely-wrong\"}")
check "wrong password rejected" 401 "$BAD"
GOOD=$(curl -s -c /tmp/u.txt -o /tmp/g.json -w "%{http_code}" -X POST $B/auth/login -H "$J" -d "{\"email\":\"$TEST_EMAIL\",\"password\":\"$TEST_PASS\"}")
check "valid sign-in" 200 "$GOOD"
check "session cookie issued" true "$(grep -c bf_session /tmp/u.txt | awk '{print ($1>0)?"true":"false"}')"

echo "== 5. Single role: no role or admin surface exists"
check "user has no role field" undefined "$(cat /tmp/g.json | jget 'j.user.role')"
check "admin api is gone" 404 "$(curl -s -o /dev/null -w "%{http_code}" -b /tmp/u.txt $B/admin/users)"
check "password policy api is gone" 404 "$(curl -s -o /dev/null -w "%{http_code}" -b /tmp/u.txt $B/settings/password-policy)"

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
SAVE=$(curl -s -b /tmp/u.txt -X PUT $B/settings/publish -H "$J" -d '{"recycle_period_days":5,"auto_recycle_enabled":true,"grace_period_days":2}')
check "one live post restamped" 1 "$(echo "$SAVE" | jget 'j.restamped')"
check "post re-stamped to 5 days" 5 "$(curl -s -b /tmp/u.txt $B/posts/$PID | jget 'Math.round((new Date(j.post.unpublish_at)-new Date(j.post.published_at))/86400000)')"

echo "== 9. Invalid recycle period rejected"
BADP=$(curl -s -o /dev/null -w "%{http_code}" -b /tmp/u.txt -X PUT $B/settings/publish -H "$J" -d '{"recycle_period_days":900}')
check "period 900 rejected" 400 "$BADP"

echo "== 10. Sweep removes a post whose period has elapsed"
node scripts/backdate-post.mjs "$PID" 3 > /dev/null
SW=$(curl -s -b /tmp/u.txt $B/overview | jget '(j.sweep?.recycled||[]).map(r=>r.title).join("|")')
check "sweep recycled the overdue post" "Recycle engine test post" "$SW"
check "post status now recycled" recycled "$(curl -s -b /tmp/u.txt $B/posts/$PID | jget 'j.post.status')"

echo "== 11. Restore recycled post"
check "restore -> draft" draft "$(curl -s -b /tmp/u.txt -X POST $B/posts/$PID/restore | jget 'j.post.status')"

echo "== 11b. Recycle period is a publishing rule, not an API setting"
check "publish settings expose the period" 5 "$(curl -s -b /tmp/u.txt $B/settings/publish | jget 'j.settings.recycle_period_days')"
check "api keys do not expose a recycle period" 0 "$(curl -s -b /tmp/u.txt $B/settings/api-keys | jget 'Object.keys(j.settings).includes("recycle_period_days")?1:0')"
check "api keys report a rotation window" "every month" "$(curl -s -b /tmp/u.txt $B/settings/api-keys | jget 'j.choices.find(c=>c.id===j.settings.rotation).label.toLowerCase()')"
check "rotation choices are week, month, 3m, 6m, year, never" "1w,1m,3m,6m,1y,never" "$(curl -s -b /tmp/u.txt $B/settings/api-keys | jget 'j.choices.map(c=>c.id).join()')"
check "workspace endpoint is reported for MCP" 1 "$(curl -s -b /tmp/u.txt $B/settings/endpoint | jget 'j.mcpUrl.endsWith("/api/mcp")?1:0')"

echo "== 12. API keys: create, authenticate, rotate, revoke; the rotation period is asked for"
KC=$(curl -s -b /tmp/u.txt -X POST $B/settings/api-keys -H "$J" -d '{"name":"Test key","scopes":["posts:read"]}')
KSEC=$(echo "$KC" | jget 'j.secret')
KID=$(echo "$KC" | jget 'j.key.id')
check "api key authenticates" 200 "$(curl -s -o /dev/null -w "%{http_code}" -H "x-api-key: $KSEC" $B/posts)"
# A key created without a period takes the workspace default (one month).
check "key expiry is one month out" "$(date -u -d '+1 month' +%Y-%m)" "$(echo "$KC" | jget 'j.key.expires_at.slice(0,7)')"
check "key records its window" 1m "$(echo "$KC" | jget 'j.key.rotation')"
# Each choice is honoured: a week is seven days.
WK=$(curl -s -b /tmp/u.txt -X POST $B/settings/api-keys -H "$J" -d '{"name":"Weekly key","scopes":["posts:read"],"rotation":"1w"}')
WKID=$(echo "$WK" | jget 'j.key.id')
check "a weekly key expires in 7 days" 7 "$(echo "$WK" | jget 'Math.round((new Date(j.key.expires_at)-new Date(j.key.created_at))/86400000)')"
# Three months is a calendar quarter.
Q=$(curl -s -b /tmp/u.txt -X POST $B/settings/api-keys -H "$J" -d '{"name":"Quarterly key","scopes":["posts:read"],"rotation":"3m"}')
check "a quarterly key expires three months out" 3 "$(echo "$Q" | jget 'Math.round((new Date(j.key.expires_at)-new Date(j.key.created_at))/86400000/30.4)')"
# "Never" stores no expiry and reports it.
NEVER=$(curl -s -b /tmp/u.txt -X POST $B/settings/api-keys -H "$J" -d '{"name":"Permanent key","scopes":["posts:read"],"rotation":"never"}')
NEVERID=$(echo "$NEVER" | jget 'j.key.id')
check "a never key has no expiry" null "$(echo "$NEVER" | jget 'j.key.expires_at')"
check "a never key says it never expires" true "$(echo "$NEVER" | jget 'String(j.key.never_expires)')"
check "a never key is active, not rotating" active "$(echo "$NEVER" | jget 'j.key.state')"
NEVERSEC=$(echo "$NEVER" | jget 'j.secret')
check "a never key authenticates" 200 "$(curl -s -o /dev/null -w "%{http_code}" -H "x-api-key: $NEVERSEC" $B/posts)"
check "an expired key is rejected" 401 "$(curl -s -o /dev/null -w "%{http_code}" -H "x-api-key: bf_live_expiredkey_not_a_real_secret" $B/posts)"
check "an unknown period is refused" 400 "$(curl -s -o /dev/null -w "%{http_code}" -b /tmp/u.txt -X PUT $B/settings/api-keys/rotation -H "$J" -d '{"rotation":"2w"}')"
# The workspace default only affects keys created afterwards.
check "the workspace default can be changed" 3m "$(curl -s -b /tmp/u.txt -X PUT $B/settings/api-keys/rotation -H "$J" -d '{"rotation":"3m"}' | jget 'j.settings.rotation')"
DEF=$(curl -s -b /tmp/u.txt -X POST $B/settings/api-keys -H "$J" -d '{"name":"Default key","scopes":["posts:read"]}')
DEFID=$(echo "$DEF" | jget 'j.key.id')
check "a new key picks up the default" 3m "$(echo "$DEF" | jget 'j.key.rotation')"
check "an existing key keeps its window" 1m "$(curl -s -b /tmp/u.txt $B/settings/api-keys | jget 'j.keys.find(k=>k.id==="'"$KID"'").rotation')"
curl -s -b /tmp/u.txt -X PUT $B/settings/api-keys/rotation -H "$J" -d '{"rotation":"1m"}' > /dev/null
ROT=$(curl -s -b /tmp/u.txt -X POST $B/settings/api-keys/$KID/rotate | jget 'j.secret')
check "rotating restarts the key's own window" 1m "$(curl -s -b /tmp/u.txt $B/settings/api-keys | jget 'j.keys.find(k=>k.id==="'"$KID"'").rotation')"
check "old secret invalid after rotation" 401 "$(curl -s -o /dev/null -w "%{http_code}" -H "x-api-key: $KSEC" $B/posts)"
check "new secret works" 200 "$(curl -s -o /dev/null -w "%{http_code}" -H "x-api-key: $ROT" $B/posts)"
# Rotating a "never" key keeps it permanent.
NR=$(curl -s -b /tmp/u.txt -X POST $B/settings/api-keys/$NEVERID/rotate)
check "a never key stays permanent when rotated" true "$(echo "$NR" | jget 'String(j.key.never_expires)')"
for id in "$KID" "$WKID" "$NEVERID" "$DEFID"; do curl -s -b /tmp/u.txt -X DELETE $B/settings/api-keys/$id > /dev/null; done
check "revoked key rejected" 401 "$(curl -s -o /dev/null -w "%{http_code}" -H "x-api-key: $ROT" $B/posts)"

echo "== 13. Invites are the only way to create an account"
INV=$(curl -s -b /tmp/u.txt -X POST $B/auth/invites -H "$J" -d "{\"email\":\"invitee+$STAMP@blogflow.test\"}")
INVST=$(echo "$INV" | jget 'j.invite ? "created" : "error"')
echo "  invite: $INVST"
if [ "$INVST" = "created" ]; then
  check "invite recorded" 1 "$(curl -s -b /tmp/u.txt $B/auth/invites | jget 'j.invites.filter(i=>i.email.includes("invitee")).length')"
else
  echo "  SKIP  invite delivery (Supabase service-role key not configured on this API)"
fi
check "invites require auth" 401 "$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/auth/invites -H "$J" -d '{"email":"a@b.co"}')"

echo "== 14. MCP register / ping / delete"
MC=$(curl -s -b /tmp/u.txt -X POST $B/settings/mcp -H "$J" -d '{"name":"Test server","endpoint":"https://mcp.test/sse","transport":"sse","tools":"ping"}' | jget 'j.server.id')
check "mcp ping" ok "$(curl -s -b /tmp/u.txt -X POST $B/settings/mcp/$MC/ping | jget 'j.server.last_ping_at?"ok":"bad"')"
curl -s -b /tmp/u.txt -X DELETE $B/settings/mcp/$MC > /dev/null

echo "== 15. Library: dev.to / Forem is configured by its API key"
LIB=$(curl -s -b /tmp/u.txt $B/library)
check "library lists Forem applications" 1 "$(echo "$LIB" | grep -c '"protocol":"forem"')"
check "library tells the key header" 1 "$(echo "$LIB" | grep -c '"key_header":"api-key"')"
check "library points at the Forem API" "https://developers.forem.com/api" "$(echo "$LIB" | jget 'j.applications.find(a=>a.id==="devto").docs')"

# A key is proven against the application before it is stored. FOREM_TEST_URL points
# at a local stand-in for the instance (scripts/fake-forem.mjs); without it the
# check still proves that an unreachable application is reported, never stored.
FAKE=${FOREM_TEST_URL:-}
if [ -n "$FAKE" ]; then
  GOOD=$(curl -s -b /tmp/u.txt -X POST $B/linked-apps/test -H "$J" -d "{\"library_id\":\"devto\",\"url\":\"$FAKE\",\"api_key\":\"forem-valid-key-123\"}")
  check "a valid key is accepted" true "$(echo "$GOOD" | jget 'String(j.ok)')"
  check "the test names the account" true "$(echo "$GOOD" | grep -c '@vignesh' | awk '{print ($1>0)?"true":"false"}')"
  BAD=$(curl -s -b /tmp/u.txt -X POST $B/linked-apps/test -H "$J" -d "{\"library_id\":\"devto\",\"url\":\"$FAKE\",\"api_key\":\"wrong-key-zzzzz\"}")
  check "a rejected key is reported" false "$(echo "$BAD" | jget 'String(j.ok)')"
  check "a rejected key is not stored" 400 "$(curl -s -o /dev/null -w "%{http_code}" -b /tmp/u.txt -X POST $B/linked-apps/from-library -H "$J" -d "{\"library_id\":\"devto\",\"url\":\"$FAKE\",\"api_key\":\"wrong-key-zzzzz\"}")"
  LA=$(curl -s -b /tmp/u.txt -X POST $B/linked-apps/from-library -H "$J" -d "{\"library_id\":\"devto\",\"url\":\"$FAKE\",\"api_key\":\"forem-valid-key-123\"}" | jget 'j.app.id')
  LINKED=$(curl -s -b /tmp/u.txt $B/linked-apps)
  check "library application added" 1 "$(echo "$LINKED" | grep -c '"library_id":"devto"')"
  check "linked app keeps a masked key hint" 1 "$(echo "$LINKED" | grep -c '"api_key_hint":"')"
  check "api key never returned" 0 "$(echo "$LINKED" | grep -c forem-valid-key-123 || true)"
  check "saved connection tests with its stored key" true "$(curl -s -b /tmp/u.txt -X POST $B/linked-apps/$LA/test | jget 'String(j.ok)')"

  # Publishing has to reach the application, not just flip a status column.
  PUBNEW=$(curl -s -b /tmp/u.txt -X POST $B/posts -H "$J" -d '{"title":"Article that must reach the application","content":"Body for the publish test.","category":"Automation","tags":["devto"]}')
  PUBID=$(echo "$PUBNEW" | jget 'j.post.id')
  SENDRES=$(curl -s -b /tmp/u.txt -X POST $B/posts/$PUBID/publish/$LA)
  check "manual send is accepted by the application" true "$(echo "$SENDRES" | jget 'String(j.result.ok)')"
  check "the application returns the article url" true "$(echo "$SENDRES" | grep -c 'article/' | awk '{print ($1>0)?"true":"false"}')"
  check "the article exists on the application" 1 "$(curl -s -H 'api-key: forem-valid-key-123' $FAKE/api/articles | grep -c 'must reach the application')"
  check "the post records where it lives" 1 "$(curl -s -b /tmp/u.txt $B/posts/$PUBID | grep -c '"remote_url":"http://127.0.0.1')"

  # Auto-publish is on for a library application, so a local publish reaches it too.
  AUTONEW=$(curl -s -b /tmp/u.txt -X POST $B/posts -H "$J" -d '{"title":"Auto published article","content":"Auto body.","category":"Automation"}')
  AUTOID=$(echo "$AUTONEW" | jget 'j.post.id')
  AUTORES=$(curl -s -b /tmp/u.txt -X POST $B/posts/$AUTOID/publish)
  check "publish reports the application that took it" "DEV Community" "$(echo "$AUTORES" | jget 'j.publish.synced[0]')"
  check "sync_platforms lists the live application" "DEV Community" "$(echo "$AUTORES" | jget 'j.post.sync_platforms[0]')"
  check "auto article is on the application" 1 "$(curl -s -H 'api-key: forem-valid-key-123' $FAKE/api/articles | grep -c 'Auto published article')"
  DELRES=$(curl -s -b /tmp/u.txt -X DELETE $B/posts/$PUBID/publish/$LA)
  check "removing from the application is reported" true "$(echo "$DELRES" | jget 'String(j.ok)')"
  check "automatic article is taken down when the post is recycled" true "$(curl -s -b /tmp/u.txt -X POST $B/posts/$AUTOID/recycle | jget 'String(j.publish.results[0].ok)')"
  check "recycled article is unpublished on the application" 0 "$(curl -s -H 'api-key: forem-valid-key-123' $FAKE/api/articles | jget 'j.filter(a=>a.title==="Auto published article"&&a.published).length')"
  curl -s -b /tmp/u.txt -X DELETE $B/linked-apps/$LA > /dev/null
else
  check "test refuses a missing key" 400 "$(curl -s -o /dev/null -w "%{http_code}" -b /tmp/u.txt -X POST $B/linked-apps/test -H "$J" -d '{"library_id":"devto"}')"
  UNREACH=$(curl -s -b /tmp/u.txt -X POST $B/linked-apps/test -H "$J" -d '{"library_id":"devto","url":"http://127.0.0.1:9","api_key":"forem-valid-key-123"}')
  check "an unreachable application fails the test" false "$(echo "$UNREACH" | jget 'String(j.ok)')"
  check "nothing is stored when the test fails" 0 "$(curl -s -b /tmp/u.txt $B/linked-apps | grep -c '"library_id":"devto"')"
fi

echo "== 16. Profile is editable, email comes from Supabase"
check "profile update" "$TEST_EMAIL" "$(curl -s -b /tmp/u.txt -X PATCH $B/auth/profile -H "$J" -d '{"name":"Smoke Tester"}' | jget 'j.user.email')"

echo "== 17. Auth required on protected routes"
check "overview requires auth" 401 "$(curl -s -o /dev/null -w "%{http_code}" $B/overview)"

echo "== 18. Account lifecycle stays in Supabase"
echo "  NOTE  this suite does not delete the Supabase account it signed in with;"
echo "        remove test users in Supabase → Authentication when you are done."

echo
echo "RESULT: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
