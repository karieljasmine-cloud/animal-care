@echo off
rem ---------------------------------------------------------------
rem  Called by Windows Task Scheduler. Runs "npm run backup".
rem  See docs/backup.md (Japanese) for what this is and how to stop it.
rem  Result log: the .txt file in backups\ (see docs/backup.md)
rem  Error output of the last run: backups\last-run.log
rem ---------------------------------------------------------------
cd /d "%~dp0.."
call npm run backup > "backups\last-run.log" 2>&1
exit /b %errorlevel%
