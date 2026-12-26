Option Explicit
Dim shell, fso, folder, command, hostExe
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
folder = fso.GetParentFolderName(WScript.ScriptFullName)
hostExe = folder & "\host\FolioHost.exe"

' 1) 后台拉起本地服务（launch.ps1：读 service.json 复用或新起 node 进程）
shell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -File """ & folder & "\launch.ps1""", 0, False

' 2) 有 WebView2 宿主就开内嵌窗口，没有则回退默认浏览器
If fso.FileExists(hostExe) Then
  shell.Run """" & hostExe & """", 1, False
End If
