#Requires -Version 7.0
[CmdletBinding()]
param(
  [ValidateSet('Check','Status','Test','Bind','Resume','NotifyOn','NotifyOff','NotifyStatus','NotifyPreview','NotifyNow','NotifyRetry')][string]$Mode='Check',
  [switch]$ChangesOnly,
  [string]$EgoExe=(Join-Path $env:USERPROFILE '.local\share\ego\active_version_dir\ego-browser.exe')
)
$ErrorActionPreference='Stop'
$node=(Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
if(!$node){throw '请安装 Node.js 22.14 或更高版本，并添加到 PATH。'}
$root=$PSScriptRoot
$output=Join-Path $root 'output.mjs'
$local=Join-Path $root 'local'
$show=if($ChangesOnly){'changes'}else{'show'}
function Invoke-WatchNotice([string]$Action){
  if($Action -eq 'send' -and !(Test-Path -LiteralPath (Join-Path $local 'hermes.local.json'))){return}
  $exe=(Get-Command hermes.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
  & $node (Join-Path $root 'notify-cli.mjs') $Action $exe
  if($LASTEXITCODE){exit 4}
}
if($Mode -eq 'Status'){& $node $output $show;exit $LASTEXITCODE}
if($Mode -eq 'Test'){
  & $node --test --test-reporter=spec (Join-Path $root 'tests\*.test.mjs')
  exit $LASTEXITCODE
}
$null=New-Item -ItemType Directory -Force -Path $local
$lockPath=Join-Path $local 'watch.lock'
try{$lock=[IO.File]::Open($lockPath,'OpenOrCreate','ReadWrite','None')}catch [IO.IOException]{throw '已有巡检占用此目录，已跳过本次运行。'}
try {
  if($Mode -like 'Notify*'){
    $op=@{NotifyOn='enable';NotifyOff='disable';NotifyStatus='status';NotifyPreview='preview';NotifyNow='now';NotifyRetry='retry'}[$Mode]
    Invoke-WatchNotice $op
    return
  }
  if($Mode -eq 'Bind'){
    if(!$env:BOSS_WATCH_DISPLAY_NAME){$env:BOSS_WATCH_DISPLAY_NAME=Read-Host '输入你在 BOSS 页面右上方的显示名（不是密码）'}
    try{& $node $output bind; if($LASTEXITCODE){throw '本地绑定失败'}}finally{$env:BOSS_WATCH_DISPLAY_NAME=$null}
    return
  }
  if(!(Test-Path -LiteralPath (Join-Path $local 'binding.json'))){throw '首次使用请先执行 .\watch.ps1 -Mode Bind'}
  & $node $output validate
  if($LASTEXITCODE){exit 1}
  if(!$PSBoundParameters.ContainsKey('EgoExe') -and !(Test-Path -LiteralPath $EgoExe)){
    $fromPath=(Get-Command ego-browser.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
    if($fromPath){$EgoExe=$fromPath}
  }
  if(!(Test-Path -LiteralPath $EgoExe -PathType Leaf)){throw '未找到 ego-browser。可使用 -EgoExe 指定已安装的工具。'}
  $guide=& $EgoExe skill
  if($LASTEXITCODE -or !(($guide -join "`n") -match '(?m)^\[ego-browser:skill\] end of guide v2\.3\.1\s*$')){throw '浏览器指南缺失或版本变化，请核对适配器再运行。'}
  $status=Join-Path $local 'status.json'
  $tmp=$status+'.'+[guid]::NewGuid().ToString('N')+'.tmp'
  [IO.File]::WriteAllText($tmp,(@{code='checking';at=[datetime]::UtcNow.ToString('o')} | ConvertTo-Json -Compress))
  [IO.File]::Move($tmp,$status,$true)
  $scan=([uri](Join-Path $root 'scan.mjs')).AbsoluteUri.Replace("'",'%27')
  $finish=([uri](Join-Path $root 'finish.mjs')).AbsoluteUri.Replace("'",'%27')
  $resume=if($Mode -eq 'Resume'){'true'}else{'false'}
  $runOutput=& $EgoExe nodejs -e "await (await import('$scan')).run({resume:$resume})" 2>&1
  if($LASTEXITCODE){
    $where=($runOutput | ForEach-Object {if("$_" -match '([\w-]+\.mjs:\d+:\d+)'){$Matches[1]}} | Select-Object -First 2) -join ', '
    throw "巡检中断，未确认完成。请检查浏览器控制状态，不要自动重试。$where"
  }
  $receipt=[IO.File]::ReadAllText($status) | ConvertFrom-Json
  if($receipt.code -eq 'attention'){Write-Output $receipt.note;Invoke-WatchNotice 'send';exit 3}
  if($receipt.code -ne 'observed'){throw '未生成有效的结果回执。'}
  $done=& $EgoExe nodejs -e "await import('$finish')" 2>&1
  if($LASTEXITCODE){throw '结果已生成，浏览器尚未完成交接；请检查临时页。'}
  & $node $output $show
  if($LASTEXITCODE){throw '请使用 -Mode Status 核对上次结果。'}
  Invoke-WatchNotice 'send'
} finally { $lock.Dispose() }
