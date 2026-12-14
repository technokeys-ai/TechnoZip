!macro NSIS_HOOK_PREINSTALL
  ; If an older or same-version installation already exists, perform a clean silent uninstall first
  IfFileExists "$INSTDIR\uninstall.exe" 0 +5
    nsExec::ExecToLog '"$INSTDIR\technozip.exe" --uninstall-context-menu'
    ExecWait '"$INSTDIR\uninstall.exe" /S _?=$INSTDIR'
    Delete "$INSTDIR\uninstall.exe"
    Delete "$INSTDIR\technozip.exe"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Save the language chosen in the installer so TechnoZip starts in it by default
  StrCpy $0 "en"
  ${If} $LANGUAGE == 1025
    StrCpy $0 "ar"
  ${ElseIf} $LANGUAGE == 2052
    StrCpy $0 "zh"
  ${ElseIf} $LANGUAGE == 1034
    StrCpy $0 "es"
  ${ElseIf} $LANGUAGE == 1036
    StrCpy $0 "fr"
  ${ElseIf} $LANGUAGE == 1031
    StrCpy $0 "de"
  ${ElseIf} $LANGUAGE == 1055
    StrCpy $0 "tr"
  ${ElseIf} $LANGUAGE == 1049
    StrCpy $0 "ru"
  ${EndIf}
  WriteRegStr HKCU "Software\TechnoKeys\TechnoZip" "InstallLang" "$0"

  ; Automatically register Windows Explorer cascading context menu
  nsExec::ExecToLog '"$INSTDIR\technozip.exe" --install-context-menu'

  ; Notify Windows Shell to refresh taskbar & explorer icon cache immediately
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ; Cleanly remove Windows Explorer cascading context menu before uninstalling binary
  nsExec::ExecToLog '"$INSTDIR\technozip.exe" --uninstall-context-menu'
  DeleteRegKey HKCU "Software\TechnoKeys\TechnoZip"
!macroend
