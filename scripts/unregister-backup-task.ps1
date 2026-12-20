# 毎日のバックアップの自動実行をやめる（登録を消すだけ。
# すでに取ったバックアップのファイルは消さない）。
#
#   & ".\scripts\unregister-backup-task.ps1"

$ErrorActionPreference = 'Stop'

$taskName = 'animal-care 記録の自動バックアップ'

$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($existing) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    Write-Output '自動実行の登録を消しました（バックアップのファイルはそのままです）'
} else {
    Write-Output '登録はありませんでした'
}
