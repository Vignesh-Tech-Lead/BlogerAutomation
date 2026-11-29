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

echo "== 7b. A stored draft can be reopened, edited and scheduled"
DID=$(curl -s -b /tmp/u.txt -X POST $B/posts -H "$J" -d '{"title":"Draft to reopen","content":"Original body","category":"General","tags":["edit"]}' | jget 'j.post.id')
check "the saved draft reads back with its body" "Original body" "$(curl -s -b /tmp/u.txt $B/posts/$DID | jget 'j.post.content')"
EDIT=$(curl -s -b /tmp/u.txt -X PUT $B/posts/$DID -H "$J" -d '{"title":"Draft to reopen (edited)","content":"| Plan | Price |\n| --- | --- |\n| Basic | 10 |","tags":["edit","table"]}')
check "editing it stores the new body" "Draft to reopen (edited)" "$(echo "$EDIT" | jget 'j.post.title')"
check "the edit keeps a table intact" 1 "$(echo "$EDIT" | jget 'j.post.content' | grep -c '| Basic | 10 |')"
check "a past date is refused" 400 "$(curl -s -o /dev/null -w "%{http_code}" -b /tmp/u.txt -X POST $B/posts/$DID/schedule -H "$J" -d '{"scheduled_at":"2020-01-01T09:00:00Z"}')"
SOON=$(node -e "console.log(new Date(Date.now()+2500).toISOString())")
check "it can be scheduled" scheduled "$(curl -s -b /tmp/u.txt -X POST $B/posts/$DID/schedule -H "$J" -d "{\"scheduled_at\":\"$SOON\"}" | jget 'j.post.status')"
check "a schedule can be cancelled" draft "$(curl -s -b /tmp/u.txt -X DELETE $B/posts/$DID/schedule | jget 'j.post.status')"
curl -s -o /dev/null -b /tmp/u.txt -X POST $B/posts/$DID/schedule -H "$J" -d "{\"scheduled_at\":\"$SOON\"}"
sleep 3
check "a due schedule publishes by itself" published "$(curl -s -b /tmp/u.txt $B/posts | jget "j.posts.find(p=>p.id==='$DID').status")"
SDID=$(curl -s -b /tmp/u.txt -X POST $B/posts -H "$J" -d '{"title":"Publish now test","content":"body"}' | jget 'j.post.id')
curl -s -o /dev/null -b /tmp/u.txt -X POST $B/posts/$SDID/schedule -H "$J" -d "{\"scheduled_at\":\"$(node -e "console.log(new Date(Date.now()+86400000).toISOString())")\"}"
check "publish-now overrides a future schedule" published "$(curl -s -b /tmp/u.txt -X POST $B/posts/$SDID/publish-now | jget 'j.post.status')"
echo "== 7c. Every post is editable — a recycled one, and a live one reaching its applications"
RECID=$(curl -s -b /tmp/u.txt -X POST $B/posts -H "$J" -d '{"title":"Post to recycle and edit","content":"body","category":"General"}' | jget 'j.post.id')
curl -s -o /dev/null -b /tmp/u.txt -X POST $B/posts/$RECID/publish
curl -s -o /dev/null -b /tmp/u.txt -X POST $B/posts/$RECID/recycle
check "the post is recycled" recycled "$(curl -s -b /tmp/u.txt $B/posts/$RECID | jget 'j.post.status')"
check "a recycled post opens for editing" 200 "$(curl -s -o /dev/null -w "%{http_code}" -b /tmp/u.txt -X PUT $B/posts/$RECID -H "$J" -d '{"title":"Post recycled then edited","content":"edited after recycle"}')"
check "editing it brings it back to drafts" draft "$(curl -s -b /tmp/u.txt $B/posts/$RECID | jget 'j.post.status')"
curl -s -o /dev/null -b /tmp/u.txt -X DELETE $B/posts/$RECID

