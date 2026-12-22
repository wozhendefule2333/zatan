# 重新生成分享预览图和图标。先开着 npm run dev（5173 端口），再在项目根目录运行：
#   powershell -File tools\share\make.ps1
$edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
$out = Join-Path (Get-Location) 'public'
# 用虚拟时间等页面脚本跑完再截图；普通模式一加载完就拍，3D 还没画出来
$prof = Join-Path $env:TEMP ('zatan-share-' + [guid]::NewGuid().ToString('N'))
function Save-Shot($url, $w, $h, $file, $wait) {
  $a = @('--headless=new', "--user-data-dir=`"$prof`"", '--no-first-run', '--hide-scrollbars', '--force-device-scale-factor=1', '--default-background-color=15131bff', "--window-size=$w,$h", "--virtual-time-budget=$wait", "--screenshot=`"$out\$file`"", $url)
  Start-Process $edge -ArgumentList $a -Wait -WindowStyle Hidden
}
Save-Shot 'http://localhost:5173/tools/share/share.html' 1200 630 'share.png' 20000
Save-Shot 'http://localhost:5173/tools/share/icon.html' 512 512 'icon-512.png' 1500
# 无头浏览器开不了太小的窗口，小图标从 512 缩小
Add-Type -AssemblyName System.Drawing
$src = [Drawing.Image]::FromFile("$out\icon-512.png")
foreach ($s in 180, 192) {
  $b = New-Object Drawing.Bitmap $s, $s
  $g = [Drawing.Graphics]::FromImage($b)
  $g.InterpolationMode = 'HighQualityBicubic'; $g.PixelOffsetMode = 'HighQuality'
  $g.DrawImage($src, 0, 0, $s, $s)
  $b.Save("$out\icon-$s.png", [Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $b.Dispose()
}
$src.Dispose()
Remove-Item $prof -Recurse -Force -Confirm:$false -ErrorAction SilentlyContinue
if ((Get-Item "$out\share.png").Length -lt 200KB) { Write-Warning 'share.png 太小，可能没画出 3D，请重跑一次' }
