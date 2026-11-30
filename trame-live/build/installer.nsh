; Windows : autorise Trame Live dans le pare-feu (réseaux privés uniquement)
; pour que la TV, l'iPad et les téléphones du studio puissent afficher les photos.
!macro customInstall
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Trame Live"'
  nsExec::Exec 'netsh advfirewall firewall add rule name="Trame Live" dir=in action=allow program="$INSTDIR\Trame Live.exe" enable=yes profile=private'
!macroend

!macro customUnInstall
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Trame Live"'
!macroend