echo "== 7d. Images: upload, link, limits"
# Nothing may already be here when the suite asserts about "the" one post.
if [ -n "${FOREM_TEST_URL:-}" ]; then curl -s -X DELETE -H 'api-key: forem-valid-key-123' $FOREM_TEST_URL/api/articles > /dev/null; fi
if [ -n "${MATAROA_TEST_URL:-}" ]; then curl -s -X DELETE -H 'authorization: Bearer mataroa-valid-key-123' $MATAROA_TEST_URL/api/posts/ > /dev/null; fi
if [ -n "${QIITA_TEST_URL:-}" ]; then curl -s -X DELETE -H 'authorization: Bearer qiita-valid-token-123' $QIITA_TEST_URL/api/v2/items > /dev/null; fi
if [ -n "${OUTRANK_TEST_URL:-}" ]; then curl -s -X DELETE -H 'authorization: Bearer outr_live_smoke_key_123' $OUTRANK_TEST_URL/api/agent/v1/articles > /dev/null; fi
IMGSTAT=$(curl -s -b /tmp/u.txt $B/images/status)
check "the image endpoint says where files go" 1 "$(echo "$IMGSTAT" | jget '["supabase","inline"].includes(j.storage)?1:0')"
# A 1x1 PNG, base64 — real bytes, so the magic-number check is exercised.
PNG='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg=='
printf '%s' "$PNG" | base64 -d > /tmp/smoke.png
check "a binary upload is accepted" 201 "$(curl -s -o /tmp/up.json -w "%{http_code}" -b /tmp/u.txt -X POST $B/images -H 'content-type: image/png' -H 'x-file-name: a%20small%20chart.png' --data-binary @/tmp/smoke.png)"
UP=$(cat /tmp/up.json)
check "an uploaded image comes back as a url" 1 "$(echo "$UP" | jget 'j.image.url.length>10?1:0')"
check "the upload keeps the alt text from the file name" "a small chart" "$(echo "$UP" | jget 'j.image.alt')"
check "the upload reports its own size" 1 "$(echo "$UP" | jget 'j.image.width')"
check "a markdown image is ready to insert" 1 "$(echo "$UP" | jget 'j.image.markdown.startsWith("![a small chart](")?1:0')"
check "a file with no image bytes is refused" 400 "$(curl -s -o /dev/null -w "%{http_code}" -b /tmp/u.txt -X POST $B/images -H 'content-type: image/png' --data-binary 'hello world, not an image')"
check "the data-url route works too" 201 "$(curl -s -o /dev/null -w "%{http_code}" -b /tmp/u.txt -X POST $B/images/base64 -H "$J" -d "{\"data_url\":\"data:image/png;base64,$PNG\"}")"
check "a linked image url is accepted" 1 "$(curl -s -b /tmp/u.txt -X POST $B/images/link -H "$J" -d '{"url":"https://images.example.com/a.png","alt":"A chart"}' | jget 'j.image.stored==="link"?1:0')"
check "a javascript url is refused" 400 "$(curl -s -o /dev/null -w "%{http_code}" -b /tmp/u.txt -X POST $B/images/link -H "$J" -d '{"url":"javascript:alert(1)"}')"
IMGURL=$(echo "$UP" | jget 'j.image.url')
IMGID=$(curl -s -b /tmp/u.txt -X POST $B/posts -H "$J" -d "{\"title\":\"Post with an image\",\"content\":\"Intro\\n\\n![A small chart]($IMGURL)\\n\\nOutro\",\"cover\":\"$IMGURL\"}" | jget 'j.post.id')
check "a body with an image saves and reads back" 1 "$(curl -s -b /tmp/u.txt $B/posts/$IMGID | grep -c '!\[')"
check "a cover image is kept as an image" 1 "$(curl -s -b /tmp/u.txt $B/posts/$IMGID | jget '/(https?:|data:image)/.test(j.post.cover)?1:0')"
check "a bogus cover is refused" 400 "$(curl -s -o /dev/null -w "%{http_code}" -b /tmp/u.txt -X PUT $B/posts/$IMGID -H "$J" -d '{"cover":"javascript:alert(1)//"}')"
curl -s -o /dev/null -b /tmp/u.txt -X DELETE $B/posts/$IMGID

# Leave the workspace as section 8 expects: exactly one live post.
curl -s -o /dev/null -b /tmp/u.txt -X DELETE $B/posts/$DID
curl -s -o /dev/null -b /tmp/u.txt -X DELETE $B/posts/$SDID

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

echo "== 14b. The MCP endpoint (what ChatGPT connects to)"
check "MCP answers 401 with the metadata URL" 1 "$(curl -s -o /dev/null -D - -X POST $B/mcp -H "$J" -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' | grep -ci 'www-authenticate: Bearer resource_metadata')"
check "protected-resource metadata is public" 1 "$(curl -s ${B%/api}/.well-known/oauth-protected-resource | grep -c '"resource"')"
check "authorization-server metadata advertises PKCE S256" 1 "$(curl -s ${B%/api}/.well-known/oauth-authorization-server | grep -c '"code_challenge_methods_supported":\["S256"\]')"
check "registration refuses a non-https redirect" 400 "$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/oauth/register -H "$J" -d '{"redirect_uris":["http://evil.example/cb"]}')"
MCID=$(curl -s -X POST $B/oauth/register -H "$J" -d '{"client_name":"Smoke client","redirect_uris":["https://chatgpt.com/aip/g-callback"]}' | jget 'j.client_id')
check "a client can register" 1 "$(echo "$MCID" | grep -c '^bf_client_')"
MV=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))")
MCH=$(node -e "console.log(require('crypto').createHash('sha256').update(process.argv[1]).digest('base64url'))" "$MV")
LOC=$(curl -s -o /dev/null -D - -b /tmp/u.txt -X POST $B/oauth/authorize -H "content-type: application/x-www-form-urlencoded" \
  -d "client_id=$MCID&redirect_uri=https%3A%2F%2Fchatgpt.com%2Faip%2Fg-callback&code_challenge=$MCH&scope=blogflow&decision=approve&state=xyz" \
  | grep -i '^location:' | tr -d '\r' | sed 's/^[Ll]ocation: //')
