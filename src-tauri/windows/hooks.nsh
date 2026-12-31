; ACVX installer hooks (tauri.conf.json > bundle.windows.nsis.installerHooks).
;
; The ACVX service, its agent turns and their tools (MCP servers) run on runtime\node.exe and
; runtime\bin\acm-lazy.exe, which Windows will not let the installer overwrite while any of them runs ("Error opening file for
; writing ... node.exe"). Tauri only checks acvx.exe itself, so stop these first.
; The in-app updater (1.4.7+) waits until ACVX is idle before it starts the installer; this covers
; an installer started by hand while ACVX is open.

; Counts (or with "kill", first ends) the processes running one of those two; leaves the count in $1.
; The count comes back as the exit code (10 + count): without a console, PowerShell mixes progress
; records into its output, so the printed text cannot be trusted.
!macro ACVX_RUNTIME_PROCESSES ACTION
  ; the path reaches PowerShell through the environment, so no quoting of $INSTDIR is needed
  System::Call 'Kernel32::SetEnvironmentVariable(t "ACVX_NODE", t "$INSTDIR\runtime\node.exe")'
  System::Call 'Kernel32::SetEnvironmentVariable(t "ACVX_LAZY", t "$INSTDIR\runtime\bin\acm-lazy.exe")'
  !if "${ACTION}" == "kill"
    nsExec::Exec `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$ProgressPreference='SilentlyContinue'; Get-CimInstance Win32_Process | Where-Object { $$_.ExecutablePath -and @($$env:ACVX_NODE, $$env:ACVX_LAZY) -contains $$_.ExecutablePath } | ForEach-Object { taskkill.exe /PID $$_.ProcessId /T /F | Out-Null }; Start-Sleep -Milliseconds 1500"`
    Pop $0
  !endif
  nsExec::Exec `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$ProgressPreference='SilentlyContinue'; exit 10 + [Math]::Min(200, @(Get-CimInstance Win32_Process | Where-Object { $$_.ExecutablePath -and @($$env:ACVX_NODE, $$env:ACVX_LAZY) -contains $$_.ExecutablePath }).Count)"`
  Pop $0 ; 10 + count, or "error" / a low code when PowerShell could not run the query
  IntOp $1 $0 - 10
  ${If} $1 < 0
    StrCpy $1 0 ; cannot tell: the installer reports a locked file itself
  ${EndIf}
!macroend

!macro ACVX_STOP_RUNTIME
  Push $0
  Push $1
  Push $2
  StrCpy $2 0
  acvx_runtime_check:
    !insertmacro ACVX_RUNTIME_PROCESSES "count"
    ${If} $1 > 0
      ; passive (the in-app updater) and silent installs cannot ask: ACVX already chose to update
      ${If} $PassiveMode = 1
      ${OrIf} ${Silent}
        IntOp $2 $2 + 1
        ${If} $2 > 3
          Goto acvx_runtime_done
        ${EndIf}
        Goto acvx_runtime_kill
      ${EndIf}
      MessageBox MB_YESNOCANCEL|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "ACVX is still running in the background (processes: $1). A chat turn or an agent tool may be active, and ACVX must be closed before it can be updated.$\r$\n$\r$\nYes: close ACVX now (running chat turns are stopped).$\r$\nNo: I will close it myself, then check again.$\r$\nCancel: stop the installation." IDYES acvx_runtime_kill IDNO acvx_runtime_check
      Abort
    ${EndIf}
    Goto acvx_runtime_done
  acvx_runtime_kill:
    !insertmacro ACVX_RUNTIME_PROCESSES "kill"
    Goto acvx_runtime_check
  acvx_runtime_done:
  Pop $2
  Pop $1
  Pop $0
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro ACVX_STOP_RUNTIME
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro ACVX_STOP_RUNTIME
!macroend
