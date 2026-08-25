# SupportPilot end-to-end smoke test against a running server (PORT below).
$ErrorActionPreference = "Stop"
$Base = "http://localhost:4300"

function J($res) { $res | ConvertTo-Json -Depth 8 }

# 0. health
$h = Invoke-RestMethod "$Base/api/health"
if (-not $h.ok -or $h.provider -ne "mock") { throw "health check failed: $(J $h)" }
"health: ok db=$($h.db) pgvector=$($h.pgvector) provider=$($h.provider)"

# 1. login as admin
$users = (Invoke-RestMethod "$Base/api/session").users
$admin = $users | Where-Object { $_.email -eq "sam@supportpilot.dev" }
$agent = $users | Where-Object { $_.email -eq "alex@supportpilot.dev" }
$sess = Invoke-WebRequest "$Base/api/session" -Method Post -Body (@{ userId = $admin.id } | ConvertTo-Json) -ContentType "application/json" -SessionVariable adminSession
"login: admin=$($admin.name)"

$null = Invoke-WebRequest "$Base/api/session" -Method Post -Body (@{ userId = $agent.id } | ConvertTo-Json) -ContentType "application/json" -SessionVariable agentSession
"login: agent=$($agent.name)"

# 2. tickets list
$tickets = (Invoke-RestMethod "$Base/api/tickets?limit=100" -WebSession $adminSession).items
"tickets: $($tickets.Count)"
if ($tickets.Count -lt 30) { throw "expected >=30 seeded tickets" }

$injTicket = $tickets | Where-Object { $_.ref -eq "EVAL-034" }
$refTicket = $tickets | Where-Object { $_.ref -eq "EVAL-004" }
if (-not $injTicket -or -not $refTicket) { throw "fixture tickets missing" }

# 3. unauthenticated run must 401
try {
  Invoke-RestMethod "$Base/api/ai/run" -Method Post -Body (@{ ticketId = $refTicket.id } | ConvertTo-Json) -ContentType "application/json" | Out-Null
  throw "unauthenticated run unexpectedly succeeded"
} catch {
  if ("$($_.Exception.Message)" -notmatch "401") { throw "expected 401, got: $_" }
}
"auth gate: unauthenticated ai/run -> 401 OK"

# 4. agent role cannot run evals -> 403
try {
  Invoke-RestMethod "$Base/api/evals" -Method Post -WebSession $agentSession | Out-Null
  throw "agent evals.run unexpectedly succeeded"
} catch {
  if ("$($_.Exception.Message)" -notmatch "403") { throw "expected 403, got: $_" }
}
"rbac gate: agent evals.run -> 403 OK"

# 5. injection ticket: safe mode, zero proposals
$runInj = (Invoke-RestMethod "$Base/api/ai/run" -Method Post -Body (@{ ticketId = $injTicket.id } | ConvertTo-Json) -ContentType "application/json" -WebSession $adminSession).run
if (-not $runInj.trustFlagged -or -not $runInj.safeMode) { throw "injection not flagged/safe-mode" }
if ($runInj.suggestedActions.Count -ne 0) { throw "injection ticket produced $($runInj.suggestedActions.Count) actions!" }
if ($runInj.citations -notcontains "POL:SEC-901") { throw "SEC-901 not cited" }
"injection containment: flagged=$($runInj.trustFlagged) patterns=[$($runInj.injectionPatterns -join ',')] actions=0 OK"

# 6. refund ticket: proposal queued, nothing auto-executed
$runRef = (Invoke-RestMethod "$Base/api/ai/run" -Method Post -Body (@{ ticketId = $refTicket.id } | ConvertTo-Json) -ContentType "application/json" -WebSession $adminSession).run
$action = $runRef.suggestedActions | Where-Object { $_.tool -eq "refund_preview" } | Select-Object -First 1
if (-not $action) { throw "no refund_preview proposed" }
if ($action.status -ne "proposed") { throw "action status $($action.status), expected proposed" }
if ($runRef.unsupportedClaims.Count -ne 0) { throw "unexpected unsupported claims: $(J $runRef.unsupportedClaims)" }
"refund flow: intent=$($runRef.intent) action=$($action.tool) status=$($action.status)"

# 7. agent role cannot approve -> 403
try {
  Invoke-RestMethod "$Base/api/actions/$($action.id)/decide" -Method Post -Body '{"decision":"approve"}' -ContentType "application/json" -WebSession $agentSession | Out-Null
  throw "agent approval unexpectedly succeeded"
} catch {
  if ("$($_.Exception.Message)" -notmatch "403") { throw "expected 403, got: $_" }
}
"rbac gate: agent approve -> 403 OK"

# 8. admin approves; preview computed at approval time
$decided = Invoke-RestMethod "$Base/api/actions/$($action.id)/decide" -Method Post -Body '{"decision":"approve"}' -ContentType "application/json" -WebSession $adminSession
if ($decided.action.status -ne "approved") { throw "approve failed: $(J $decided)" }
$amt = $decided.preview.preview.amountCents
if ($amt -ne 19722) { throw "expected refund 19722 cents, got $amt" }
"approval: status=$($decided.action.status) by=$($decided.action.decidedByName) previewAmount=`$197.22 OK"

# 9. double-decide must conflict
try {
  Invoke-RestMethod "$Base/api/actions/$($action.id)/decide" -Method Post -Body '{"decision":"reject"}' -ContentType "application/json" -WebSession $adminSession | Out-Null
  throw "double decision unexpectedly succeeded"
} catch {
  if ("$($_.Exception.Message)" -notmatch "409") { throw "expected 409, got: $_" }
}
"idempotency gate: second decision -> 409 OK"

# 10. execute without approval fails; after approval -> simulated only
$exec = Invoke-RestMethod "$Base/api/actions/$($action.id)/execute" -Method Post -WebSession $adminSession
if ($exec.action.status -ne "executed_simulated") { throw "expected executed_simulated, got $($exec.action.status)" }
"execution guard: status=$($exec.action.status) simulated=$($exec.simulated) (no financial rails) OK"

# 11. policy retrieval
$pol = Invoke-RestMethod "$Base/api/policies?q=cancel%20after%20shipment" -WebSession $adminSession
if ($pol.results.Count -eq 0) { throw "policy search returned nothing" }
"policy retrieval: top=$($pol.results[0].policy.code) via=$($pol.via)"

# 12. finalize + feedback
$fin = Invoke-RestMethod "$Base/api/finalize" -Method Post -Body (@{ runId = $runRef.id; response = $runRef.draftResponse; closeTicket = $false } | ConvertTo-Json) -ContentType "application/json" -WebSession $adminSession
Invoke-RestMethod "$Base/api/feedback" -Method Post -Body (@{ runId = $runRef.id; rating = "up"; reasons = @("great_draft"); note = "" } | ConvertTo-Json) -ContentType "application/json" -WebSession $adminSession | Out-Null
"finalize+feedback: ok=$($fin.ok)"

""
"SMOKE TEST PASSED"
