$ErrorActionPreference = 'Stop'
$taskName = 'animal-care 記録の自動バックアップ'
Start-ScheduledTask -TaskName $taskName
Write-Output 'いま動かしてみました。終わるまで待ちます...'
for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 2
    if ((Get-ScheduledTask -TaskName $taskName).State -ne 'Running') {
        $info = Get-ScheduledTaskInfo -TaskName $taskName
        Write-Output ('終了コード: ' + $info.LastTaskResult + ' （0なら成功）')
        Write-Output ('最後に動いた時刻: ' + $info.LastRunTime)
        break
    }
}
