param()
$ErrorActionPreference = "SilentlyContinue"

$startApps = Get-StartApps
$packages = @{}
try {
    $allPkgs = Get-AppxPackage -ErrorAction SilentlyContinue
    if ($allPkgs) {
        foreach ($pkg in $allPkgs) {
            if ($pkg.PackageFamilyName -and $pkg.InstallLocation) {
                $packages[$pkg.PackageFamilyName] = $pkg.InstallLocation
            }
        }
    }
} catch {}

[PSCustomObject]@{
    apps = $startApps
    packages = $packages
} | ConvertTo-Json -Compress -Depth 3
