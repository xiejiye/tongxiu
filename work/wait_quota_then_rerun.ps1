# 等到次日 00:03（知乎自然日配额重置后）再补跑两套
$target = (Get-Date).Date.AddDays(1).AddMinutes(3)
$wait = ($target - (Get-Date)).TotalSeconds
if ($wait -gt 0) { Start-Sleep -Seconds ([int]$wait) }
Set-Location "E:\Alma\2026-11-25\chat-mww7kkzo"
& bash work/pending_quota_rerun.sh
