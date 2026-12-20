# 毎日のバックアップを Windows のタスクスケジューラに登録する。
#
#   & ".\scripts\register-backup-task.ps1"
#
# もう一度動かすと、前の登録を置き換える。
# やめたいときは scripts\unregister-backup-task.ps1 を動かす。

$ErrorActionPreference = 'Stop'

$taskName = 'animal-care 記録の自動バックアップ'
$cmd = Join-Path $PSScriptRoot 'backup.cmd'

if (-not (Test-Path $cmd)) {
    throw "backup.cmd が見つかりません: $cmd"
}

$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($existing) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    Write-Output '前の登録を消して、登録し直します'
}

$action = New-ScheduledTaskAction -Execute $cmd
$trigger = New-ScheduledTaskTrigger -Daily -At '21:00'
$settings = New-ScheduledTaskSettingsSet `
    -StartWhenAvailable `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Hours 1)

Register-ScheduledTask `
    -TaskName $taskName `
    -Action $action `
    -Trigger $trigger `
    -Settings $settings `
    -Description '保護動物管理アプリの記録を毎日バックアップします。保存先は animal-care\backups フォルダ。' | Out-Null

Write-Output '登録しました'
Get-ScheduledTask -TaskName $taskName | Format-List TaskName, State
Write-Output ('次に動く予定: ' + (Get-ScheduledTaskInfo -TaskName $taskName).NextRunTime)
