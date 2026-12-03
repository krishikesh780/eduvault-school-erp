# Configure Identity Platform password-reset emails for smartweb.selectionaim.com.
# Sets: callbackUri (our own reset page), reply-to, APP_NAME and clean templates.
param(
    [string]$Project = "eduvault-school-erp",
    [string]$BaseUrl = "https://smartweb.selectionaim.com",
    [string]$ReplyTo = "info.selectionaim@gmail.com"
)

$ErrorActionPreference = "Stop"
$token = gcloud auth print-access-token

$body = @{
    notification = @{
        sendEmail = @{
            callbackUri = "$BaseUrl/reset-password"
            resetPasswordTemplate = @{
                senderLocalPart = "noreply"
                subject         = "Reset your EduVault password"
                bodyFormat      = "HTML"
                replyTo         = $ReplyTo
                body            = @"
<div style="font-family:Segoe UI,Arial,sans-serif;color:#1D2B4F;line-height:1.6">
  <h2 style="margin:0 0 8px">Reset your EduVault password</h2>
  <p>Hello,</p>
  <p>We received a request to reset the password for <strong>%EMAIL%</strong>.</p>
  <p><a href="%LINK%" style="display:inline-block;background:#EE6330;color:#fff;text-decoration:none;padding:11px 22px;border-radius:999px;font-weight:600">Set a new password</a></p>
  <p style="font-size:13px;color:#5b6b8c">This link works once and expires shortly. If you did not ask for this, you can safely ignore this email — your password stays unchanged.</p>
  <p style="font-size:13px;color:#5b6b8c">Need help? Reply to this email or write to $ReplyTo.</p>
  <p style="font-size:13px;color:#5b6b8c">— EduVault by Selection AIM</p>
</div>
"@
            }
        }
    }
} | ConvertTo-Json -Depth 8

$tmp = Join-Path $env:TEMP "ip-email.json"
$body | Out-File -Encoding utf8 $tmp
$mask = "notification.sendEmail.callbackUri,notification.sendEmail.resetPasswordTemplate"
$url = "https://identitytoolkit.googleapis.com/admin/v2/projects/$Project/config?updateMask=$mask"
$code = curl.exe -s -o NUL -w "%{http_code}" -X PATCH `
    -H "Authorization: Bearer $token" `
    -H "x-goog-user-project: $Project" `
    -H "Content-Type: application/json" `
    --data-binary "@$tmp" $url
Remove-Item $tmp -Force
Write-Host "updateMask PATCH -> HTTP $code"

$check = curl.exe -s -H "Authorization: Bearer $token" -H "x-goog-user-project: $Project" `
    "https://identitytoolkit.googleapis.com/admin/v2/projects/$Project/config" | ConvertFrom-Json
Write-Host "callbackUri : $($check.notification.sendEmail.callbackUri)"
Write-Host "replyTo     : $($check.notification.sendEmail.resetPasswordTemplate.replyTo)"
Write-Host "subject     : $($check.notification.sendEmail.resetPasswordTemplate.subject)"