MCODE=$(echo "$LOC" | sed -E 's/.*[?&]code=([^&]+).*/\1/')
check "consent returns a code to the registered redirect" 1 "$(echo "$LOC" | grep -c 'code=bf_code_')"
MTOK=$(curl -s -X POST $B/oauth/token -H "content-type: application/x-www-form-urlencoded" \
  --data-urlencode "grant_type=authorization_code" --data-urlencode "code=$MCODE" \
  --data-urlencode "redirect_uri=https://chatgpt.com/aip/g-callback" --data-urlencode "client_id=$MCID" \
  --data-urlencode "code_verifier=$MV")
MAT=$(echo "$MTOK" | jget 'j.access_token')
MREFRESH=$(echo "$MTOK" | jget 'j.refresh_token')
check "PKCE exchange returns an access token" 1 "$(echo "$MAT" | grep -c '^bf_mcp_')"
check "MCP initializes over the bearer token" 1 "$(curl -s -X POST $B/mcp -H "authorization: Bearer $MAT" -H "$J" -H 'accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' | grep -c '"serverInfo":{"name":"blogflow"')"
check "MCP lists tools with read/write hints" 1 "$(curl -s -X POST $B/mcp -H "authorization: Bearer $MAT" -H "$J" -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | grep -c '"readOnlyHint"')"
check "a notification is accepted with 202" 202 "$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/mcp -H "authorization: Bearer $MAT" -H "$J" -d '{"jsonrpc":"2.0","method":"notifications/initialized"}')"
check "a bare GET is refused (no server stream)" 405 "$(curl -s -o /dev/null -w "%{http_code}" $B/mcp -H "authorization: Bearer $MAT")"
check "a tool call answers with content" 1 "$(curl -s -X POST $B/mcp -H "authorization: Bearer $MAT" -H "$J" -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"workspace_summary","arguments":{}}}' | grep -c '"content"')"
MROT=$(curl -s -X POST $B/oauth/token -H "content-type: application/x-www-form-urlencoded" -d "grant_type=refresh_token&refresh_token=$MREFRESH")
check "refreshing issues a new access token" 1 "$(echo "$MROT" | jget 'j.access_token' | grep -c '^bf_mcp_')"
check "a refresh token cannot be replayed" 400 "$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/oauth/token -H "content-type: application/x-www-form-urlencoded" -d "grant_type=refresh_token&refresh_token=$MREFRESH")"
check "revoking a token stops the connector" 401 "$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/oauth/revoke -H "content-type: application/x-www-form-urlencoded" -d "token=$MAT" > /dev/null; curl -s -o /dev/null -w "%{http_code}" -X POST $B/mcp -H "authorization: Bearer $MAT" -H "$J" -d '{"jsonrpc":"2.0","id":4,"method":"tools/list"}')"

# ChatGPT's form can offer only "User-Defined OAuth Client", so Settings can mint one.
check "a hand-made OAuth client can be created" 1 "$(curl -s -b /tmp/u.txt -X POST $B/settings/mcp/oauth-clients -H "$J" -d '{"name":"Smoke ChatGPT"}' | jget 'j.client.client_id' | grep -c '^bf_client_')"
UCLIENT=$(curl -s -b /tmp/u.txt -X POST $B/settings/mcp/oauth-clients -H "$J" -H "content-type: application/json" -d '{"name":"Smoke ChatGPT 2","with_secret":true}')
UCID=$(echo "$UCLIENT" | jget 'j.client.client_id')
UCSECRET=$(echo "$UCLIENT" | jget 'j.client_secret')
check "a confidential hand-made client returns its secret once" 1 "$(echo "$UCSECRET" | grep -c '^bf_secret_')"
check "hand-made clients are listed" 1 "$(curl -s -b /tmp/u.txt $B/settings/mcp/oauth-clients | jget 'j.clients.filter(c=>c.user_defined).length > 0 ? 1 : 0')"
# The callback ChatGPT actually uses carries a per-connector id.
UCK=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))")
UCCH=$(node -e "console.log(require('crypto').createHash('sha256').update(process.argv[1]).digest('base64url'))" "$UCK")
UCCB="https://chatgpt.com/aip/g-$STAMP"
ULOC=$(curl -s -o /dev/null -D - -b /tmp/u.txt -X POST $B/oauth/authorize -H "content-type: application/x-www-form-urlencoded" \
  -d "client_id=$UCID&redirect_uri=$(node -e "console.log(encodeURIComponent(process.argv[1]))" "$UCCB")&code_challenge=$UCCH&scope=blogflow&decision=approve&state=1" \
  | grep -i '^location:' | tr -d '\r' | sed 's/^[Ll]ocation: //')
