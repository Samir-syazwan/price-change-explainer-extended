; Inno Setup script for the Windows installer (DEVELOPING.md, "Build the installer").
; Run installer\build.ps1: it builds the Nuxt server, stages everything in build\installer and then runs
;   iscc /DAppVersion=1.0.0 installer\PriceChangeExplainerExtended.iss
; Output: dist\PriceChangeExplainerExtended-Setup-<version>.exe
;
; The installer holds: the Node.js runtime (node.exe), the built server and page (.output), the launcher, the prompts
; and the small fictional sample. It never holds a key, .env, accounts, a database, logs or the full legacy data.
; The user's settings, database and logs live in %APPDATA%\PriceChangeExplainerExtended, outside the install folder,
; so an update keeps them; the uninstaller asks before removing them (default: keep).

#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#define AppName "Price Change Explainer Extended"
#define DataFolder "PriceChangeExplainerExtended"
#define Stage "..\build\installer"

[Setup]
AppId={{9F2B4C61-7D3E-4A8B-B5C2-1E6F0A9D3C47}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=price-change-explainer-extended (Capstone 1, Scenario 2)
DefaultDirName={autopf}\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
; per-user install: no administrator rights needed
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\dist
OutputBaseFilename=PriceChangeExplainerExtended-Setup-{#AppVersion}
SetupIconFile=app.ico
UninstallDisplayIcon={app}\app.ico
LicenseFile=..\LICENSE
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes

[Files]
Source: "{#Stage}\node\node.exe"; DestDir: "{app}\node"; Flags: ignoreversion
Source: "{#Stage}\app\*"; DestDir: "{app}\app"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#Stage}\launcher.mjs"; DestDir: "{app}"; Flags: ignoreversion
Source: "app.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Stage}\prompts\*.md"; DestDir: "{app}\prompts"; Attribs: readonly; Flags: ignoreversion overwritereadonly uninsremovereadonly
Source: "{#Stage}\sample_data\exports\*"; DestDir: "{app}\sample_data\exports"; Attribs: readonly; Flags: ignoreversion recursesubdirs overwritereadonly uninsremovereadonly
Source: "{#Stage}\sample_data\company_files\*"; DestDir: "{app}\sample_data\company_files"; Attribs: readonly; Flags: ignoreversion recursesubdirs createallsubdirs overwritereadonly uninsremovereadonly
Source: "..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\node\node.exe"; Parameters: """{app}\launcher.mjs"""; WorkingDir: "{app}"; IconFilename: "{app}\app.ico"
Name: "{group}\Uninstall {#AppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\node\node.exe"; Parameters: """{app}\launcher.mjs"""; WorkingDir: "{app}"; IconFilename: "{app}\app.ico"

[Run]
Filename: "{app}\node\node.exe"; Parameters: """{app}\launcher.mjs"""; WorkingDir: "{app}"; Description: "Start {#AppName} now"; Flags: nowait postinstall skipifsilent

[Code]
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  DataDir: String;
begin
  if CurUninstallStep = usPostUninstall then
  begin
    DataDir := ExpandConstant('{userappdata}\{#DataFolder}');
    if DirExists(DataDir) then
      if MsgBox('Also remove my data?' #13#10 #13#10 +
                'This deletes your saved settings (including your AI key), the accounts, the database with every ' +
                'submission and the audit trail, the backups and the logs in ' + DataDir + '.',
                mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
        DelTree(DataDir, True, True, True);
  end;
end;
