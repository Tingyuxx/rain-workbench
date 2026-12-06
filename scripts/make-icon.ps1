Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$assets = Join-Path $root "assets"
New-Item -ItemType Directory -Force -Path $assets | Out-Null

$size = 512
$bmp = New-Object System.Drawing.Bitmap($size, $size)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.Clear([System.Drawing.Color]::FromArgb(17, 20, 24))

$blue = [System.Drawing.Color]::FromArgb(59, 130, 246)
$light = [System.Drawing.Color]::FromArgb(159, 208, 255)
$pen = New-Object System.Drawing.Pen($blue, 18)
$pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
$pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round

for ($i = 0; $i -lt 5; $i++) {
    $x = 96 + $i * 80
    $g.DrawLine($pen, $x, 72, $x - 26, 220)
}

$brush = New-Object System.Drawing.SolidBrush($light)
$g.FillRectangle($brush, 88, 300, 336, 26)
$g.FillRectangle($brush, 116, 326, 26, 104)
$g.FillRectangle($brush, 370, 326, 26, 104)

$panel = New-Object System.Drawing.SolidBrush($blue)
$g.FillRectangle($panel, 190, 210, 132, 78)
$g.DrawLine($pen, 190, 318, 322, 318)

$bmp.Save((Join-Path $assets "icon.png"), [System.Drawing.Imaging.ImageFormat]::Png)

$g.Dispose()
$bmp.Dispose()
$pen.Dispose()
$brush.Dispose()
$panel.Dispose()

Write-Output "wrote $assets/icon.png"
