param(
    [string]$TargetExecutablePath = "",
    [string]$TargetPackageFolder = "",
    [string]$ProcessNames = "",
    [string]$Action = "close",
    [int]$AuraPid = 0
)

$ErrorActionPreference = "SilentlyContinue"

# Parse process names (supports JSON array or comma-separated list)
$procNames = @()
$cleanInput = $ProcessNames.Trim()

if ($cleanInput.StartsWith("[") -and $cleanInput.EndsWith("]")) {
    try {
        $parsed = ConvertFrom-Json $cleanInput
        if ($parsed -is [array]) {
            $procNames = $parsed
        } elseif ($parsed) {
            $procNames = @($parsed)
        }
    } catch {}
}

if ($procNames.Count -eq 0 -and $cleanInput) {
    $procNames = $cleanInput.Split(",;|") | ForEach-Object {
        $_.Trim().Trim('"').Trim("'").Replace(".exe", "")
    } | Where-Object { $_ }
}

# Protected system processes that can never be closed
$PROTECTED_SYSTEM_PROCESSES = @(
    'nova',
    'aura',
    'explorer',
    'svchost',
    'csrss',
    'services',
    'lsass',
    'smss',
    'wininit',
    'winlogon',
    'dwm',
    'taskhostw',
    'spoolsv',
    'runtimebroker',
    'searchhost',
    'startmenuexperiencehost',
    'shellexperiencehost',
    'lockapp',
    'system',
    'idle'
)

