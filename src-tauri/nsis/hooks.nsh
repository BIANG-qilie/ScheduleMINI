; 安装后把 schedulemini.exe 所在目录放进当前用户 PATH，并复制 Skill。
; 资源在 $INSTDIR\resources\cli\schedulemini.exe
; 以及 $INSTDIR\resources\skills\schedulemini\SKILL.md

!macro NSIS_HOOK_POSTINSTALL
  ReadEnvStr $R1 "USERPROFILE"
  CreateDirectory "$R1\.cursor\skills\schedulemini"
  CreateDirectory "$R1\.claude\skills\schedulemini"
  CopyFiles /SILENT "$INSTDIR\resources\skills\schedulemini\SKILL.md" "$R1\.cursor\skills\schedulemini\SKILL.md"
  CopyFiles /SILENT "$INSTDIR\resources\skills\schedulemini\SKILL.md" "$R1\.claude\skills\schedulemini\SKILL.md"

  ReadRegStr $0 HKCU "Environment" "Path"
  StrCpy $1 "$INSTDIR\resources\cli"
  Push "$0;"
  Push "$1;"
  Call ScheduleminiPathHas
  Pop $2
  StrCmp $2 "1" schedulemini_add_done
  StrCmp $0 "" 0 schedulemini_add_join
  StrCpy $0 "$1"
  Goto schedulemini_add_write
  schedulemini_add_join:
    StrCpy $0 "$0;$1"
  schedulemini_add_write:
    WriteRegStr HKCU "Environment" "Path" "$0"
    SendMessage 0xFFFF 0x001A 0 "STR:Environment" /TIMEOUT=5000
  schedulemini_add_done:
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ReadRegStr $0 HKCU "Environment" "Path"
  StrCmp $0 "" schedulemini_remove_done
  Push $0
  Push "$INSTDIR\resources\cli"
  ; 卸载段里的 Call 只能调用 un. 开头的函数。
  Call un.ScheduleminiPathRemove
  Pop $0
  WriteRegStr HKCU "Environment" "Path" "$0"
  SendMessage 0xFFFF 0x001A 0 "STR:Environment" /TIMEOUT=5000
  schedulemini_remove_done:
!macroend

; 栈：先压入被查找的串，再压入要找的片段。弹出 "1" 或 "0"。
Function ScheduleminiPathHas
  Exch $R0
  Exch
  Exch $R1
  Push $R2
  Push $R3
  Push $R4
  StrCpy $R4 "0"
  StrCmp $R0 "" schedulemini_has_done
  StrCmp $R1 "" schedulemini_has_done
  schedulemini_has_loop:
    StrLen $R2 $R0
    StrCpy $R3 $R1 $R2
    StrCmp $R3 $R0 0 schedulemini_has_shift
    StrCpy $R4 "1"
    Goto schedulemini_has_done
  schedulemini_has_shift:
    StrLen $R2 $R1
    IntCmp $R2 0 schedulemini_has_done schedulemini_has_done
    StrCpy $R1 $R1 "" 1
    Goto schedulemini_has_loop
  schedulemini_has_done:
    StrCpy $R0 $R4
    Pop $R4
    Pop $R3
    Pop $R2
    Pop $R1
    Exch $R0
FunctionEnd

; 栈：先压入 PATH，再压入要删的目录。弹出去掉该目录后的 PATH。
; 只给卸载段用，函数名必须以 un. 开头。
Function un.ScheduleminiPathRemove
  Exch $R0
  Exch
  Exch $R1
  Push $R2
  Push $R3
  Push $R4
  Push $R5
  StrCpy $R2 ""
  StrCmp $R1 "" schedulemini_remove_finish
  schedulemini_remove_loop:
    StrCmp $R1 "" schedulemini_remove_finish
    StrCpy $R3 ""
    schedulemini_remove_piece:
      StrCmp $R1 "" schedulemini_remove_take
      StrCpy $R4 $R1 1
      StrCmp $R4 ";" schedulemini_remove_cut
      StrCpy $R3 "$R3$R4"
      StrCpy $R1 $R1 "" 1
      Goto schedulemini_remove_piece
    schedulemini_remove_cut:
      StrCpy $R1 $R1 "" 1
    schedulemini_remove_take:
      StrCmp $R3 "" schedulemini_remove_loop
      StrCmp $R3 $R0 schedulemini_remove_loop
      StrCmp $R2 "" 0 schedulemini_remove_append
      StrCpy $R2 $R3
      Goto schedulemini_remove_loop
    schedulemini_remove_append:
      StrCpy $R2 "$R2;$R3"
      Goto schedulemini_remove_loop
  schedulemini_remove_finish:
    StrCpy $R0 $R2
    Pop $R5
    Pop $R4
    Pop $R3
    Pop $R2
    Pop $R1
    Exch $R0
FunctionEnd