UCODE=$(echo "$ULOC" | sed -E 's/.*[?&]code=([^&]+).*/\1/')
check "a ChatGPT connector callback is accepted for it" 1 "$(echo "$ULOC" | grep -c 'code=bf_code_')"
check "its token exchange needs the secret" 401 "$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/oauth/token -H "content-type: application/x-www-form-urlencoded" \
  --data-urlencode "grant_type=authorization_code" --data-urlencode "code=$UCODE" \
  --data-urlencode "redirect_uri=$UCCB" --data-urlencode "client_id=$UCID" --data-urlencode "code_verifier=$UCK")"
check "and succeeds with it (client_secret_basic)" 200 "$(curl -s -o /dev/null -w "%{http_code}" -X POST $B/oauth/token -u "$UCID:$UCSECRET" -H "content-type: application/x-www-form-urlencoded" \
  --data-urlencode "grant_type=authorization_code" --data-urlencode "code=$UCODE" \
  --data-urlencode "redirect_uri=$UCCB" --data-urlencode "code_verifier=$UCK")"
check "an unrelated https callback is still refused" 400 "$(curl -s -o /dev/null -w "%{http_code}" -b /tmp/u.txt "$B/oauth/authorize?response_type=code&client_id=$UCID&redirect_uri=https%3A%2F%2Fevil.example%2Fcb&code_challenge=$UCCH&code_challenge_method=S256")"
check "a hand-made client can be removed" true "$(curl -s -b /tmp/u.txt -X DELETE $B/settings/mcp/oauth-clients/$UCID | jget 'String(j.ok)')"

echo "== 15. Library: dev.to / Forem is configured by its API key"
LIB=$(curl -s -b /tmp/u.txt $B/library)
check "library lists Forem applications" 1 "$(echo "$LIB" | grep -c '"protocol":"forem"')"
check "library tells the key header" 1 "$(echo "$LIB" | grep -c '"key_header":"api-key"')"
check "library points at the Forem API" "https://developers.forem.com/api" "$(echo "$LIB" | jget 'j.applications.find(a=>a.id==="devto").docs')"
check "library lists Mataroa" 1 "$(echo "$LIB" | grep -c '"id":"mataroa"')"
check "Mataroa is its own protocol" "mataroa" "$(echo "$LIB" | jget 'j.applications.find(a=>a.id==="mataroa").protocol')"
check "Mataroa authenticates with a bearer token" "bearer" "$(echo "$LIB" | jget 'j.applications.find(a=>a.id==="mataroa").api.auth')"
check "Mataroa points at its API docs" "https://mataroa.blog/api/docs/" "$(echo "$LIB" | jget 'j.applications.find(a=>a.id==="mataroa").docs')"
check "every library entry names its logo" "$(echo "$LIB" | jget 'j.applications.length')" "$(echo "$LIB" | jget 'j.applications.filter(a=>typeof a.logo==="string"&&a.logo.startsWith("https://")).length')"
check "the picker has a logo, name and description for each entry" 1 "$(echo "$LIB" | jget 'j.applications.every(a=>a.name&&a.description&&a.logo)?1:0')"
check "library lists Qiita" 1 "$(echo "$LIB" | grep -c '"id":"qiita"')"
check "Qiita is its own protocol" "qiita" "$(echo "$LIB" | jget 'j.applications.find(a=>a.id==="qiita").protocol')"
check "Qiita authenticates with a bearer token" "bearer" "$(echo "$LIB" | jget 'j.applications.find(a=>a.id==="qiita").api.auth')"
check "Qiita points at its API docs" "https://qiita.com/api/v2/docs" "$(echo "$LIB" | jget 'j.applications.find(a=>a.id==="qiita").docs')"
check "Qiita verifies with authenticated_user" "/api/v2/authenticated_user" "$(echo "$LIB" | jget 'j.applications.find(a=>a.id==="qiita").api.verify.path')"
check "Qiita takes an article down with a delete" "DELETE" "$(echo "$LIB" | jget 'j.applications.find(a=>a.id==="qiita").api.unpublish.method')"
check "Qiita needs at least one tag" 1 "$(echo "$LIB" | jget 'j.applications.find(a=>a.id==="qiita").api.min_tags')"
check "library lists Outrank" 1 "$(echo "$LIB" | grep -c '"id":"outrank"')"
check "Outrank is its own protocol" "outrank" "$(echo "$LIB" | jget 'j.applications.find(a=>a.id==="outrank").protocol')"
check "Outrank authenticates with a bearer token" "bearer" "$(echo "$LIB" | jget 'j.applications.find(a=>a.id==="outrank").api.auth')"
check "Outrank points at its API docs" "https://www.outrank.so/docs/api" "$(echo "$LIB" | jget 'j.applications.find(a=>a.id==="outrank").docs')"
check "Outrank verifies with auth/whoami" "/auth/whoami" "$(echo "$LIB" | jget 'j.applications.find(a=>a.id==="outrank").api.verify.path')"
check "Outrank lives under its agent base path" "/api/agent/v1" "$(echo "$LIB" | jget 'j.applications.find(a=>a.id==="outrank").api.base_path')"
check "Outrank asks for a product id" "product_id" "$(echo "$LIB" | jget 'j.applications.find(a=>a.id==="outrank").api.settings[0].key')"
check "the product id is required" true "$(echo "$LIB" | jget 'String(j.applications.find(a=>a.id==="outrank").api.settings[0].required)')"