# Native Win32 helper with STA Desktop window enumeration and WM_CLOSE
$csharpCode = @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public class GracefulCloseHelper {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    public delegate bool EnumThreadProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EnumWindowsProc enumProc, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool EnumThreadWindows(int dwThreadId, EnumThreadProc enumProc, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool IsWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll", CharSet = CharSet.Auto)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern IntPtr OpenInputDesktop(uint dwFlags, bool fInherit, uint dwDesiredAccess);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool SetThreadDesktop(IntPtr hDesktop);

    public const uint WM_CLOSE = 0x0010;

    public class TopWindow {
        public int Pid;
        public long HWnd;
        public string Title;
    }

    public static List<TopWindow> GetVisibleTopWindows() {
        var list = new List<TopWindow>();
        try {
            IntPtr hDesk = OpenInputDesktop(0, false, 0x01FF);
            var t = new Thread(() => {
                if (hDesk != IntPtr.Zero) {
                    SetThreadDesktop(hDesk);
                }
                EnumWindows((hWnd, lParam) => {
                    if (IsWindow(hWnd) && IsWindowVisible(hWnd)) {
                        StringBuilder sb = new StringBuilder(512);
                        GetWindowText(hWnd, sb, 512);
                        string title = sb.ToString();
                        if (!string.IsNullOrEmpty(title)) {
                            uint pid;
                            GetWindowThreadProcessId(hWnd, out pid);
                            list.Add(new TopWindow {
                                Pid = (int)pid,
                                HWnd = hWnd.ToInt64(),
                                Title = title
                            });
                        }
                    }
                    return true;
                }, IntPtr.Zero);
            });
            t.SetApartmentState(ApartmentState.STA);
            t.Start();
            t.Join(1500);
        } catch {}
        return list;
    }

    public static List<IntPtr> GetWindowsForProcess(Process proc) {
        var hwnds = new List<IntPtr>();
        if (proc == null) return hwnds;

        try {
            foreach (ProcessThread t in proc.Threads) {
                EnumThreadWindows(t.Id, (hWnd, lParam) => {
                    if (IsWindow(hWnd)) hwnds.Add(hWnd);
                    return true;
                }, IntPtr.Zero);
            }
        } catch {}

        try {
            EnumWindows((hWnd, lParam) => {
                uint pid;
                GetWindowThreadProcessId(hWnd, out pid);
                if ((int)pid == proc.Id && IsWindow(hWnd)) {
                    if (!hwnds.Contains(hWnd)) hwnds.Add(hWnd);
                }
                return true;
            }, IntPtr.Zero);
        } catch {}

        return hwnds;
    }

    public static bool IsPathInsideFolder(string filePath, string folderPath) {
        if (string.IsNullOrEmpty(filePath) || string.IsNullOrEmpty(folderPath)) return false;
        try {
            string f = System.IO.Path.GetFullPath(filePath);
            string dir = System.IO.Path.GetFullPath(folderPath);
            if (!dir.EndsWith(System.IO.Path.DirectorySeparatorChar.ToString()) && !dir.EndsWith(System.IO.Path.AltDirectorySeparatorChar.ToString())) {
                dir += System.IO.Path.DirectorySeparatorChar;
            }
            return f.StartsWith(dir, StringComparison.OrdinalIgnoreCase);
        } catch {
            return false;
        }
    }

    public static bool RequestGracefulClose(Process proc) {
        if (proc == null || proc.HasExited) return false;
        bool success = false;

        try {
            if (proc.MainWindowHandle != IntPtr.Zero) {
                if (proc.CloseMainWindow()) {
                    success = true;
                }
            }
        } catch {}

        try {
            var hwnds = GetWindowsForProcess(proc);
            foreach (var h in hwnds) {
                if (PostMessage(h, WM_CLOSE, IntPtr.Zero, IntPtr.Zero)) {
                    success = true;
                }
            }
        } catch {}

        if (!success) {
            try {
                if (proc.CloseMainWindow()) {
                    success = true;
                }
            } catch {}
        }

        return success;
    }
}
"@

try {
    Add-Type -TypeDefinition $csharpCode
} catch {}

# Validate inputs
$hasExecIdentity = [bool]$TargetExecutablePath
$hasPackageIdentity = [bool]$TargetPackageFolder
$hasProcessNames = ($procNames.Count -gt 0)

if (-not $hasExecIdentity -and -not $hasPackageIdentity -and -not $hasProcessNames) {
    @{
        status = "FAILED"
        message = "No application identity provided (executable path, package folder, or process names)."
        runningInstances = @()
    } | ConvertTo-Json -Compress
    exit 0
}

# Resolve canonical comparison target
$normExecTarget = if ($hasExecIdentity) { [System.IO.Path]::GetFullPath($TargetExecutablePath).ToLowerInvariant() } else { "" }
$normPkgTarget = if ($hasPackageIdentity) { [System.IO.Path]::GetFullPath($TargetPackageFolder).ToLowerInvariant() } else { "" }

# Enumerate processes on the system and find matching processes
$allProcesses = Get-Process -ErrorAction SilentlyContinue
$matchedProcesses = @()

foreach ($p in $allProcesses) {
    # Strictly protect AURA and current PowerShell script host
    if ($AuraPid -gt 0 -and $p.Id -eq $AuraPid) {
        continue
    }
    if ($p.Id -eq $PID) {
        continue
    }

    # Protect Windows system processes
    if ($PROTECTED_SYSTEM_PROCESSES -contains $p.ProcessName.ToLowerInvariant()) {
        continue
    }

    # Process matching
    $matched = $false
    $procPath = ''
    try {
        $procPath = $p.MainModule.FileName
    } catch {}

    if ($hasExecIdentity -and $normExecTarget) {
        if ($procPath -and [System.IO.Path]::GetFullPath($procPath).ToLowerInvariant() -eq $normExecTarget) {
            $matched = $true
        }
    } elseif ($hasPackageIdentity -and $TargetPackageFolder) {
        if ($procPath -and [GracefulCloseHelper]::IsPathInsideFolder($procPath, $TargetPackageFolder)) {
            $matched = $true
        }
    } elseif (-not $hasExecIdentity -and -not $hasPackageIdentity -and $hasProcessNames) {
        # Strict fallback: ONLY if NEITHER executable path nor package folder was supplied
        if ($procNames -contains $p.ProcessName) {
            $matched = $true
        }
    }

    if ($matched) {
        $matchedProcesses += $p
    }
}

if ($matchedProcesses.Count -eq 0) {
    @{
        status = "NOT_RUNNING"
        message = "No running instances found."
        runningInstances = @()
    } | ConvertTo-Json -Compress
    exit 0
}

# Enumerate visible top-level windows on interactive desktop
$topWindows = [GracefulCloseHelper]::GetVisibleTopWindows()
$windowMap = @{}
foreach ($tw in $topWindows) {
    if (-not $windowMap.ContainsKey($tw.Pid)) {
        $windowMap[$tw.Pid] = @()
    }
    $windowMap[$tw.Pid] += $tw
}

# Associate window information with matching processes
$candidatesWithWindows = @()
$candidateInstances = @()

foreach ($p in $matchedProcesses) {
    $wins = $windowMap[$p.Id]
    $hasWin = ($wins -ne $null -and $wins.Count -gt 0)
    $title = ''
    if ($hasWin) {
        $title = $wins[0].Title
    } elseif ($p.MainWindowTitle) {
        $hasWin = $true
        $title = $p.MainWindowTitle
    } elseif ($p.MainWindowHandle -ne [IntPtr]::Zero) {
        $hasWin = $true
    }

    $info = @{
        pid = $p.Id
        processName = $p.ProcessName
        windowTitle = $title
        hasWindow = $hasWin
    }
    $candidateInstances += $info

    if ($hasWin) {
        $candidatesWithWindows += @{
            process = $p
            info = $info
            title = $title
        }
    }
}

# If multiple distinct processes have top-level windows, detect ambiguity
if ($candidatesWithWindows.Count -gt 1) {
    # Check if they have distinct window titles (representing multiple separate user-facing instances)
    $distinctTitles = $candidatesWithWindows | Select-Object -ExpandProperty title -Unique
    if ($distinctTitles.Count -gt 1) {
        @{
            status = "AMBIGUOUS"
            message = "Multiple instances detected. Please select which one to close."
            runningCount = $candidatesWithWindows.Count
            runningInstances = $candidatesWithWindows | ForEach-Object { $_.info }
            candidates = $candidatesWithWindows | ForEach-Object {
                @{
                    id = "pid_$($_.process.Id)"
                    displayName = "$($_.process.ProcessName) ($($_.title))"
                    windowTitle = $_.title
                }
            }
        } | ConvertTo-Json -Compress
        exit 0
    }
}

# If action is "check", return running instance details without closing
if ($Action -eq "check") {
    @{
        status = "RUNNING"
        runningCount = $matchedProcesses.Count
        runningInstances = $candidateInstances
    } | ConvertTo-Json -Compress
    exit 0
}

# Determine target process(es) to close:
# For multi-process applications (like Electron/Chrome), select the process owning the main application window
$targetProcesses = @()
if ($candidatesWithWindows.Count -ge 1) {
    # Target the verified process with the main window
    $targetProcesses = @($candidatesWithWindows[0].process)
} elseif ($matchedProcesses.Count -eq 1) {
    # Single native process
    $targetProcesses = @($matchedProcesses[0])
} else {
    # Multiple processes found, but none has a verified top-level window.
    # As required: "Processes without an associated application window must not be selected merely because their executable path matches."
    @{
        status = "UNSUPPORTED"
        message = "Cannot safely identify the running application window, so no close operation was attempted."
        runningInstances = $candidateInstances
    } | ConvertTo-Json -Compress
    exit 0
}

# Graceful close dispatch
$anyCloseDelivered = $false
$closedInstances = @()

foreach ($p in $targetProcesses) {
    # Revalidate process exists immediately before closing
    $liveProc = Get-Process -Id $p.Id -ErrorAction SilentlyContinue
    if (-not $liveProc -or $liveProc.HasExited) {
        continue
    }

    # Revalidate process identity to prevent PID recycling race
    $liveProcPath = ''
    try {
        $liveProcPath = $liveProc.MainModule.FileName
    } catch {}

    if ($hasExecIdentity -and $normExecTarget) {
        if (-not $liveProcPath -or [System.IO.Path]::GetFullPath($liveProcPath).ToLowerInvariant() -ne $normExecTarget) {
            continue
        }
    } elseif ($hasPackageIdentity -and $TargetPackageFolder) {
        if (-not $liveProcPath -or -not [GracefulCloseHelper]::IsPathInsideFolder($liveProcPath, $TargetPackageFolder)) {
            continue
        }
    }

    $delivered = $false
    try {
        $delivered = [GracefulCloseHelper]::RequestGracefulClose($liveProc)
    } catch {
        try {
            $delivered = $liveProc.CloseMainWindow()
        } catch {
            $delivered = $false
        }
    }

    if ($delivered) {
        $anyCloseDelivered = $true
    }

    $closedInstances += @{
        pid = $p.Id
        processName = $p.ProcessName
        windowTitle = $p.MainWindowTitle
        closeDelivered = $delivered
    }
}

# Wait up to 1.8s for target process(es) to exit gracefully
$waitIntervalMs = 200
$maxWaitMs = 1800
$elapsed = 0
$allExited = $false

while ($elapsed -lt $maxWaitMs) {
    Start-Sleep -Milliseconds $waitIntervalMs
    $elapsed += $waitIntervalMs

    $stillRunning = @()
    foreach ($p in $targetProcesses) {
        $running = Get-Process -Id $p.Id -ErrorAction SilentlyContinue
        if ($running -and -not $running.HasExited) {
            $stillRunning += $running
        }
    }

    if ($stillRunning.Count -eq 0) {
        $allExited = $true
        break
    }
}

if ($allExited) {
    @{
        status = "CLOSED"
        message = "Application closed successfully."
        runningInstances = @()
        closedInstances = $closedInstances
    } | ConvertTo-Json -Compress
    exit 0
}

if ($anyCloseDelivered) {
    @{
        status = "CLOSE_REQUESTED"
        message = "Close request delivered to application window. Awaiting exit."
        runningInstances = $closedInstances
        closedInstances = $closedInstances
    } | ConvertTo-Json -Compress
    exit 0
}

@{
    status = "FAILED"
    message = "Unable to deliver close request to application window."
    runningInstances = $closedInstances
    closedInstances = $closedInstances
} | ConvertTo-Json -Compress
