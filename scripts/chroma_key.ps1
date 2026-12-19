param(
    [Parameter(Mandatory=$true)][string]$InputPath,
    [Parameter(Mandatory=$true)][string]$OutputPath,
    [int]$MaxSize = 512,
    [int]$Tolerance = 95,
    [switch]$PreserveFullWidth
)

Add-Type -AssemblyName System.Drawing

$src = [System.Drawing.Bitmap]::FromFile($InputPath)
$w = $src.Width
$h = $src.Height

# Copy into fast 32bpp ARGB bitmap
$bmp = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.DrawImage($src, 0, 0, $w, $h)
$g.Dispose()
$src.Dispose()

$rect = New-Object System.Drawing.Rectangle(0, 0, $w, $h)
$data = $bmp.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::ReadWrite, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$stride = $data.Stride
$bytes = New-Object byte[] ($stride * $h)
[System.Runtime.InteropServices.Marshal]::Copy($data.Scan0, $bytes, 0, $bytes.Length)

# Sample background green from corners
$cR = [int]$bytes[2]
$cG = [int]$bytes[1]
$cB = [int]$bytes[0]
# Average 4 corners if mostly green
$corners = @(
    @(0, 0),
    @(($w - 1), 0),
    @(0, ($h - 1)),
    @(($w - 1), ($h - 1))
)
$sumR = 0; $sumG = 0; $sumB = 0; $cnt = 0
foreach ($pt in $corners) {
    $idx = $pt[1] * $stride + $pt[0] * 4
    $r = [int]$bytes[$idx + 2]
    $gr = [int]$bytes[$idx + 1]
    $b = [int]$bytes[$idx]
    if ($gr -gt $r + 40 -and $gr -gt $b + 40) {
        $sumR += $r; $sumG += $gr; $sumB += $b; $cnt++
    }
}
if ($cnt -gt 0) {
    $cR = [int]($sumR / $cnt)
    $cG = [int]($sumG / $cnt)
    $cB = [int]($sumB / $cnt)
}

# Flood-fill from borders would protect interior green, and JPEG chroma green can vary slightly,
# so we use green-dominance test + despill for soft edges
$minX = $w; $minY = $h; $maxX = 0; $maxY = 0
$softBand = 38

for ($y = 0; $y -lt $h; $y++) {
    $rowOff = $y * $stride
    for ($x = 0; $x -lt $w; $x++) {
        $i = $rowOff + $x * 4
        $b = [int]$bytes[$i]
        $gr = [int]$bytes[$i + 1]
        $r = [int]$bytes[$i + 2]

        $dr = $r - $cR
        $dg = $gr - $cG
        $db = $b - $cB
        $dist = [Math]::Sqrt($dr*$dr + $dg*$dg + $db*$db)
        $gDom = $gr - [Math]::Max($r, $b)

        if ($dist -lt $Tolerance -or ($gDom -gt 75 -and $gr -gt 140)) {
            $bytes[$i + 3] = 0
        } elseif ($gDom -gt 28 -and $gr -gt 110) {
            # Edge feather + green despill
            $alpha = [int]([Math]::Max(0, [Math]::Min(255, (75 - $gDom) * 255.0 / $softBand)))
            $bytes[$i + 3] = [byte]$alpha
            $clampedG = [Math]::Min($gr, [Math]::Max($r, $b) + 8)
            $bytes[$i + 1] = [byte]$clampedG
            if ($alpha -gt 25) {
                if ($x -lt $minX) { $minX = $x }
                if ($x -gt $maxX) { $maxX = $x }
                if ($y -lt $minY) { $minY = $y }
                if ($y -gt $maxY) { $maxY = $y }
            }
        } else {
            # Light despill if greenish fringe
            if ($gDom -gt 16 -and $gr -gt 90) {
                $bytes[$i + 1] = [byte]([Math]::Max($r, $b) + 12)
            }
            if ($x -lt $minX) { $minX = $x }
            if ($x -gt $maxX) { $maxX = $x }
            if ($y -lt $minY) { $minY = $y }
            if ($y -gt $maxY) { $maxY = $y }
        }
    }
}

[System.Runtime.InteropServices.Marshal]::Copy($bytes, 0, $data.Scan0, $bytes.Length)
$bmp.UnlockBits($data)

if ($maxX -le $minX -or $maxY -le $minY) {
    $minX = 0; $minY = 0; $maxX = $w - 1; $maxY = $h - 1
}

if ($PreserveFullWidth) {
    $minX = 0; $maxX = $w - 1
}

# Small padding
$pad = 4
$cx = [Math]::Max(0, $minX - $pad)
$cy = [Math]::Max(0, $minY - $pad)
$cw = [Math]::Min($w - $cx, ($maxX - $minX + 1) + $pad * 2)
$ch = [Math]::Min($h - $cy, ($maxY - $minY + 1) + $pad * 2)

# Scale cleanly to MaxSize on longest side
$scale = 1.0
$longest = [Math]::Max($cw, $ch)
if ($longest -gt $MaxSize) {
    $scale = $MaxSize / [double]$longest
}
$nw = [Math]::Max(1, [int][Math]::Round($cw * $scale))
$nh = [Math]::Max(1, [int][Math]::Round($ch * $scale))

$out = New-Object System.Drawing.Bitmap($nw, $nh, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$og = [System.Drawing.Graphics]::FromImage($out)
$og.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$og.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::None
$og.Clear([System.Drawing.Color]::Transparent)
$destRect = New-Object System.Drawing.Rectangle(0, 0, $nw, $nh)
$srcRect = New-Object System.Drawing.Rectangle($cx, $cy, $cw, $ch)
$og.DrawImage($bmp, $destRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
$og.Dispose()
$bmp.Dispose()

$dir = Split-Path -Parent $OutputPath
if ($dir -and !(Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
$out.Save($OutputPath, [System.Drawing.Imaging.ImageFormat]::Png)
$out.Dispose()

Write-Host "Saved $OutputPath (${nw}x${nh}) from crop (${cw}x${ch}) bg=($cR,$cG,$cB)"