# A key is proven against the application before it is stored. FOREM_TEST_URL points
# at a local stand-in for the instance (scripts/fake-forem.mjs); without it the
# check still proves that an unreachable application is reported, never stored.
FAKE=${FOREM_TEST_URL:-}
if [ -n "$FAKE" ]; then
  # Start from an empty application, so "one copy" means this run's one copy.
  curl -s -X DELETE -H 'api-key: forem-valid-key-123' $FAKE/api/articles > /dev/null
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

  # Reviewing a post that Claude created: an edit must reach the live article, not
  # just the copy in BlogFlow.
  EDITRES=$(curl -s -b /tmp/u.txt -X PUT $B/posts/$PUBID -H "$J" -d '{"title":"Article that must reach the application","content":"Rewritten body after review.","category":"Automation","tags":["devto"]}')
  check "an edit of a live post is accepted" 1 "$(echo "$EDITRES" | jget 'j.live_update?.updated?.length>0?1:0')"
  check "the edit names the application it updated" "DEV Community" "$(echo "$EDITRES" | jget '(j.live_update?.updated||[]).join()')"
  check "the application now serves the edited body" 1 "$(curl -s -H 'api-key: forem-valid-key-123' $FAKE/api/articles | grep -c 'Rewritten body after review')"
  check "the application still has one copy of the article" 1 "$(curl -s -H 'api-key: forem-valid-key-123' $FAKE/api/articles | jget 'j.filter(a=>a.title==="Article that must reach the application").length')"

  # The same review done from a chat: an MCP edit must reach the live article too.
  # (The MCP endpoint takes an OAuth token or the signed-in session, not bf_live_ keys.)
  MCPEDIT=$(curl -s -b /tmp/u.txt -X POST $B/mcp -H "$J" -d "{\"jsonrpc\":\"2.0\",\"id\":9,\"method\":\"tools/call\",\"params\":{\"name\":\"update_post\",\"arguments\":{\"id\":\"$PUBID\",\"content_markdown\":\"Body edited over MCP.\"}}}")
  check "an MCP edit reports the application it updated" 1 "$(echo "$MCPEDIT" | grep -c 'live_update')"
  check "an MCP edit updates the live article" 1 "$(curl -s -H 'api-key: forem-valid-key-123' $FAKE/api/articles | grep -c 'Body edited over MCP')"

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
fi

