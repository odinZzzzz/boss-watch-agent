#Requires -Version 7.0
param([ValidateSet('Menu','Status')][string]$Action='Menu')
$ErrorActionPreference='Stop'
$runner=Join-Path $PSScriptRoot 'watch.ps1'
$local=Join-Path $PSScriptRoot 'local'
$file=Join-Path $local 'latest.html'
if($Action -eq 'Status') { & pwsh -NoProfile -File $runner -Mode Status; exit $LASTEXITCODE }
Write-Host 'BOSS 求职助手  |  只读 · 不联系招聘方 · 不自动投递' -ForegroundColor Cyan
Write-Host '0  离线演示（虚构数据）'
Write-Host '1  检查一次并打开本地看板'
Write-Host '2  已在浏览器完成登录或核对账号，接回并继续'
Write-Host '3  只看上次结果，不访问网络'
Write-Host '4  运行离线测试'
Write-Host '5  查看 Hermes 微信提醒状态'
Write-Host '6  绑定 Hermes 唯一微信私聊并开启变化提醒（本步不发送）'
Write-Host '7  停用 Hermes 提醒'
Write-Host '8  预览当前提醒（仅本机）'
Write-Host '9  本地对话：查看岗位、变化和建议问法'
Write-Host '其他输入直接退出'
$choice=Read-Host '选择'
if($choice -eq '0'){
  & node.exe (Join-Path $PSScriptRoot 'agent.mjs') demo
  if($LASTEXITCODE){exit $LASTEXITCODE}
  Start-Process -FilePath (Join-Path $PSScriptRoot 'demo-output\index.html')
  return
}
if($choice -eq '9'){ & node.exe (Join-Path $PSScriptRoot 'agent.mjs');exit $LASTEXITCODE }
if($choice -notin '1','2','3','4','5','6','7','8'){return}
$mode=@{'1'='Check';'2'='Resume';'3'='Status';'4'='Test';'5'='NotifyStatus';'6'='NotifyOn';'7'='NotifyOff';'8'='NotifyPreview'}[$choice]
if($choice -eq '6' -and (Read-Host '请确认 Hermes 唯一微信私聊是本人，输入 YES 绑定') -cne 'YES'){return}
if($choice -in '1','2' -and !(Test-Path -LiteralPath (Join-Path $local 'rules.json'))){
  & node.exe (Join-Path $PSScriptRoot 'agent.mjs') init
  if($LASTEXITCODE){exit $LASTEXITCODE}
  $null=Read-Host '先编辑 local/rules.json，确认城市、月薪和职位关键词，保存后重新打开菜单。按回车退出'
  return
}
if($choice -in '1','2' -and !(Test-Path -LiteralPath (Join-Path $local 'binding.json'))){
  & pwsh -NoProfile -File $runner -Mode Bind
  if($LASTEXITCODE){exit $LASTEXITCODE}
}
& pwsh -NoProfile -File $runner -Mode $mode
if($LASTEXITCODE){exit $LASTEXITCODE}
if($choice -in '1','2','3' -and (Test-Path -LiteralPath $file -PathType Leaf)){Start-Process -FilePath $file}
else { $null=Read-Host '按回车关闭' }
