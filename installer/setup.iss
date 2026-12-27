; Installationsdatei. Aufruf über "npm run package", das Version und Quellordner übergibt.
; Installiert nur für den angemeldeten Benutzer, deshalb ohne Admin-Rechte.
[Setup]
AppId={{6B0E6C0B-7B1C-4C53-9E0E-3B4B6F6C2A71}
AppName=Quizi
AppVersion={#Version}
AppVerName=Quizi {#Version}
VersionInfoVersion={#Version}
; Bis 1.1 hieß das Programm MeinQuiz und lag in einem anderen Ordner.
UsePreviousAppDir=no
DefaultDirName={localappdata}\Programs\Quizi
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
DisableWelcomePage=yes
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
WizardStyle=modern
SetupIconFile=icon.ico
UninstallDisplayIcon={app}\Quizi.exe
ChangesAssociations=yes
; Ein laufendes Quizi beendet PrepareToInstall gezielt selbst.
CloseApplications=no
Compression=lzma2/max
SolidCompression=yes
OutputDir={#Output}
OutputBaseFilename=Quizi-Setup

[Languages]
Name: "de"; MessagesFile: "compiler:Languages\German.isl"

[InstallDelete]
; Dateinamen der Oberfläche ändern sich mit jeder Version.
Type: filesandordirs; Name: "{app}\programm\dist"
Type: filesandordirs; Name: "{localappdata}\Programs\MeinQuiz"
Type: files; Name: "{userprograms}\MeinQuiz.lnk"
Type: files; Name: "{userdesktop}\MeinQuiz.lnk"

[Files]
Source: "{#Source}\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Icons]
Name: "{userprograms}\Quizi"; Filename: "{app}\Quizi.exe"
Name: "{userdesktop}\Quizi"; Filename: "{app}\Quizi.exe"

[Registry]
Root: HKCU; Subkey: "Software\Classes\MeinQuiz.Quiz"; ValueType: none; Flags: deletekey
Root: HKCU; Subkey: "Software\Classes\.quiz"; ValueType: string; ValueData: "Quizi.Quiz"; Flags: uninsdeletevalue uninsdeletekeyifempty
Root: HKCU; Subkey: "Software\Classes\Quizi.Quiz"; ValueType: string; ValueData: "Quiz"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\Quizi.Quiz\DefaultIcon"; ValueType: string; ValueData: "{app}\Quizi.exe,0"
Root: HKCU; Subkey: "Software\Classes\Quizi.Quiz\shell\open\command"; ValueType: string; ValueData: """{app}\Quizi.exe"" ""%1"""

[Run]
Filename: "{app}\Quizi.exe"; Description: "Quizi starten"; Flags: postinstall nowait skipifsilent

[Code]
{ Beendet nur Programme aus dem Installationsordner. Das Startprogramm zuerst, sonst meldet es einen Absturz. }
procedure StopRunning;
var
  Folder, Old, Script: String;
  Code: Integer;
begin
  Folder := ExpandConstant('{app}') + '\';
  StringChangeEx(Folder, '''', '''''', True);
  Old := ExpandConstant('{localappdata}\Programs\MeinQuiz\');
  StringChangeEx(Old, '''', '''''', True);
  Script := 'foreach ($n in ''Quizi'',''MeinQuiz'',''node'',''cloudflared'') { Get-Process $n -ErrorAction SilentlyContinue | ' +
    'Where-Object { $_.Path -and ($_.Path.StartsWith(''' + Folder + ''', ''OrdinalIgnoreCase'') -or $_.Path.StartsWith(''' + Old + ''', ''OrdinalIgnoreCase'')) } | Stop-Process -Force }; Start-Sleep -Milliseconds 700';
  Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'), '-NoProfile -NonInteractive -Command "' + Script + '"', '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopRunning;
  Result := '';
end;

{ Fragt, ob auch Quizze, Schlüssel und Protokoll weg sollen. Ohne Rückfrage (/SILENT) bleibt alles erhalten. }
function WantsDataDeleted: Boolean;
begin
  Result := False;
  if UninstallSilent then Exit;
  if not (DirExists(ExpandConstant('{userappdata}\Quizi')) or DirExists(ExpandConstant('{userappdata}\MeinQuiz'))) then Exit;
  Result := MsgBox('Auch deine Quizze und Einstellungen löschen?' + #13#10#13#10 +
    'Das lässt sich nicht rückgängig machen.', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES;
end;

procedure DeleteData(Folder: String);
begin
  if DirExists(Folder) and not DelTree(Folder, True, True, True) then
    MsgBox('Einige Dateien ließen sich nicht löschen. Du findest sie hier:' + #13#10#13#10 + Folder, mbError, MB_OK);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  DeleteAll: Boolean;
begin
  if CurUninstallStep <> usUninstall then Exit;
  DeleteAll := WantsDataDeleted;
  { Erst beenden, sonst sind Protokoll und Quizze noch geöffnet. }
  StopRunning;
  if DeleteAll then
  begin
    DeleteData(ExpandConstant('{userappdata}\Quizi'));
    DeleteData(ExpandConstant('{userappdata}\MeinQuiz'));
  end;
end;