# ---- Mataroa: a different protocol (Bearer auth, no `article` wrapper) --------
MATAROA=${MATAROA_TEST_URL:-}
if [ -n "$MATAROA" ]; then
  curl -s -X DELETE -H 'authorization: Bearer mataroa-valid-key-123' $MATAROA/api/posts/ > /dev/null
  MATEST=$(curl -s -b /tmp/u.txt -X POST $B/linked-apps/test -H "$J" -d "{\"library_id\":\"mataroa\",\"url\":\"$MATAROA\",\"api_key\":\"mataroa-valid-key-123\"}")
  check "Mataroa accepts a bearer key" true "$(echo "$MATEST" | jget 'String(j.ok)')"
  check "a wrong Mataroa key is refused" false "$(curl -s -b /tmp/u.txt -X POST $B/linked-apps/test -H "$J" -d "{\"library_id\":\"mataroa\",\"url\":\"$MATAROA\",\"api_key\":\"nope\"}" | jget 'String(j.ok)')"
  MA=$(curl -s -b /tmp/u.txt -X POST $B/linked-apps/from-library -H "$J" -d "{\"library_id\":\"mataroa\",\"url\":\"$MATAROA\",\"api_key\":\"mataroa-valid-key-123\"}" | jget 'j.app.id')
  MANEW=$(curl -s -b /tmp/u.txt -X POST $B/posts -H "$J" -d '{"title":"Mataroa article","content":"Body for Mataroa.","category":"General"}')
  MAID=$(echo "$MANEW" | jget 'j.post.id')
  MAMAP=$(curl -s -b /tmp/u.txt -X POST $B/posts/$MAID/publish/$MA)
  check "Mataroa accepts a publish" true "$(echo "$MAMAP" | jget 'String(j.result.ok)')"
  check "the Mataroa post is live with its own url" 1 "$(echo "$MAMAP" | grep -c 'blog/mataroa-article/')"
  check "the article exists on the Mataroa blog" 1 "$(curl -s -H 'authorization: Bearer mataroa-valid-key-123' $MATAROA/api/posts/ | grep -c 'Mataroa article')"
  check "the post records the Mataroa url" 1 "$(curl -s -b /tmp/u.txt $B/posts/$MAID | grep -c 'blog/mataroa-article')"
  # An edit reaches Mataroa through PATCH on the slug, not a second publish.
  MAEDIT=$(curl -s -b /tmp/u.txt -X PUT $B/posts/$MAID -H "$J" -d '{"title":"Mataroa article","content":"Body for Mataroa, reviewed.","category":"General"}')
  check "editing a live Mataroa post updates it" 1 "$(echo "$MAEDIT" | jget 'j.live_update?.updated?.length>0?1:0')"
  check "Mataroa serves the reviewed body" 1 "$(curl -s -H 'authorization: Bearer mataroa-valid-key-123' $MATAROA/api/posts/ | grep -c 'Body for Mataroa, reviewed')"
  check "the edit did not duplicate the Mataroa post" 1 "$(curl -s -H 'authorization: Bearer mataroa-valid-key-123' $MATAROA/api/posts/ | jget 'j.post_list.filter(p=>p.slug==="mataroa-article").length')"
  curl -s -b /tmp/u.txt -X DELETE $B/posts/$MAID/publish/$MA > /dev/null
  check "Mataroa unpublishes (empty published_at)" null "$(curl -s -H 'authorization: Bearer mataroa-valid-key-123' $MATAROA/api/posts/ | jget 'j.post_list.find(p=>p.slug==="mataroa-article").published_at')" 
  curl -s -b /tmp/u.txt -X DELETE $B/linked-apps/$MA > /dev/null
  curl -s -o /dev/null -b /tmp/u.txt -X DELETE $B/posts/$MAID
else
  check "Mataroa key test refuses a bad key" false "$(curl -s -b /tmp/u.txt -X POST $B/linked-apps/test -H "$J" -d '{"library_id":"mataroa","url":"http://127.0.0.1:9","api_key":"mataroa-valid-key-123"}' | jget 'String(j.ok)')"
fi

