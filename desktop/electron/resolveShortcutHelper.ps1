param(
    [string]$ShortcutPaths = "",
    [string]$InputFile = ""
)

$ErrorActionPreference = "SilentlyContinue"

$paths = @()
if ($InputFile -and (Test-Path $InputFile)) {
    try {
        $content = Get-Content $InputFile -Raw
        $parsed = ConvertFrom-Json $content
        if ($parsed -is [array]) { $paths = $parsed } elseif ($parsed) { $paths = @($parsed) }
    } catch {}
} elseif ($ShortcutPaths) {
    $clean = $ShortcutPaths.Trim()
    if ($clean.StartsWith("[") -and $clean.EndsWith("]")) {
        try {
            $parsed = ConvertFrom-Json $clean
            if ($parsed -is [array]) { $paths = $parsed } elseif ($parsed) { $paths = @($parsed) }
        } catch {}
    }
    if ($paths.Count -eq 0) {
        $paths = $clean.Split(";") | Where-Object { $_ }
    }
}

$results = @()
if ($paths.Count -gt 0) {
    $sh = New-Object -ComObject WScript.Shell
    foreach ($p in $paths) {
        $trimmed = $p.Trim().Trim('"').Trim("'")
        if (-not $trimmed) { continue }
        try {
            if (Test-Path -Path $trimmed -PathType Leaf) {
                $sc = $sh.CreateShortcut($trimmed)
                $target = $sc.TargetPath
                $exists = $false
                $canonicalTarget = ""
                if ($target) {
                    try {
                        $canonicalTarget = [System.IO.Path]::GetFullPath($target)
                        $exists = (Test-Path -Path $canonicalTarget -PathType Leaf)
                    } catch {}
                }
                $results += @{
                    shortcutPath = $trimmed
                    targetPath = $canonicalTarget
                    targetExists = $exists
                }
            }
        } catch {}
    }
}

$results | ConvertTo-Json -Compress
