; SYNCORA Connector installer (Inno Setup 6)
; Build:  ISCC.exe installer\SyncoraConnector.iss
; Needs:  dotnet publish -c Release -r win-x64 --self-contained true -p:PublishSingleFile=false -o publish\installer-input

#define AppName "SYNCORA Connector"
#define AppVersion "3.2.53"
#ifndef PublishDir
  #define PublishDir "..\publish\installer-input"
#endif
#define AppExe "SyncoraConnector.exe"

[Setup]
AppId={{9C4B7E51-2F4A-4C8D-9B3E-6A1D5F8E7C20}
AppMutex=Local\TallyLink
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=Shaurya Ltd
AppPublisherURL=https://tallyonmob.vercel.app
AppSupportURL=https://tallyonmob.vercel.app/support
AppUpdatesURL=https://tallyonmob.vercel.app
DefaultDirName={localappdata}\SyncoraConnector
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=..\publish\installer
OutputBaseFilename=SyncoraConnector-Setup-{#AppVersion}
SetupIconFile=..\app_icon.ico
UninstallDisplayIcon={app}\{#AppExe}
ChangesAssociations=yes
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=yes
RestartApplications=no
VersionInfoVersion={#AppVersion}

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Additional icons:"

[Files]
Source: "{#PublishDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs; Excludes: "*.pdb,\appsettings.json"
Source: "{#PublishDir}\appsettings.json"; DestDir: "{app}"; Flags: onlyifdoesntexist
Source: "{#PublishDir}\appsettings.json"; DestDir: "{app}"; DestName: "connector.defaults.json"; Flags: ignoreversion
Source: "..\app_icon.ico"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\{#AppExe}"; IconFilename: "{app}\app_icon.ico"
Name: "{group}\Uninstall {#AppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; IconFilename: "{app}\app_icon.ico"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueName: "SyncoraConnector"; ValueType: string; ValueData: """{app}\{#AppExe}"" /auto"; Flags: uninsdeletevalue

[Run]
Filename: "{app}\{#AppExe}"; Description: "Launch {#AppName}"; Flags: nowait postinstall skipifsilent

[Code]
function ConnectorRunning: Boolean;
begin
  Result := CheckForMutexes('Local\TallyLink');
end;

function InitializeSetup: Boolean;
var
  I: Integer;
begin
  Result := True;
  { Allow the outgoing connector to shut down before Setup checks AppMutex. }
  if ExpandConstant('{param:SYNCORARESTART|legacy}') <> 'legacy' then
    for I := 1 to 100 do begin
      if not ConnectorRunning then Exit;
      Sleep(150);
    end;
end;

function RestartRequested: Boolean;
var
  Mode, ScriptPath, ScriptText: String;
  ScriptBytes: AnsiString;
begin
  Result := False;
  if not WizardSilent then Exit;
  Mode := ExpandConstant('{param:SYNCORARESTART|legacy}');
  if Mode <> 'legacy' then begin
    Result := Mode = '1';
    Exit;
  end;

  { Older updaters specify restart only in their batch file. Never execute
    its contents or take an executable path from it. }
  ScriptPath := ExpandConstant('{localappdata}\Syncora\updates\apply-update.cmd');
  if not LoadStringFromFile(ScriptPath, ScriptBytes) then Exit;
  ScriptText := String(ScriptBytes);
  Result := (Pos(ExtractFileName(ExpandConstant('{srcexe}')) + '" /VERYSILENT', ScriptText) > 0)
    and (Pos(#13#10 + 'start "" "', ScriptText) > 0);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Attempt, I, ResultCode: Integer;
  AppDir: String;
begin
  if CurStep <> ssDone then Exit;
  if not RestartRequested then Exit;
  AppDir := ExpandConstant('{app}');
  for Attempt := 1 to 3 do begin
    if ConnectorRunning then Exit;
    Log(Format('SYNCORA restart attempt %d', [Attempt]));
    if Exec(AppDir + '\{#AppExe}', '', AppDir, SW_SHOWNORMAL, ewNoWait, ResultCode) then begin
      for I := 1 to 40 do begin
        Sleep(250);
        if ConnectorRunning then begin
          Sleep(1500);
          if ConnectorRunning then begin
            Log('SYNCORA acquired the application mutex.');
            Exit;
          end;
          Break;
        end;
      end;
    end else
      Log(Format('SYNCORA launch failed: %d', [ResultCode]));
    Sleep(1000);
  end;
  MsgBox('SYNCORA was updated but could not confirm startup. Open SYNCORA Connector from the Start menu.', mbInformation, MB_OK);
end;