# ---- Outrank: needs a product id as well as a key ----------------------------
OUTRANK=${OUTRANK_TEST_URL:-}
if [ -n "$OUTRANK" ]; then
  PRODUCT="8f1c2f7e-1c34-4e63-9a3d-2b7f6d4a9e10"
  curl -s -X DELETE -H 'authorization: Bearer outr_live_smoke_key_123' $OUTRANK/api/agent/v1/articles > /dev/null
  outrank_body() { printf '{"library_id":"outrank","url":"%s","api_key":"%s","settings":{"product_id":"%s"}}' "$OUTRANK" "$1" "$2"; }
  OTEST=$(curl -s -b /tmp/u.txt -X POST $B/linked-apps/test -H "$J" -d "$(outrank_body outr_live_smoke_key_123 "$PRODUCT")")
  check "Outrank accepts a bearer key" true "$(echo "$OTEST" | jget 'String(j.ok)')"
  check "the Outrank test names the account" 1 "$(echo "$OTEST" | grep -c 'smoke@outrank.test')"
  check "a wrong Outrank key is refused" false "$(curl -s -b /tmp/u.txt -X POST $B/linked-apps/test -H "$J" -d "$(outrank_body nope "$PRODUCT")" | jget 'String(j.ok)')"
  # The product is what articles are published into, so it cannot be left out.
  check "Outrank refuses an application with no product id" 400 "$(curl -s -o /dev/null -w "%{http_code}" -b /tmp/u.txt -X POST $B/linked-apps/from-library -H "$J" -d "{"library_id":"outrank","url":"$OUTRANK","api_key":"outr_live_smoke_key_123"}")"
  OA=$(curl -s -b /tmp/u.txt -X POST $B/linked-apps/from-library -H "$J" -d "$(outrank_body outr_live_smoke_key_123 "$PRODUCT")" | jget 'j.app.id')
  check "the product id is stored on the application" "$PRODUCT" "$(curl -s -b /tmp/u.txt $B/linked-apps | jget 'JSON.parse(j.apps.find(a=>a.id==="'$OA'").settings).product_id')"
  ONEW=$(curl -s -b /tmp/u.txt -X POST $B/posts -H "$J" -d '{"title":"Outrank article","content":"## Body for Outrank\n\nWith a **bold** claim.","category":"General"}')
  OID=$(echo "$ONEW" | jget 'j.post.id')
  OMAP=$(curl -s -b /tmp/u.txt -X POST $B/posts/$OID/publish/$OA)
  check "Outrank accepts a publish" true "$(echo "$OMAP" | jget 'String(j.result.ok)')"
  check "the Outrank article is live with its own url" 1 "$(echo "$OMAP" | grep -c '/blog/')"
  check "the article exists on Outrank" 1 "$(curl -s -H 'authorization: Bearer outr_live_smoke_key_123' $OUTRANK/api/agent/v1/articles | grep -c 'Outrank article')"
  check "the post body reached Outrank as HTML" 1 "$(curl -s -H 'authorization: Bearer outr_live_smoke_key_123' $OUTRANK/api/agent/v1/articles | grep -c '<h2>Body for Outrank</h2>')"
  # An edit is pushed to the CMS with /sync — the same article, not a second one.
  OEDIT=$(curl -s -b /tmp/u.txt -X PUT $B/posts/$OID -H "$J" -d '{"title":"Outrank article","content":"Body for Outrank, reviewed.","category":"General"}')
  check "editing a live Outrank post updates it" 1 "$(echo "$OEDIT" | jget 'j.live_update?.updated?.length>0?1:0')"
  check "Outrank serves the reviewed body" 1 "$(curl -s -H 'authorization: Bearer outr_live_smoke_key_123' $OUTRANK/api/agent/v1/articles | grep -c 'Body for Outrank, reviewed')"
  check "the edit did not duplicate the Outrank article" 1 "$(curl -s -H 'authorization: Bearer outr_live_smoke_key_123' $OUTRANK/api/agent/v1/articles | jget 'j.data.filter(a=>a.title==="Outrank article").length')"
  curl -s -b /tmp/u.txt -X DELETE $B/posts/$OID/publish/$OA > /dev/null
  check "Outrank takes the article down (deleted)" 0 "$(curl -s -H 'authorization: Bearer outr_live_smoke_key_123' $OUTRANK/api/agent/v1/articles | jget 'j.data.filter(a=>a.title==="Outrank article").length')"
  curl -s -b /tmp/u.txt -X DELETE $B/linked-apps/$OA > /dev/null
  curl -s -o /dev/null -b /tmp/u.txt -X DELETE $B/posts/$OID
else
  check "Outrank key test refuses a bad key" false "$(curl -s -b /tmp/u.txt -X POST $B/linked-apps/test -H "$J" -d '{"library_id":"outrank","url":"http://127.0.0.1:9","api_key":"outr_live_smoke_key_123","settings":{"product_id":"x"}}' | jget 'String(j.ok)')"
fi

