param([switch]$Install,[switch]$TestOnly,[switch]$Release)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$mode=if($Release){'release'}else{'debug'}
$exe=Join-Path $PSScriptRoot "client\src-tauri\target\$mode\atlas-coach.exe"
if(!(Test-Path $exe)){throw "Missing $exe"}
$root=if($Install){Join-Path $PSScriptRoot "app"}else{Join-Path $PSScriptRoot "stage"}
if((Test-Path $root) -and !(Test-Path (Join-Path $root '.atlas-tauri'))){throw 'Target is not an Atlas Coach Tauri installation.'}
if((Get-Process -Name AtlasCoachTauri -ErrorAction SilentlyContinue|Where-Object Path -eq (Join-Path $root 'AtlasCoachTauri.exe'))){throw 'Close the running Atlas Coach Tauri instance before updating.'}
if (!(Test-Path 'visualmania/dist/index.html')) { throw 'Run npm run build in client first.' }
$runtime=Join-Path $root 'runtime'
New-Item $runtime -ItemType Directory -Force | Out-Null
Set-Content (Join-Path $root '.atlas-tauri') 'Atlas Coach Tauri 1.1.2'
foreach($folder in "templates","static"){
    New-Item -ItemType Directory -Force "$runtime/$folder"|Out-Null
}
Copy-Item templates/atlas_shell.html,templates/authoring.html,templates/notebook.html "$runtime/templates" -Force
Copy-Item static/atlas-authoring.js,static/atlas-authoring.css,static/library.css,static/library.js "$runtime/static" -Force
Copy-Item studio.py,studio_io.py,notebook.py,plugins.py,standalone.py,luogu.json,host.py,ipc.py,sync.py,records.py,insights.py,coach.py $runtime -Force
if(Test-Path paths.json){Copy-Item paths.json $runtime -Force}
elseif(!(Test-Path "$runtime/paths.json")){ '{"python":"python.exe"}'|Set-Content "$runtime/paths.json" -Encoding ascii }
New-Item -ItemType Directory -Force "$runtime/plugins"|Out-Null
Copy-Item plugins/*.json "$runtime/plugins" -Force
New-Item -ItemType Directory -Force "$root/visualmania" | Out-Null
Copy-Item visualmania/dist/* "$root/visualmania" -Recurse -Force
Copy-Item visualmania/LICENSE "$root/visualmania/LICENSE.txt" -Force
Copy-Item visualmania/README.md "$root/visualmania/NOTICE.md" -Force
Copy-Item LICENSE,codex-login.ps1,TAURI.md,client/src-tauri/icons/icon.ico $root -Force
$destination=Join-Path $root 'AtlasCoachTauri.exe'
Copy-Item $exe $destination -Force
Copy-Item (Join-Path (Split-Path $exe) 'WebView2Loader.dll') $root -Force
Copy-Item webview/LICENSE.txt,webview/NOTICE.txt $root -Force
New-Item -ItemType Directory -Path (Join-Path $root 'licenses') -Force|Out-Null
foreach($dep in 'react','react-dom','scheduler','lucide-react'){
 Copy-Item "client/node_modules/$dep/LICENSE" (Join-Path $root "licenses/$dep.txt") -Force
}
if($TestOnly){
 $report=Join-Path $root 'screen-test.json'
 $start=Get-Date
 $proc=Start-Process -FilePath $destination -ArgumentList '--smoke' -WindowStyle Hidden -PassThru
 if(!$proc.WaitForExit(90000)){throw "Check test window PID $($proc.Id)"}
 if($proc.ExitCode -ne 0 -or !(Test-Path $report) -or (Get-Item $report).LastWriteTime -lt $start){throw "Native startup failed $($proc.ExitCode)"}
 $r=Get-Content $report -Raw|ConvertFrom-Json
 if($r.errors.Count -or !$r.dashboard.hero -or !$r.knowledge.branches -or $r.editor.gap -ne 0 -or $r.authoring.gap -ne 0 -or 'knowledge' -notin $r.messages.section -or 'authoring' -notin $r.messages.section){throw "Native UI test failed; see $report"}
 if(!$r.luoguInput -or !$r.market -or !$r.graph){throw "Missing Luogu preferences"}
 if($r.personalCheck.rows -and (!$r.personalCheck.opened -or $r.personalCheck.error -or $r.personalCheck.dark[1] -eq $r.personalCheck.light[1])){throw "Personal library check failed"}
 Get-Content $report
}
if($Install){
 $shortcutPath=Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Atlas Coach.lnk'
 $ws=New-Object -ComObject WScript.Shell
 $shortcut=$ws.CreateShortcut($shortcutPath)
 if(Test-Path $shortcutPath){
   if($shortcut.TargetPath -ne $destination){throw 'Unmanaged shortcut'}
   if(!(Test-Path (Join-Path $root 'previous.lnk'))){Copy-Item $shortcutPath (Join-Path $root 'previous.lnk')}
 }
 $shortcut.TargetPath=$destination
 $shortcut.WorkingDirectory=$root
 $shortcut.IconLocation=(Join-Path $root 'icon.ico')+',0'
 $shortcut.Save()
}
Write-Output $destination





