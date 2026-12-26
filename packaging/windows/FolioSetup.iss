#define AppName "Folio"
#define AppVersion "2.0.0"

[Setup]
AppId={{1C7D31F9-1961-4C67-8B15-7FC1C2A9A1A4}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=Folio
DefaultDirName={localappdata}\Programs\Folio
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesInstallIn64BitMode=x64
OutputDir=..\..\build\release
OutputBaseFilename=FolioSetup
SetupIconFile=..\..\assets\branding\folio.ico
UninstallDisplayIcon={app}\app\assets\branding\folio.ico
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
Uninstallable=yes

[Tasks]
Name: "desktopicon"; Description: "创建桌面快捷方式"; GroupDescription: "快捷方式："; Flags: unchecked
Name: "startup"; Description: "登录 Windows 后启动Folio"; GroupDescription: "可选启动项："; Flags: unchecked

[Files]
Source: "..\..\build\windows-stage\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\Folio"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\launch.vbs"""; IconFilename: "{app}\app\assets\branding\folio.ico"
Name: "{autodesktop}\Folio"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\launch.vbs"""; Tasks: desktopicon; IconFilename: "{app}\app\assets\branding\folio.ico"

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "FolioWorkbench"; ValueData: "{sys}\wscript.exe ""{app}\launch.vbs"""; Flags: uninsdeletevalue; Tasks: startup

[Run]
Filename: "{sys}\wscript.exe"; Parameters: """{app}\launch.vbs"""; Description: "启动Folio并打开首页"; Flags: postinstall nowait skipifsilent

[UninstallRun]
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\stop.ps1"""; Flags: runhidden waituntilterminated