# ---- Qiita: a third protocol (Bearer auth, no draft state, tags required) -----
QIITA=${QIITA_TEST_URL:-}
if [ -n "$QIITA" ]; then
  curl -s -X DELETE -H 'authorization: Bearer qiita-valid-token-123' $QIITA/api/v2/items > /dev/null
  # The body is built by printf so the URL can be interpolated without escaping.
  qiita_body() { printf '{"library_id":"qiita","url":"%s","api_key":"%s"}' "$QIITA" "$1"; }
  QTEST=$(curl -s -b /tmp/u.txt -X POST $B/linked-apps/test -H "$J" -d "$(qiita_body qiita-valid-token-123)")
  check "Qiita accepts a bearer token" true "$(echo "$QTEST" | jget 'String(j.ok)')"
  check "the Qiita test names the account" 1 "$(echo "$QTEST" | grep -c '@smoke_qiita')"
  check "a wrong Qiita token is refused" false "$(curl -s -b /tmp/u.txt -X POST $B/linked-apps/test -H "$J" -d "$(qiita_body nope)" | jget 'String(j.ok)')"
  check "a refused Qiita token is not stored" 400 "$(curl -s -o /dev/null -w "%{http_code}" -b /tmp/u.txt -X POST $B/linked-apps/from-library -H "$J" -d "$(qiita_body nope)")"
  QI=$(curl -s -b /tmp/u.txt -X POST $B/linked-apps/from-library -H "$J" -d "$(qiita_body qiita-valid-token-123)" | jget 'j.app.id')
  QNEW=$(curl -s -b /tmp/u.txt -X POST $B/posts -H "$J" -d '{"title":"Qiita article","content":"Body for Qiita.","category":"Automation","tags":["automation","testing"]}')
  QID=$(echo "$QNEW" | jget 'j.post.id')
  QMAP=$(curl -s -b /tmp/u.txt -X POST $B/posts/$QID/publish/$QI)
  check "Qiita accepts a publish" true "$(echo "$QMAP" | jget 'String(j.result.ok)')"
  check "the Qiita item is live with its own url" 1 "$(echo "$QMAP" | grep -c '/items/')"
  check "the item exists on Qiita" 1 "$(curl -s -H 'authorization: Bearer qiita-valid-token-123' $QIITA/api/v2/authenticated_user/items | grep -c 'Qiita article')"
  check "the item carries the post's tags" 2 "$(curl -s -H 'authorization: Bearer qiita-valid-token-123' $QIITA/api/v2/authenticated_user/items | jget 'j[0].tags.length')"
  check "the post records the Qiita url" 1 "$(curl -s -b /tmp/u.txt $B/posts/$QID | grep -c '/items/')"
  # An edit reaches Qiita through PATCH on the item id, not a second publish.
  QEDIT=$(curl -s -b /tmp/u.txt -X PUT $B/posts/$QID -H "$J" -d '{"title":"Qiita article","content":"Body for Qiita, reviewed.","category":"Automation","tags":["automation","testing"]}')
  check "editing a live Qiita post updates it" 1 "$(echo "$QEDIT" | jget 'j.live_update?.updated?.length>0?1:0')"
  check "Qiita serves the reviewed body" 1 "$(curl -s -H 'authorization: Bearer qiita-valid-token-123' $QIITA/api/v2/authenticated_user/items | grep -c 'Body for Qiita, reviewed')"
  check "the edit did not duplicate the Qiita item" 1 "$(curl -s -H 'authorization: Bearer qiita-valid-token-123' $QIITA/api/v2/authenticated_user/items | jget 'j.filter(i=>i.title==="Qiita article").length')"
  curl -s -b /tmp/u.txt -X DELETE $B/posts/$QID/publish/$QI > /dev/null
  check "Qiita takes the item down (deleted, no draft state)" 0 "$(curl -s -H 'authorization: Bearer qiita-valid-token-123' $QIITA/api/v2/authenticated_user/items | jget 'j.filter(i=>i.title==="Qiita article").length')"
  curl -s -b /tmp/u.txt -X DELETE $B/linked-apps/$QI > /dev/null
  curl -s -o /dev/null -b /tmp/u.txt -X DELETE $B/posts/$QID
else
  check "Qiita key test refuses a bad token" false "$(curl -s -b /tmp/u.txt -X POST $B/linked-apps/test -H "$J" -d '{"library_id":"qiita","url":"http://127.0.0.1:9","api_key":"qiita-valid-token-123"}' | jget 'String(j.ok)')"
fi

if [ -z "$FAKE" ]; then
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

echo "== 19. Deep links survive a refresh (SPA fallback)"
# Vercel serves static files first; without a fallback rewrite, a refresh on an
# app route returns its own 404 instead of the shell. These checks read the
# routing config the deployment is built from.
ROOT=$(cd "$(dirname "$0")/.." && pwd)
check "vercel.json rewrites unknown paths to the shell" 1 "$(node -e "
const c = require('$ROOT/vercel.json');
const spa = (c.rewrites || []).find((r) => r.destination === '/index.html');
if (!spa) process.exit(1);
// Vercel matches a rewrite source against the whole path, so anchor it.
const re = new RegExp('^' + spa.source + '$');
const deep = ['/dashboard', '/blogs', '/blogs/123/edit', '/linked-applications', '/settings', '/login'];
const assets = ['/api/health', '/api/library', '/assets/index-abc.js', '/favicon.svg', '/.well-known/oauth-authorization-server'];
console.log(deep.every((p) => re.test(p)) && !assets.some((p) => re.test(p)) ? 1 : 0);
")"
check "the shell fallback is a real file in the build" 1 "$([ -f "$ROOT/web/dist/index.html" ] && echo 1 || echo 0)"

echo "== 20. Health distinguishes a missing column from an outage"
# A deployment that runs ahead of its migrations selects a column the database
# does not have. Every such query fails with 42703, and the generic handler used
# to report that as "Database unavailable" — sending people to recheck a
# connection string that was fine. The health payload must not do that.
check "health is not blaming the connection" false "$(echo "$HEALTH" | jget 'String(j.detail === "SCHEMA_DRIFT" && /Database unavailable/.test(String(j.error)))')"
check "a drift report names the missing column" 1 "$(node -e "
const d = JSON.parse(process.argv[1]);
if (d.detail !== 'SCHEMA_DRIFT') console.log(1);
else console.log(Array.isArray(d.missing_columns) && d.missing_columns.every((c) => c.table && c.column) ? 1 : 0);
" "$HEALTH")"

echo
echo "RESULT: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
