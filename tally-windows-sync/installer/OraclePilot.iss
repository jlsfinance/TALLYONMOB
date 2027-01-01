; SYNCORA Oracle Pilot installer (Inno Setup 6)
; Pilot only. No shortcuts, autostart or automatic launch.
; Needs:  dotnet publish -c Release -r win-x64 --self-contained true -p:PublishSingleFile=false -o publish\installer-input

#define AppName "SYNCORA Oracle Pilot"
#ifndef AppVersion
#error Pilot version required
#endif
#ifndef PublishDir
  #error Pilot input required
#endif
#define AppExe "SyncoraOracleConnector.exe"

[Setup]
AppId={{2483084C-295F-4F99-B077-23C641129227}
AppMutex=Local\SyncoraOracle
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=Shaurya Ltd
AppPublisherURL=https://tallyonmob.com
AppSupportURL=https://tallyonmob.com/support
AppUpdatesURL=https://tallyonmob.com
DefaultDirName={localappdata}\SyncoraOraclePilot
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=..\publish\installer
OutputBaseFilename=OraclePilot-Setup-{#AppVersion}
SetupIconFile=..\app_icon.ico
UninstallDisplayIcon={app}\{#AppExe}
ChangesAssociations=no
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=no
RestartApplications=no
VersionInfoVersion={#AppVersion}

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Files]
Source: "{#PublishDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs; Excludes: "*.pdb,\appsettings.json"
Source: "{#PublishDir}\appsettings.json"; DestDir: "{app}"; Flags: onlyifdoesntexist
Source: "{#PublishDir}\appsettings.json"; DestDir: "{app}"; DestName: "connector.defaults.json"; Flags: ignoreversion
Source: "..\app_icon.ico"; DestDir: "{app}"; Flags: ignoreversion

