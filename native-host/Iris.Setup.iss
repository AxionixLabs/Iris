#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef AssemblyVersion
  #define AssemblyVersion "0.0.0.0"
#endif
#ifndef VersionFolder
  #define VersionFolder "0.0.0-00000000"
#endif
#ifndef LauncherExe
  #define LauncherExe "Iris.exe"
#endif
#ifndef PayloadDir
  #define PayloadDir "payload"
#endif
#ifndef OutputDir
  #define OutputDir "dist"
#endif
#ifndef OutputBaseFilename
  #define OutputBaseFilename "Iris-Setup"
#endif
#ifndef IconFile
  #define IconFile "Iris.ico"
#endif

[Setup]
AppId={{7C8F9D4A-3B51-4E6E-A49E-2F1E6B7D9C12}
AppName=Iris
AppVersion={#AppVersion}
AppVerName=Iris {#AppVersion}
AppPublisher=Iris
VersionInfoVersion={#AssemblyVersion}
DefaultDirName={code:GetDefaultDir}
UsePreviousAppDir=yes
AppendDefaultDirName=yes
DirExistsWarning=no
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
WizardStyle=modern dynamic
SetupIconFile={#IconFile}
UninstallDisplayIcon={app}\Iris.exe
UninstallDisplayName=Iris
AppMutex=Local\Iris.Native.SingleInstance
CloseApplications=yes
CloseApplicationsFilter=*.exe,*.dll
RestartApplications=no
Compression=lzma2
SolidCompression=yes
ShowLanguageDialog=no
OutputDir={#OutputDir}
OutputBaseFilename={#OutputBaseFilename}

[Languages]
Name: "chinesesimplified"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "{#LauncherExe}"; DestDir: "{app}"; DestName: "Iris.exe"; Flags: ignoreversion
Source: "{#PayloadDir}\*"; DestDir: "{app}\App\{#VersionFolder}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\Iris"; Filename: "{app}\Iris.exe"; WorkingDir: "{app}"; Comment: "Iris 桌面效率工具箱"
Name: "{autodesktop}\Iris"; Filename: "{app}\Iris.exe"; WorkingDir: "{app}"; Comment: "Iris 桌面效率工具箱"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Iris"; ValueType: string; ValueName: "InstallLocation"; ValueData: "{app}"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Iris"; Flags: uninsdeletekeyifempty

[UninstallDelete]
Type: filesandordirs; Name: "{app}\App"
Type: files; Name: "{app}\current.json"
Type: files; Name: "{app}\pending-update.json"
Type: files; Name: "{app}\Iris.Uninstall.exe"
Type: files; Name: "{app}\*.bak"
Type: files; Name: "{app}\*.new-*"

[Run]
Filename: "{app}\Iris.exe"; Description: "{cm:LaunchProgram,Iris}"; Flags: nowait postinstall skipifsilent unchecked

[Code]
var
  DeleteUserData: Boolean;

function HasCmdLineSwitch(const Name: string): Boolean;
var
  I: Integer;
begin
  Result := False;
  for I := 1 to ParamCount do
  begin
    if CompareText(ParamStr(I), Name) = 0 then
    begin
      Result := True;
      Exit;
    end;
  end;
end;

function GetDefaultDir(Param: string): string;
var
  SavedRoot: string;
begin
  if RegQueryStringValue(HKCU, 'Software\Iris', 'InstallLocation', SavedRoot) then
  begin
    SavedRoot := Trim(SavedRoot);
    if SavedRoot <> '' then
    begin
      Result := SavedRoot;
      Exit;
    end;
  end;
  Result := ExpandConstant('{autopf}\Iris');
end;

function DirectoryHasOtherFiles(const DirPath: string): Boolean;
var
  FindRec: TFindRec;
begin
  Result := False;
  if not DirExists(DirPath) then Exit;
  if FileExists(AddBackslash(DirPath) + 'Iris.exe') or
     FileExists(AddBackslash(DirPath) + 'current.json') or
     FileExists(AddBackslash(DirPath) + 'unins000.exe') then
    Exit;

  if FindFirst(AddBackslash(DirPath) + '*', FindRec) then
  begin
    try
      repeat
        if (FindRec.Name <> '.') and (FindRec.Name <> '..') then
        begin
          Result := True;
          Break;
        end;
      until not FindNext(FindRec);
    finally
      FindClose(FindRec);
    end;
  end;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  SelectedDir: string;
begin
  Result := True;
  if (CurPageID = wpSelectDir) and (not WizardSilent) then
  begin
    SelectedDir := WizardDirValue;
    if DirectoryHasOtherFiles(SelectedDir) then
    begin
      Result := MsgBox(
        '所选目录中已存在其他文件：'#13#10 + SelectedDir + #13#10#13#10 +
        '建议为 Iris 单独选择空目录或新建子目录。确定要直接安装到此目录吗？',
        mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES;
    end;
  end;
end;

function EscapeJsonString(const Value: string): string;
var
  I: Integer;
  Ch: Char;
begin
  Result := '';
  for I := 1 to Length(Value) do
  begin
    Ch := Value[I];
    if Ch = '\' then
      Result := Result + '\\'
    else if Ch = '"' then
      Result := Result + '\"'
    else
      Result := Result + Ch;
  end;
end;

function ExtractJsonField(const JsonText, FieldName: string): string;
var
  Pattern: string;
  StartPos, I: Integer;
  Ch: Char;
  Escaped: Boolean;
begin
  Result := '';
  Pattern := '"' + FieldName + '"';
  StartPos := Pos(Pattern, JsonText);
  if StartPos = 0 then Exit;
  I := StartPos + Length(Pattern);
  while (I <= Length(JsonText)) and (JsonText[I] <> ':') do I := I + 1;
  I := I + 1;
  while (I <= Length(JsonText)) and ((JsonText[I] = ' ') or (JsonText[I] = #9) or (JsonText[I] = #13) or (JsonText[I] = #10)) do
    I := I + 1;
  if (I > Length(JsonText)) or (JsonText[I] <> '"') then Exit;
  I := I + 1;
  Escaped := False;
  while I <= Length(JsonText) do
  begin
    Ch := JsonText[I];
    if Escaped then
    begin
      if Ch = 'n' then Result := Result + #10
      else if Ch = 'r' then Result := Result + #13
      else if Ch = 't' then Result := Result + #9
      else Result := Result + Ch;
      Escaped := False;
    end
    else if Ch = '\' then
      Escaped := True
    else if Ch = '"' then
      Break
    else
      Result := Result + Ch;
    I := I + 1;
  end;
end;

function NormalizeDirCompare(const Path: string): string;
begin
  Result := Lowercase(RemoveBackslashUnlessRoot(Trim(Path)));
end;

procedure WriteCurrentJson(const InstallRoot, NewVersion, NewVersionPath: string);
var
  CurrentPath, TempPath, PreviousVersion, PreviousPath, ExistingText, JsonLine, Timestamp: string;
  AppRoot, KeepCurrent, KeepPrevious, Candidate: string;
  ExistingLines, OutLines: TArrayOfString;
  FindRec: TFindRec;
  I: Integer;
begin
  CurrentPath := AddBackslash(InstallRoot) + 'current.json';
  PreviousVersion := '';
  PreviousPath := '';
  if FileExists(CurrentPath) and LoadStringsFromFile(CurrentPath, ExistingLines) then
  begin
    ExistingText := '';
    for I := 0 to GetArrayLength(ExistingLines) - 1 do
      ExistingText := ExistingText + ExistingLines[I];
    PreviousVersion := ExtractJsonField(ExistingText, 'version');
    PreviousPath := ExtractJsonField(ExistingText, 'path');
    if NormalizeDirCompare(PreviousPath) = NormalizeDirCompare(NewVersionPath) then
    begin
      PreviousVersion := ExtractJsonField(ExistingText, 'previousVersion');
      PreviousPath := ExtractJsonField(ExistingText, 'previousPath');
    end;
  end;

  Timestamp := GetDateTimeString('yyyy-mm-dd"T"hh:nn:ss', '-', ':');
  JsonLine := '{' +
    '"version":"' + EscapeJsonString(NewVersion) + '",' +
    '"path":"' + EscapeJsonString(NewVersionPath) + '",' +
    '"previousVersion":"' + EscapeJsonString(PreviousVersion) + '",' +
    '"previousPath":"' + EscapeJsonString(PreviousPath) + '",' +
    '"updatedAt":"' + EscapeJsonString(Timestamp) + '"' +
    '}';
  SetArrayLength(OutLines, 1);
  OutLines[0] := JsonLine;

  TempPath := CurrentPath + '.new';
  if SaveStringsToUTF8FileWithoutBOM(TempPath, OutLines, False) then
  begin
    if FileExists(CurrentPath) then DeleteFile(CurrentPath);
    RenameFile(TempPath, CurrentPath);
  end;

  if FileExists(AddBackslash(InstallRoot) + 'pending-update.json') then
    DeleteFile(AddBackslash(InstallRoot) + 'pending-update.json');

  // Preserve up to current + previousPath rollback directory under App\
  if DirExists(AddBackslash(InstallRoot) + 'App') then
  begin
    AppRoot := AddBackslash(InstallRoot) + 'App';
    KeepCurrent := NormalizeDirCompare(NewVersionPath);
    KeepPrevious := NormalizeDirCompare(PreviousPath);
    if FindFirst(AddBackslash(AppRoot) + '*', FindRec) then
    begin
      try
        repeat
          if ((FindRec.Attributes and FILE_ATTRIBUTE_DIRECTORY) <> 0) and
             (FindRec.Name <> '.') and (FindRec.Name <> '..') then
          begin
            Candidate := AddBackslash(AppRoot) + FindRec.Name;
            if (NormalizeDirCompare(Candidate) <> KeepCurrent) and
               ((KeepPrevious = '') or (NormalizeDirCompare(Candidate) <> KeepPrevious)) and
               FileExists(AddBackslash(Candidate) + 'Iris.Native.exe') then
              DelTree(Candidate, True, True, True);
          end;
        until not FindNext(FindRec);
      finally
        FindClose(FindRec);
      end;
    end;
  end;
end;

procedure CleanupLegacyInstallerArtifacts(const InstallRoot: string);
var
  LegacyUninstaller: string;
begin
  if RegKeyExists(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\Iris') then
    RegDeleteKeyIncludingSubkeys(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\Iris');

  LegacyUninstaller := AddBackslash(InstallRoot) + 'Iris.Uninstall.exe';
  if FileExists(LegacyUninstaller) then
    DeleteFile(LegacyUninstaller);
end;

procedure UpdateStartupEntryIfPresent(const InstallRoot: string);
var
  ExistingValue: string;
begin
  if RegQueryStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Run', 'Iris', ExistingValue) then
    RegWriteStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Run', 'Iris',
      '"' + AddBackslash(InstallRoot) + 'Iris.exe"');
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  InstallRoot, VersionPath: string;
begin
  if CurStep = ssPostInstall then
  begin
    InstallRoot := ExpandConstant('{app}');
    VersionPath := AddBackslash(InstallRoot) + 'App\{#VersionFolder}';
    WriteCurrentJson(InstallRoot, '{#AppVersion}', VersionPath);
    CleanupLegacyInstallerArtifacts(InstallRoot);
    UpdateStartupEntryIfPresent(InstallRoot);
  end;
end;

function InitializeUninstall(): Boolean;
begin
  DeleteUserData := (ExpandConstant('{param:DELETEDATA|0}') <> '0') or HasCmdLineSwitch('/DELETEDATA');
  Result := True;
end;

procedure RemoveStartupEntryIfOwned(const InstallRoot: string);
var
  RunValue, ExecutablePath, Prefix: string;
begin
  if not RegQueryStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Run', 'Iris', RunValue) then
    Exit;
  RunValue := Trim(RunValue);
  if (Length(RunValue) >= 2) and (RunValue[1] = '"') then
  begin
    Delete(RunValue, 1, 1);
    if Pos('"', RunValue) > 0 then
      ExecutablePath := Copy(RunValue, 1, Pos('"', RunValue) - 1)
    else
      ExecutablePath := RunValue;
  end
  else
    ExecutablePath := RunValue;

  Prefix := Lowercase(AddBackslash(InstallRoot));
  if Copy(Lowercase(Trim(ExecutablePath)), 1, Length(Prefix)) = Prefix then
    RegDeleteValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Run', 'Iris');
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  InstallRoot: string;
begin
  if CurUninstallStep = usUninstall then
  begin
    if (not UninstallSilent) and (not DeleteUserData) then
    begin
      DeleteUserData := MsgBox(
        '是否同时删除已有配置和应用数据？'#13#10 +
        '（抓取的日志、录屏和截图输出文件不会被删除）',
        mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES;
    end;
  end
  else if CurUninstallStep = usPostUninstall then
  begin
    InstallRoot := ExpandConstant('{app}');
    RemoveStartupEntryIfOwned(InstallRoot);
    if DeleteUserData then
    begin
      DelTree(ExpandConstant('{userappdata}\Iris'), True, True, True);
      DelTree(ExpandConstant('{localappdata}\Iris'), True, True, True);
    end;
    RemoveDir(InstallRoot);
  end;
end;
