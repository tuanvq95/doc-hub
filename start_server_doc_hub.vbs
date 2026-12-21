Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
CreateObject("WScript.Shell").Run "cmd /c cd /d """ & dir & """ && (where pythonw >nul 2>nul && pythonw manage.py start --background --quiet || pyw -3 manage.py start --background --quiet)", 0, False
