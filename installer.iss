#define MyAppName "OMNI AGENT"
#define MyAppVersion "1.0.0"
#define MyAppPublisher "OMNI AGENT"
#define MyAppExeName "OMNI-Agent.exe"

[Setup]
AppId={{F4A94A28-3D4E-4DB4-9B71-4A80F3D54D52}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppComments=Read-only project analysis agent powered by Qoder Agent SDK
DefaultDirName={localappdata}\Programs\OMNI AGENT
DefaultGroupName=OMNI AGENT
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
WizardStyle=modern
UninstallDisplayIcon={app}\{#MyAppExeName}
UninstallDisplayName={#MyAppName}
Compression=lzma2
SolidCompression=yes
OutputDir=installer
OutputBaseFilename=OMNI-Agent-Setup-{#MyAppVersion}
SetupIconFile=assets\omni-agent.ico

[Files]
Source: "dist\OMNI-Agent\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "assets\logos\*.png"; DestDir: "{app}\assets\logos"; Flags: ignoreversion
Source: ".env.example"; DestDir: "{app}"; Flags: onlyifdoesntexist

[Icons]
Name: "{group}\OMNI AGENT 命令行"; Filename: "{win}\cmd.exe"; Parameters: "/K cd /d ""{app}"""; WorkingDir: "{app}"; IconFilename: "{app}\{#MyAppExeName}"
Name: "{group}\Uninstall OMNI AGENT"; Filename: "{uninstallexe}"
Name: "{autodesktop}\OMNI AGENT"; Filename: "{win}\cmd.exe"; Parameters: "/K cd /d ""{app}"""; WorkingDir: "{app}"; Tasks: desktopicon; IconFilename: "{app}\{#MyAppExeName}"

[Tasks]
Name: "desktopicon"; Description: "创建桌面快捷方式"; GroupDescription: "附加任务："; Flags: checkedonce
